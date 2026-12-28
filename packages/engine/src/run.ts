import {
  type Answer,
  type Contents,
  Database,
  type Refusal,
  Refused,
  type Transaction,
  type Work,
} from './database.ts';
import { evaluate, isTrue } from './evaluate.ts';
import { type Line, type Race, RaceError, type Values } from './types.ts';

/** Which person takes each turn: 0 or 1. */
export type Order = number[];

export type Ending =
  | { kind: 'done' }
  /** The app decided to stop, for example because nothing was left. */
  | { kind: 'stopped'; reason: string }
  /** The database refused, and the app would have to try again. */
  | { kind: 'refused'; refusal: Refusal };

export interface Moment {
  lane: number;
  /** Lines of the program that ran in this turn, as positions in the program. */
  lines: number[];
  /** The line that talked to the database. */
  query: number | null;
  /** Whom the query has to wait for. */
  isWaiting: boolean;
  /** This is the end of an earlier wait, not a turn. */
  isResumed: boolean;
  answer: Answer | null;
  variables: Values;
  /** Set when this was the last thing the person did. */
  ending: Ending | null;
  contents: Contents;
}

export interface Run {
  /** The tables before anybody did anything. */
  start: Contents;
  moments: Moment[];
  endings: (Ending | null)[];
  /** People who can take the next turn. Empty when everything is over. */
  ready: number[];
  tables: Record<string, Values[]>;
  /** If the rule still holds at the end. */
  isSafe: boolean;
}

interface Lane {
  index: number;
  at: number;
  variables: Values;
  transaction: Transaction | null;
  /** A query outside a transaction is a small transaction of its own. */
  isSingle: boolean;
  work: Work | null;
  ending: Ending | null;
}

export const NOTHING_FOUND = 'No row was found';

/** Plays the race in one exact order. The same order always gives the same result. */
export function play(race: Race, order: Order): Run {
  return new Player(race).play(order);
}

class Player {
  private readonly race: Race;
  private readonly database: Database;
  private readonly lanes: Lane[];
  private readonly moments: Moment[] = [];

  constructor(race: Race) {
    this.race = race;
    this.database = new Database(race.setup);
    this.lanes = race.people.map((values, index) => ({
      index,
      at: 0,
      variables: { ...values, rows: 0 },
      transaction: null,
      isSingle: false,
      work: null,
      ending: null,
    }));
  }

  play(order: Order): Run {
    const start = this.database.contents();
    for (const index of order) {
      const lane = this.lanes[index];
      if (lane && this.isReady(lane)) this.turn(lane);
    }
    const contents = this.database.contents();
    const tables = Object.fromEntries(
      Object.entries(contents).map(([name, rows]) => [
        name,
        rows.flatMap(({ now }) => (now ? [now] : [])),
      ]),
    );
    return {
      start,
      moments: this.moments,
      endings: this.lanes.map(({ ending }) => ending),
      ready: this.lanes.filter((lane) => this.isReady(lane)).map(({ index }) => index),
      tables,
      isSafe: evaluate(this.race.goal, { rows: (table) => tables[table ?? ''] ?? [] }) === true,
    };
  }

  private isReady(lane: Lane): boolean {
    return !lane.ending && !lane.work;
  }

  /** One trip to the database, with what the app does before and after it. */
  private turn(lane: Lane): void {
    const moment = this.newMoment(lane, false);
    for (;;) {
      const line = this.race.program[lane.at];
      if (!line) {
        this.finish(lane, moment, { kind: 'done' });
        break;
      }
      moment.lines.push(lane.at);
      const { statement } = line;
      if (statement.kind === 'begin') {
        lane.transaction = this.database.begin(lane.index, statement.isolation);
        lane.at += 1;
      } else if (statement.kind === 'stop') {
        lane.at += 1;
        if (this.stops(lane, line, moment)) break;
      } else {
        moment.query = lane.at;
        this.query(lane, line, moment);
        break;
      }
    }
    this.record(moment);
    this.wake();
  }

