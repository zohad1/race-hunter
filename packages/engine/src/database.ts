import { evaluate, isTrue } from './evaluate.ts';
import { hasTotal } from './parse.ts';
import {
  type Expression,
  type Isolation,
  RaceError,
  type Setup,
  type Statement,
  type Table,
  type Value,
  type Values,
} from './types.ts';

/**
 * A tiny database that keeps several versions of every row, with the rules PostgreSQL uses for
 * what a transaction sees, when it waits and when it is refused. The API replays the same steps on
 * a real PostgreSQL and compares every answer.
 */

export type Refusal = 'changed by someone else' | 'could not be ordered' | 'deadlock' | 'duplicate';

export class Refused extends Error {
  readonly refusal: Refusal;
  constructor(refusal: Refusal) {
    super(refusal);
    this.refusal = refusal;
  }
}

export interface Answer {
  /** Values of a select. `null` when no row was found. */
  values: Value[] | null;
  /** How many rows were read, changed, added or removed. */
  rows: number;
}

/** What a statement says while it runs: "I must wait for this transaction". */
export type Work = Generator<Transaction, Answer, void>;

export interface Transaction {
  id: number;
  /** Which person it belongs to. */
  lane: number;
  isolation: Isolation;
  state: 'active' | 'committed' | 'aborted';
  /** When it committed. */
  time: number;
  /** What the whole transaction can see, except in read committed. */
  snapshot: number | null;
  waitsFor: Transaction | null;
  /** Tables and rows it has read and written, for serializable. */
  read: Set<string>;
  written: Set<string>;
  isDoomed: boolean;
}

/** A row as everybody sees it, and what one person is about to make of it. */
export type Contents = Record<
  string,
  {
    now: Values | null;
    next: { lane: number; values: Values | null } | null;
    lockedBy: number | null;
  }[]
>;

interface Version {
  by: Transaction;
  /** `null` means that the row was deleted. */
  values: Values | null;
  /** Where the version is stored. New versions go to the end, and tables are read in this order. */
  place: number;
}

interface Row {
  id: number;
  versions: Version[];
  lockedBy: Transaction | null;
}

export class Database {
  private readonly tables = new Map<string, { shape: Table; rows: Row[] }>();
  private readonly transactions: Transaction[] = [];
  private clock = 0;
  private places = 0;

  constructor(setup: Setup) {
    const first = this.begin(-1, 'read committed');
    for (const shape of setup.tables) this.tables.set(shape.name, { shape, rows: [] });
    for (const { table, values } of setup.rows) this.add(this.table(table).rows, values, first);
    this.commit(first);
  }

  begin(lane: number, isolation: Isolation): Transaction {
    const transaction: Transaction = {
      id: this.transactions.length,
      lane,
      isolation,
      state: 'active',
      time: 0,
      snapshot: null,
      waitsFor: null,
      read: new Set(),
      written: new Set(),
      isDoomed: false,
    };
    this.transactions.push(transaction);
    return transaction;
  }

  commit(transaction: Transaction): void {
    this.checkDoom(transaction);
    transaction.state = 'committed';
    transaction.time = ++this.clock;
    for (const other of this.rivals(transaction)) {
      // Each read what the other wrote, so neither can come first. The one that is late loses.
      if (touches(transaction, other) && touches(other, transaction)) other.isDoomed = true;
    }
  }

  abort(transaction: Transaction): void {
    transaction.state = 'aborted';
    for (const { rows } of this.tables.values()) {
      for (const row of rows) {
        row.versions = row.versions.filter(({ by }) => by !== transaction);
      }
    }
  }

