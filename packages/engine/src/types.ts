export type Value = number | string;
export type Values = Record<string, Value>;
export type Type = 'int' | 'text';
export type Isolation = 'read committed' | 'repeatable read' | 'serializable';

export type Expression =
  | { kind: 'value'; value: Value }
  | { kind: 'variable'; name: string }
  | { kind: 'column'; name: string }
  | { kind: 'not'; of: Expression }
  | { kind: 'operation'; operator: Operator; left: Expression; right: Expression }
  /** `table` is set in goals, such as `sum(cards.balance)`. */
  | { kind: 'total'; of: 'count' | 'sum' | 'min' | 'max'; table?: string; column?: string };

export type Operator = '+' | '-' | '*' | '=' | '<>' | '<' | '<=' | '>' | '>=' | 'and' | 'or';

export interface Table {
  name: string;
  columns: { name: string; type: Type }[];
  /** Groups of columns that must be different in every row. */
  unique: string[][];
}

export type Statement =
  | { kind: 'begin'; isolation: Isolation }
  | { kind: 'commit' }
  | { kind: 'rollback' }
  | {
      kind: 'select';
      table: string;
      items: Expression[];
      into: string[];
      where: Expression | null;
      forUpdate: boolean;
    }
  | {
      kind: 'update';
      table: string;
      set: { column: string; to: Expression }[];
      where: Expression | null;
    }
  | {
      kind: 'insert';
      table: string;
      columns: string[];
      values: Expression[];
      skipConflicts: boolean;
    }
  | { kind: 'delete'; table: string; where: Expression | null }
  /** Runs in the app, not in the database, so it takes no turn of its own. */
  | { kind: 'stop'; reason: string; when: Expression };

export interface Line {
  /** Position in the source, counted from 1. */
  number: number;
  text: string;
  statement: Statement;
}

export interface Setup {
  tables: Table[];
  rows: { table: string; values: Values }[];
}

/** Two people run the same program at the same time. */
export interface Race {
  setup: Setup;
  program: Line[];
  goal: Expression;
  people: [Values, Values];
}

/** A mistake in what somebody wrote. */
export class RaceError extends Error {
  readonly line: number | null;
  constructor(message: string, line: number | null = null) {
    super(message);
    this.line = line;
  }
}
