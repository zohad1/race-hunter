import {
  type Expression,
  type Isolation,
  type Line,
  type Operator,
  RaceError,
  type Setup,
  type Statement,
  type Table,
  type Value,
  type Values,
} from './types.ts';

/** Reads a small part of SQL. Everything it accepts means the same in PostgreSQL. */

const LARGEST = 1_000_000_000;
const MOST_LINES = 12;
const TOKEN = /\s*(?:(\d+)|'((?:[^']|'')*)'|(:?[a-z_][a-z0-9_]*)|(<>|!=|<=|>=|[-+*=<>(),.;]))/iy;
const KEYWORDS = new Set(
  'and or not select from where update set insert into values delete for on conflict do nothing begin commit rollback stop if create table primary key unique'.split(
    ' ',
  ),
);

interface Token {
  kind: 'number' | 'text' | 'word' | 'sign';
  text: string;
}

class Reader {
  private readonly tokens: Token[] = [];
  private at = 0;
  private readonly line: number | null;

  constructor(source: string, line: number | null) {
    this.line = line;
    TOKEN.lastIndex = 0;
    let end = 0;
    while (source.slice(end).trim()) {
      TOKEN.lastIndex = end;
      const match = TOKEN.exec(source);
      if (!match) this.fail(`“${source.slice(end).trim().slice(0, 12)}” is not understood`);
      const [, number, text, word, sign] = match as RegExpExecArray;
      if (number !== undefined) this.tokens.push({ kind: 'number', text: number });
      else if (text !== undefined)
        this.tokens.push({ kind: 'text', text: text.replaceAll("''", "'") });
      else if (word !== undefined) this.tokens.push({ kind: 'word', text: word.toLowerCase() });
      else this.tokens.push({ kind: 'sign', text: sign === '!=' ? '<>' : (sign as string) });
      end = TOKEN.lastIndex;
    }
  }

  fail(message: string): never {
    throw new RaceError(message, this.line);
  }

  get isDone(): boolean {
    return this.at >= this.tokens.length;
  }

  private get next(): Token | undefined {
    return this.tokens[this.at];
  }

  /** Takes these words or signs if they come next. */
  has(...texts: string[]): boolean {
    const isNext = texts.every((text, i) => {
      const token = this.tokens[this.at + i];
      return token?.text === text && token.kind !== 'text';
    });
    if (isNext) this.at += texts.length;
    return isNext;
  }

  need(...texts: string[]): void {
    if (!this.has(...texts)) {
      this.fail(`Expected “${texts.join(' ')}” ${this.place()}`);
    }
  }

  place(): string {
    return this.next ? `before “${this.next.text}”` : 'at the end';
  }

  name(): string {
    const token = this.next;
    if (token?.kind !== 'word' || token.text.startsWith(':') || KEYWORDS.has(token.text)) {
      this.fail(`Expected a name ${this.place()}`);
    }
    this.at += 1;
    return (token as Token).text;
  }

  text(): string {
    const token = this.next;
    if (token?.kind !== 'text') this.fail(`Expected a text in quotes ${this.place()}`);
    this.at += 1;
    return (token as Token).text;
  }

  list<T>(read: () => T): T[] {
    const items = [read()];
    while (this.has(',')) items.push(read());
    return items;
  }

  finish(): void {
    this.has(';');
    if (!this.isDone) this.fail(`Did not expect “${this.next?.text}”`);
  }

  expression(): Expression {
    let left = this.both();
    while (this.has('or')) {
      left = { kind: 'operation', operator: 'or', left, right: this.both() };
    }
    return left;
  }

  private both(): Expression {
    let left = this.negation();
    while (this.has('and')) {
      left = { kind: 'operation', operator: 'and', left, right: this.negation() };
    }
    return left;
  }

  private negation(): Expression {
    return this.has('not') ? { kind: 'not', of: this.negation() } : this.comparison();
  }

  private comparison(): Expression {
    const left = this.sum();
    for (const operator of ['=', '<>', '<=', '>=', '<', '>'] as const) {
      if (this.has(operator)) return { kind: 'operation', operator, left, right: this.sum() };
    }
    return left;
  }

  private sum(): Expression {
    let left = this.product();
    for (;;) {
      const operator: Operator | null = this.has('+') ? '+' : this.has('-') ? '-' : null;
      if (!operator) return left;
      left = { kind: 'operation', operator, left, right: this.product() };
    }
  }