  *run(statement: Statement, variables: Values, me: Transaction): Work {
    if (!('table' in statement)) throw new Error(`${statement.kind} is not a query`);
    this.checkDoom(me);
    const snapshot = this.snapshotFor(me);
    const { shape, rows } = this.table(statement.table);
    if (statement.kind === 'insert') {
      const values: Values = {};
      statement.columns.forEach((column, i) => {
        values[column] = evaluate(statement.values[i] as Expression, { variables }) as Value;
      });
      checkTypes(shape, values);
      // With “on conflict”, PostgreSQL looks for the other row before it writes anything.
      if (!statement.skipConflicts) this.write(shape.name, null, me);
      const isTaken = yield* this.findDuplicate(shape, rows, null, values, me);
      if (isTaken) {
        if (!statement.skipConflicts) this.refuseDuplicate(shape, me);
        this.checkDoom(me);
        if (me.isolation !== 'read committed') {
          this.look(`${shape.name}#${isTaken.id}`, me);
          const newest = isTaken.versions.at(-1) as Version;
          if (!this.sees(newest, me, snapshot)) throw new Refused('changed by someone else');
        }
        return { values: null, rows: 0 };
      }
      this.checkDoom(me);
      this.write(shape.name, this.add(rows, values, me), me);
      return { values: null, rows: 1 };
    }

    this.look(shape.name, me);
    const found: { row: Row; version: Version; values: Values }[] = [];
    for (const row of rows) {
      const version = this.visible(row, me, snapshot);
      if (!version?.values) continue;
      if (!isTrue(statement.where, { columns: version.values, variables })) continue;
      found.push({ row, version, values: version.values });
    }
    found.sort((a, b) => a.version.place - b.version.place);

    if (statement.kind === 'select' && !statement.forUpdate) {
      return answer(
        statement.items,
        found.map(({ values }) => values),
        variables,
      );
    }

    const taken: Values[] = [];
    for (const { row } of found) {
      const values = yield* this.take(row, statement.where, variables, me, snapshot);
      if (!values) continue;
      if (statement.kind === 'select') taken.push(values);
      else if (statement.kind === 'delete') {
        this.write(shape.name, row, me);
        row.versions.push({ by: me, values: null, place: ++this.places });
        taken.push(values);
      } else {
        const next = { ...values };
        for (const { column, to } of statement.set) {
          next[column] = evaluate(to, { columns: values, variables }) as Value;
        }
        checkTypes(shape, next);
        this.write(shape.name, row, me);
        row.versions.push({ by: me, values: next, place: ++this.places });
        const isTaken = yield* this.findDuplicate(shape, rows, row, next, me);
        if (isTaken) this.refuseDuplicate(shape, me);
        this.checkDoom(me);
        taken.push(next);
      }
    }
    return statement.kind === 'select'
      ? answer(statement.items, taken, variables)
      : { values: null, rows: taken.length };
  }

  /** Every row as everybody sees it, together with changes that are not committed yet. */
  contents(): Contents {
    const contents: Contents = {};
    for (const [name, { rows }] of this.tables) {
      contents[name] = rows.flatMap((row) => {
        const latest = row.versions.at(-1);
        if (!latest) return [];
        const committed = row.versions.findLast(({ by }) => by.state === 'committed');
        const isPending = latest.by.state === 'active';
        if (!isPending && !latest.values) return [];
        const locker = row.lockedBy?.state === 'active' ? row.lockedBy.lane : null;
        return {
          now: committed?.values ?? null,
          next: isPending ? { lane: latest.by.lane, values: latest.values } : null,
          lockedBy: isPending ? latest.by.lane : locker,
        };
      });
    }
    return contents;
  }

  /** Waits for whoever holds the row, then decides if it can still be used. */
  private *take(
    row: Row,
    where: Expression | null,
    variables: Values,
    me: Transaction,
    snapshot: number,
  ): Generator<Transaction, Values | null, void> {
    for (;;) {
      const holder = this.holder(row, me);
      if (!holder) break;
      yield holder;
    }
    const latest = row.versions.at(-1);
    if (!latest) return null;
    if (!this.sees(latest, me, snapshot)) {
      if (me.isolation !== 'read committed') throw new Refused('changed by someone else');
      // Read committed goes on with the newest version, if the condition still holds for it.
      if (!latest.values || !isTrue(where, { columns: latest.values, variables })) return null;
    }
    row.lockedBy = me;
    return latest.values;
  }

  private holder(row: Row, me: Transaction): Transaction | null {
    const writer = row.versions.at(-1)?.by;
    if (writer && writer !== me && writer.state === 'active') return writer;
    const locker = row.lockedBy;
    return locker && locker !== me && locker.state === 'active' ? locker : null;
  }

