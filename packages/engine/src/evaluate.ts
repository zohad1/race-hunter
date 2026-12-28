import { type Expression, RaceError, type Value, type Values } from './types.ts';

/** PostgreSQL stores an int in 32 bits. */
const LIMIT = 2 ** 31;

export type Result = Value | boolean;

export interface Scope {
  columns?: Values;
  variables?: Values;
  /** Rows for totals. A goal names its table, a query uses its own rows. */
  rows?: (table: string | undefined) => Values[];
}

export function evaluate(expression: Expression, scope: Scope): Result {
  switch (expression.kind) {
    case 'value':
      return expression.value;
    case 'variable':
      return known(scope.variables?.[expression.name], `:${expression.name}`);
    case 'column':
      return known(scope.columns?.[expression.name], expression.name);
    case 'not':
      return !evaluate(expression.of, scope);
    case 'total': {
      const rows = scope.rows?.(expression.table) ?? [];
      if (expression.of === 'count') return rows.length;
      const numbers = rows.map((row) => whole(row[expression.column ?? ''] as Value));
      if (expression.of === 'sum') return small(numbers.reduce((sum, n) => sum + n, 0));
      if (numbers.length === 0) return 0;
      return expression.of === 'min' ? Math.min(...numbers) : Math.max(...numbers);
    }
    case 'operation':
      return operate(expression, scope);
  }
}

export const isTrue = (condition: Expression | null, scope: Scope): boolean =>
  condition === null || evaluate(condition, scope) === true;

function operate(expression: Expression & { kind: 'operation' }, scope: Scope): Result {
  const left = evaluate(expression.left, scope);
  const right = evaluate(expression.right, scope);
  switch (expression.operator) {
    case 'and':
      return left === true && right === true;
    case 'or':
      return left === true || right === true;
    case '+':
      return small(whole(left) + whole(right));
    case '-':
      return small(whole(left) - whole(right));
    case '*':
      return small(whole(left) * whole(right));
  }
  if (typeof left !== typeof right) throw new RaceError(`Cannot compare ${left} with ${right}`);
  switch (expression.operator) {
    case '=':
      return left === right;
    case '<>':
      return left !== right;
    case '<':
      return left < right;
    case '<=':
      return left <= right;
    case '>':
      return left > right;
    case '>=':
      return left >= right;
  }
}

function known(value: Value | undefined, name: string): Value {
  if (value === undefined) throw new RaceError(`${name} has no value`);
  return value;
}

function whole(value: Result): number {
  if (typeof value !== 'number') throw new RaceError(`“${value}” is not a number`);
  return value;
}

function small(value: number): number {
  if (Math.abs(value) >= LIMIT) throw new RaceError('A number became too large');
  return value;
}