  private product(): Expression {
    let left = this.single();
    while (this.has('*')) {
      left = { kind: 'operation', operator: '*', left, right: this.single() };
    }
    return left;
  }

  private single(): Expression {
    if (this.has('(')) {
      const inside = this.expression();
      this.need(')');
      return inside;
    }
    if (this.has('-')) {
      const right = this.single();
      return { kind: 'operation', operator: '-', left: { kind: 'value', value: 0 }, right };
    }
    const token = this.next;
    if (token?.kind === 'number') {
      this.at += 1;
      return { kind: 'value', value: this.number(token.text) };
    }
    if (token?.kind === 'text') return { kind: 'value', value: this.text() };
    if (token?.kind === 'word' && token.text.startsWith(':')) {
      this.at += 1;
      return { kind: 'variable', name: token.text.slice(1) };
    }
    const name = this.name();
    if (!this.has('(')) return { kind: 'column', name };
    if (name !== 'count' && name !== 'sum' && name !== 'min' && name !== 'max') {
      this.fail(`“${name}” is not a function here. Use count, sum, min or max`);
    }
    const total: Expression = { kind: 'total', of: name as 'count' };
    if (!this.has('*')) {
      const first = this.name();
      if (this.has('.')) {
        total.table = first;
        total.column = this.name();
      } else if (name === 'count') total.table = first;
      else total.column = first;
    } else if (name !== 'count') this.fail(`Use ${name} with a column`);
    this.need(')');
    return total;
  }

  private number(text: string): number {
    const value = Number(text);
    if (value > LARGEST) this.fail(`${text} is too large`);
    return value;
  }

  value(): Value {
    const isNegative = this.has('-');
    const token = this.next;
    if (token?.kind === 'text' && !isNegative) return this.text();
    if (token?.kind !== 'number') this.fail(`Expected a number or a text ${this.place()}`);
    this.at += 1;
    const value = this.number((token as Token).text);
    return isNegative ? -value : value;
  }
}

export function parseSetup(source: string): Setup {
  const setup: Setup = { tables: [], rows: [] };
  source.split('\n').forEach((text, i) => {
    if (isEmpty(text)) return;
    const reader = new Reader(withoutComment(text), i + 1);
    if (reader.has('create', 'table')) setup.tables.push(readTable(reader));
    else if (reader.has('insert', 'into')) readRows(reader, setup);
    else reader.fail('Only “create table” and “insert into” can be used here');
    reader.finish();
  });
  if (setup.tables.length === 0) throw new RaceError('At least one table is needed');
  if (setup.tables.length > 4) throw new RaceError('At most 4 tables');
  if (setup.rows.length > 12) throw new RaceError('At most 12 rows');
  return setup;
}

function readTable(reader: Reader): Table {
  const table: Table = { name: reader.name(), columns: [], unique: [] };
  reader.need('(');
  reader.list(() => {
    if (reader.has('unique', '(') || reader.has('primary', 'key', '(')) {
      const group = reader.list(() => reader.name());
      reader.need(')');
      for (const name of group) {
        if (!table.columns.some((column) => column.name === name)) {
          reader.fail(`There is no column “${name}”`);
        }
      }
      table.unique.push(group);
      return;
    }
    const name = reader.name();
    const type = reader.name();
    if (type !== 'int' && type !== 'text') reader.fail('Columns can be int or text');
    if (table.columns.some((column) => column.name === name)) reader.fail(`Two columns “${name}”`);
    table.columns.push({ name, type: type as 'int' });
    if (reader.has('primary', 'key') || reader.has('unique')) table.unique.push([name]);
  });
  reader.need(')');
  return table;
}

function readRows(reader: Reader, setup: Setup): void {
  const name = reader.name();
  const table = setup.tables.find((candidate) => candidate.name === name);
  if (!table) {
    reader.fail(`There is no table “${name}”`);
    return;
  }
  reader.need('values');
  reader.list(() => {
    reader.need('(');
    const list = reader.list(() => reader.value());
    reader.need(')');
    if (list.length !== table.columns.length) {
      reader.fail(`${name} has ${table.columns.length} columns`);
    }
    const values: Values = {};
    table.columns.forEach((column, i) => {
      const value = list[i] as Value;
      if ((typeof value === 'number') !== (column.type === 'int')) {
        reader.fail(`${column.name} is ${column.type}`);
      }
      values[column.name] = value;
    });
    for (const group of table.unique) {
      const isTaken = setup.rows.some(
        (row) => row.table === name && group.every((key) => row.values[key] === values[key]),
      );
      if (isTaken) reader.fail(`Two rows have the same ${group.join(' and ')}`);
    }
    setup.rows.push({ table: name, values });
  });
}