  private *findDuplicate(
    shape: Table,
    rows: Row[],
    self: Row | null,
    values: Values,
    me: Transaction,
  ): Generator<Transaction, Row | null, void> {
    for (const group of shape.unique) {
      const isSame = (other: Values | null | undefined) =>
        Boolean(other && group.every((column) => other[column] === values[column]));
      search: for (;;) {
        for (const row of rows) {
          if (row === self) continue;
          const latest = row.versions.at(-1);
          if (!latest) continue;
          if (latest.by !== me && latest.by.state === 'active') {
            // Whether this value is free depends on how the other transaction ends. Everything it
            // wrote counts, even a row that it added and removed again.
            const before = row.versions.findLast(({ by }) => by !== latest.by);
            const possible = row.versions.filter((v) => v.by === latest.by || v === before);
            if (possible.some(({ values: other }) => isSame(other))) {
              yield latest.by;
              continue search;
            }
          } else if (isSame(latest.values)) return row;
        }
        break;
      }
    }
    return null;
  }

  /** A problem with the order comes first, because trying again could solve it. */
  private refuseDuplicate(shape: Table, me: Transaction): never {
    this.checkDoom(me);
    this.write(shape.name, null, me);
    throw new Refused('duplicate');
  }

  private snapshotFor(me: Transaction): number {
    if (me.isolation === 'read committed') return this.clock;
    me.snapshot ??= this.clock;
    return me.snapshot;
  }

  private sees({ by }: Version, me: Transaction, snapshot: number): boolean {
    return by === me || (by.state === 'committed' && by.time <= snapshot);
  }

  private visible(row: Row, me: Transaction, snapshot: number): Version | undefined {
    return row.versions.findLast((version) => this.sees(version, me, snapshot));
  }

  private add(rows: Row[], values: Values, by: Transaction): Row {
    const place = ++this.places;
    const row: Row = { id: place, versions: [{ by, values, place }], lockedBy: null };
    rows.push(row);
    return row;
  }

  private table(name: string): { shape: Table; rows: Row[] } {
    const table = this.tables.get(name);
    if (!table) throw new RaceError(`There is no table “${name}”`);
    return table;
  }

  /** Remembers what was read: a whole table, or one row as `table#id`. */
  private look(table: string, me: Transaction): void {
    me.read.add(table);
    this.checkOrder(me);
  }

  private write(table: string, row: Row | null, me: Transaction): void {
    me.written.add(table);
    if (row) me.written.add(`${table}#${row.id}`);
    this.checkOrder(me);
  }

  /** A transaction that is already committed cannot give way any more, so this one must. */
  private checkOrder(me: Transaction): void {
    for (const other of this.rivals(me)) {
      if (other.state === 'committed' && touches(me, other) && touches(other, me)) {
        throw new Refused('could not be ordered');
      }
    }
  }

  private checkDoom(me: Transaction): void {
    if (me.isDoomed) throw new Refused('could not be ordered');
  }

  /** Serializable transactions that ran at the same time as this one. */
  private rivals(me: Transaction): Transaction[] {
    if (me.isolation !== 'serializable' || me.snapshot === null) return [];
    return this.transactions.filter(
      (other) =>
        other !== me &&
        other.isolation === 'serializable' &&
        other.state !== 'aborted' &&
        other.snapshot !== null &&
        (other.state === 'active' || other.time > (me.snapshot as number)) &&
        (me.state === 'active' || me.time > other.snapshot),
    );
  }
}

/** The first one read something that the second one wrote. */
const touches = (reader: Transaction, writer: Transaction) =>
  [...reader.read].some((part) => writer.written.has(part));

function answer(items: Expression[], found: Values[], variables: Values): Answer {
  const isTotal = items.some(hasTotal);
  const first = found[0];
  if (!isTotal && !first) return { values: null, rows: 0 };
  const scope = { columns: first ?? {}, variables, rows: () => found };
  return {
    values: items.map((item) => evaluate(item, scope) as Value),
    rows: isTotal ? 1 : found.length,
  };
}

function checkTypes(shape: Table, values: Values): void {
  for (const { name, type } of shape.columns) {
    if ((typeof values[name] === 'number') !== (type === 'int')) {
      throw new RaceError(`${name} is ${type}`);
    }
  }
}