  private query(lane: Lane, line: Line, moment: Moment): void {
    const { statement } = line;
    if (statement.kind === 'commit' || statement.kind === 'rollback') {
      this.attempt(lane, line, moment, () => {
        const transaction = lane.transaction as Transaction;
        if (statement.kind === 'commit') this.database.commit(transaction);
        else this.database.abort(transaction);
        lane.transaction = null;
        lane.at += 1;
        this.goOn(lane, moment);
      });
      return;
    }
    if (!lane.transaction) {
      lane.transaction = this.database.begin(lane.index, 'read committed');
      lane.isSingle = true;
    }
    lane.work = this.database.run(statement, lane.variables, lane.transaction);
    this.advance(lane, moment);
  }

  /** Runs the query until it has an answer, must wait or is refused. */
  private advance(lane: Lane, moment: Moment): void {
    const line = this.race.program[lane.at] as Line;
    const transaction = lane.transaction as Transaction;
    this.attempt(lane, line, moment, () => {
      const step = (lane.work as Work).next();
      if (!step.done) {
        for (let next: Transaction | null = step.value; next; next = next.waitsFor) {
          if (next === transaction) throw new Refused('deadlock');
        }
        transaction.waitsFor = step.value;
        moment.isWaiting = true;
        return;
      }
      lane.work = null;
      moment.answer = step.value;
      if (lane.isSingle) {
        this.database.commit(transaction);
        lane.transaction = null;
        lane.isSingle = false;
      }
      this.keep(lane, line, step.value);
      lane.at += 1;
      if (line.statement.kind === 'select' && step.value.values === null) {
        this.finish(lane, moment, { kind: 'stopped', reason: NOTHING_FOUND });
      } else this.goOn(lane, moment);
    });
  }

  private attempt(lane: Lane, line: Line, moment: Moment, act: () => void): void {
    try {
      act();
    } catch (error) {
      if (error instanceof RaceError) throw new RaceError(error.message, line.number);
      if (!(error instanceof Refused)) throw error;
      this.finish(lane, moment, { kind: 'refused', refusal: error.refusal });
    }
  }

  private keep(lane: Lane, { statement }: Line, { values, rows }: Answer): void {
    lane.variables = { ...lane.variables, rows };
    if (statement.kind !== 'select' || !values) return;
    statement.into.forEach((name, i) => {
      lane.variables[name] = values[i] ?? 0;
    });
  }

  /** The app looks at the answer at once, so its decision belongs to the same turn. */
  private goOn(lane: Lane, moment: Moment): void {
    for (;;) {
      const line = this.race.program[lane.at];
      if (!line) {
        this.finish(lane, moment, { kind: 'done' });
        return;
      }
      if (line.statement.kind !== 'stop') return;
      moment.lines.push(lane.at);
      lane.at += 1;
      if (this.stops(lane, line, moment)) return;
    }
  }

  private stops(lane: Lane, { statement, number }: Line, moment: Moment): boolean {
    if (statement.kind !== 'stop') return false;
    try {
      if (!isTrue(statement.when, { variables: lane.variables })) return false;
    } catch (error) {
      throw error instanceof RaceError ? new RaceError(error.message, number) : error;
    }
    this.finish(lane, moment, { kind: 'stopped', reason: statement.reason });
    return true;
  }

  private finish(lane: Lane, moment: Moment, ending: Ending): void {
    if (lane.transaction) this.database.abort(lane.transaction);
    lane.transaction = null;
    lane.work = null;
    lane.ending = ending;
    moment.ending = ending;
  }

  /** A person who waited goes on as soon as the other transaction is over. */
  private wake(): void {
    for (const lane of this.lanes) {
      const transaction = lane.transaction;
      if (!lane.work || transaction?.waitsFor?.state === 'active') continue;
      if (transaction) transaction.waitsFor = null;
      const moment = this.newMoment(lane, true);
      moment.lines.push(lane.at);
      moment.query = lane.at;
      this.advance(lane, moment);
      this.record(moment);
      this.wake();
      return;
    }
  }

  private newMoment(lane: Lane, isResumed: boolean): Moment {
    return {
      lane: lane.index,
      lines: [],
      query: null,
      isWaiting: false,
      isResumed,
      answer: null,
      variables: {},
      ending: null,
      contents: {},
    };
  }

  private record(moment: Moment): void {
    moment.variables = { ...(this.lanes[moment.lane] as Lane).variables };
    moment.contents = this.database.contents();
    this.moments.push(moment);
  }
}