export function parseProgram(source: string, setup: Setup, given: string[]): Line[] {
  const lines: Line[] = [];
  const known = new Set([...given, 'rows']);
  source.split('\n').forEach((text, i) => {
    if (isEmpty(text)) return;
    const reader = new Reader(withoutComment(text), i + 1);
    const statement = readStatement(reader);
    reader.finish();
    checkNames(statement, setup, known, reader);
    lines.push({ number: i + 1, text: text.trim(), statement });
  });
  if (!lines.some(({ statement }) => statement.kind !== 'stop')) {
    throw new RaceError('The program is empty');
  }
  checkTransactions(lines);
  if (lines.length > MOST_LINES) throw new RaceError(`At most ${MOST_LINES} lines`);
  return lines;
}

function checkTransactions(lines: Line[]): void {
  let isOpen = false;
  for (const { number, statement } of lines) {
    if (statement.kind === 'begin') {
      if (isOpen) throw new RaceError('A transaction is already open', number);
      isOpen = true;
    } else if (statement.kind === 'commit' || statement.kind === 'rollback') {
      if (!isOpen) throw new RaceError('There is no “begin” before this', number);
      isOpen = false;
    }
  }
  if (isOpen) throw new RaceError('The transaction never ends. Add “commit”');
}

function readStatement(reader: Reader): Statement {
  if (reader.has('begin')) {
    if (reader.isDone || reader.has(';')) return { kind: 'begin', isolation: 'read committed' };
    reader.need('isolation', 'level');
    for (const isolation of ['read committed', 'repeatable read', 'serializable'] as Isolation[]) {
      if (reader.has(...isolation.split(' '))) return { kind: 'begin', isolation };
    }
    return reader.fail('Use read committed, repeatable read or serializable');
  }
  if (reader.has('commit')) return { kind: 'commit' };
  if (reader.has('rollback')) return { kind: 'rollback' };
  if (reader.has('stop')) {
    const reason = reader.text();
    reader.need('if');
    return { kind: 'stop', reason, when: reader.expression() };
  }
  const where = () => (reader.has('where') ? reader.expression() : null);
  if (reader.has('select')) {
    const items = reader.list(() => reader.expression());
    const early = reader.has('into') ? variables(reader) : null;
    reader.need('from');
    const table = reader.name();
    const condition = where();
    const forUpdate = reader.has('for', 'update');
    const into = early ?? (reader.has('into') ? variables(reader) : []);
    if (into.length > 0 && into.length !== items.length) {
      reader.fail(`${items.length} values cannot go into ${into.length} variables`);
    }
    const totals = items.filter(hasTotal).length;
    if (totals > 0 && totals < items.length) reader.fail('Do not mix totals and plain columns');
    if (totals > 0 && forUpdate) reader.fail('PostgreSQL does not allow “for update” with a total');
    return { kind: 'select', table, items, into, where: condition, forUpdate };
  }
  if (reader.has('update')) {
    const table = reader.name();
    reader.need('set');
    const set = reader.list(() => {
      const column = reader.name();
      reader.need('=');
      return { column, to: reader.expression() };
    });
    return { kind: 'update', table, set, where: where() };
  }
  if (reader.has('insert', 'into')) {
    const table = reader.name();
    reader.need('(');
    const columns = reader.list(() => reader.name());
    reader.need(')', 'values', '(');
    const values = reader.list(() => reader.expression());
    reader.need(')');
    if (values.length !== columns.length) reader.fail('Columns and values do not match');
    const skipConflicts = reader.has('on', 'conflict', 'do', 'nothing');
    return { kind: 'insert', table, columns, values, skipConflicts };
  }
  if (reader.has('delete', 'from')) {
    return { kind: 'delete', table: reader.name(), where: where() };
  }
  return reader.fail('Start with select, update, insert, delete, begin, commit, rollback or stop');
}

/** `into :stock, :price` or, as in PostgreSQL functions, `into stock, price`. */
const variables = (reader: Reader) =>
  reader.list(() => {
    const target = reader.expression();
    if (target.kind !== 'variable')
      return reader.fail('Write variables with a colon, as in :stock');
    return target.name;
  });

