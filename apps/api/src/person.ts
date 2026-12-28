import {
  type Answer,
  type Ending,
  isTrue,
  type Line,
  NOTHING_FOUND,
  type Refusal,
  toSql,
  type Value,
  type Values,
} from '@race-hunter/engine';
import type pg from 'pg';

const REFUSALS: Record<string, Refusal> = {
  '40001': 'changed by someone else',
  '40P01': 'deadlock',
  '23505': 'duplicate',
};

export interface Turn {
  lines: number[];
  query: number | null;
  answer: Answer | null;
  ending: Ending | null;
}

/** The app that one person uses: it sends queries, looks at the answers and decides. */
export class Person {
  ending: Ending | null = null;
  private readonly client: pg.Client;
  private readonly program: Line[];
  private variables: Values;
  private at = 0;
  private isOpen = false;

  constructor(client: pg.Client, program: Line[], variables: Values) {
    this.client = client;
    this.program = program;
    this.variables = { ...variables, rows: 0 };
  }

  /** One trip to the database, with what the app does before and after it. */
  async turn(): Promise<Turn> {
    const turn: Turn = { lines: [], query: null, answer: null, ending: null };
    if (!(await this.runApp(turn))) return turn;
    const { statement } = this.program[this.at] as Line;
    if (statement.kind === 'stop') throw new Error('The app part ends before a query');
    turn.query = this.at;
    turn.lines.push(this.at);
    this.at += 1;
    try {
      const result = await this.client.query<Value[]>({
        text: toSql(statement, this.variables),
        rowMode: 'array',
      });
      if (statement.kind === 'commit' || statement.kind === 'rollback') this.isOpen = false;
      else {
        const values = statement.kind === 'select' ? (result.rows[0] ?? null) : null;
        const rows = result.rowCount ?? 0;
        turn.answer = { values, rows };
        this.variables = { ...this.variables, rows };
        if (statement.kind === 'select') {
          if (!values) return await this.finish(turn, { kind: 'stopped', reason: NOTHING_FOUND });
          statement.into.forEach((name, i) => {
            this.variables[name] = values[i] as Value;
          });
        }
      }
    } catch (error) {
      const refusal = refusalOf(error);
      if (!refusal) throw error;
      return await this.finish(turn, { kind: 'refused', refusal });
    }
    await this.runApp(turn, true);
    return turn;
  }

  /** Runs lines that need no answer. Says if there is a query left. */
  private async runApp(turn: Turn, isAfter = false): Promise<boolean> {
    for (;;) {
      const line = this.program[this.at];
      if (!line) {
        await this.finish(turn, { kind: 'done' });
        return false;
      }
      const { statement } = line;
      if (statement.kind === 'stop') {
        turn.lines.push(this.at);
        this.at += 1;
        if (isTrue(statement.when, { variables: this.variables })) {
          await this.finish(turn, { kind: 'stopped', reason: statement.reason });
          return false;
        }
      } else if (statement.kind === 'begin' && !isAfter) {
        turn.lines.push(this.at);
        this.at += 1;
        await this.client.query(toSql(statement, {}));
        this.isOpen = true;
      } else return true;
    }
  }

  private async finish(turn: Turn, ending: Ending): Promise<Turn> {
    if (this.isOpen) await this.client.query('rollback');
    this.isOpen = false;
    this.ending = ending;
    turn.ending = ending;
    return turn;
  }
}

function refusalOf(error: unknown): Refusal | null {
  const { code, message } = error as { code?: string; message?: string };
  // PostgreSQL uses one code for two different reasons.
  if (code === '40001' && message?.includes('read/write dependencies')) {
    return 'could not be ordered';
  }
  return REFUSALS[code ?? ''] ?? null;
}