function checkNames(statement: Statement, setup: Setup, known: Set<string>, reader: Reader): void {
  const table = 'table' in statement ? findTable(setup, statement.table, reader) : null;
  const need = (name: string) => {
    if (!table?.columns.some((column) => column.name === name)) {
      reader.fail(`There is no column “${name}”${table ? ` in ${table.name}` : ' here'}`);
    }
  };
  const check = (expression: Expression | null, wanted: 'condition' | 'value', totals = false) => {
    if (!expression) return;
    visit(expression, (part) => {
      if (part.kind === 'column') need(part.name);
      if (part.kind === 'variable' && !known.has(part.name)) {
        reader.fail(`:${part.name} has no value yet`);
      }
      if (part.kind === 'total') {
        if (!totals) reader.fail('A total can only be used in select');
        if (part.table) reader.fail('Write count(*)');
        if (part.column) need(part.column);
      }
    });
    if (isCondition(expression) !== (wanted === 'condition')) {
      reader.fail(wanted === 'condition' ? 'Expected a comparison' : 'Expected a value');
    }
  };
  switch (statement.kind) {
    case 'select':
      for (const item of statement.items) check(item, 'value', true);
      check(statement.where, 'condition');
      for (const name of statement.into) known.add(name);
      break;
    case 'update':
      for (const { column, to } of statement.set) {
        need(column);
        check(to, 'value');
      }
      check(statement.where, 'condition');
      break;
    case 'insert':
      for (const column of statement.columns) need(column);
      for (const value of statement.values) {
        visit(value, (part) => {
          if (part.kind === 'column') reader.fail(`Write :${part.name} for a variable`);
        });
        check(value, 'value');
      }
      if (new Set(statement.columns).size !== table?.columns.length) {
        reader.fail(`Give a value for every column of ${statement.table}`);
      }
      break;
    case 'delete':
      check(statement.where, 'condition');
      break;
    case 'stop':
      check(statement.when, 'condition');
      break;
  }
}

function findTable(setup: Setup, name: string, reader: Reader): Table {
  const table = setup.tables.find((candidate) => candidate.name === name);
  return table ?? reader.fail(`There is no table “${name}”`);
}

/** A goal compares totals of the final tables, such as `count(orders) <= 1`. */
export function parseGoal(source: string, setup: Setup): Expression {
  const reader = new Reader(source, null);
  const goal = reader.expression();
  reader.finish();
  if (!isCondition(goal)) reader.fail('The rule must compare something, as in count(orders) <= 1');
  visit(goal, (part) => {
    if (part.kind === 'column') reader.fail(`Write a total, such as sum(${part.name}.price)`);
    if (part.kind === 'variable') reader.fail('Variables cannot be used in the rule');
    if (part.kind !== 'total') return;
    if (!part.table) reader.fail('Name the table, as in count(orders)');
    const table = findTable(setup, part.table as string, reader);
    const column = table.columns.find(({ name }) => name === part.column);
    if (part.column && !column) reader.fail(`There is no column “${part.column}”`);
    if (part.of !== 'count' && column?.type !== 'int') reader.fail('Totals need an int column');
  });
  return goal;
}

export function visit(expression: Expression, see: (part: Expression) => void): void {
  see(expression);
  if (expression.kind === 'operation') {
    visit(expression.left, see);
    visit(expression.right, see);
  } else if (expression.kind === 'not') visit(expression.of, see);
}

function isCondition(expression: Expression): boolean {
  if (expression.kind === 'not') return isCondition(expression.of);
  if (expression.kind !== 'operation') return false;
  const { operator, left, right } = expression;
  if (operator === 'and' || operator === 'or') return isCondition(left) && isCondition(right);
  if (isCondition(left) || isCondition(right)) return false;
  return !['+', '-', '*'].includes(operator);
}

export function hasTotal(expression: Expression): boolean {
  let found = false;
  visit(expression, ({ kind }) => {
    found ||= kind === 'total';
  });
  return found;
}

/** Two dashes inside quotes are not a comment. */
const withoutComment = (text: string) => text.replace(/^((?:[^'-]|'[^']*'|-(?!-))*)--.*$/, '$1');
const isEmpty = (text: string) => withoutComment(text).trim() === '';
