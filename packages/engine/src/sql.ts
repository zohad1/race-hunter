import type { Expression, Setup, Statement, Value, Values } from './types.ts';

/**
 * Writes statements for a real PostgreSQL. Only parts that were understood by the parser are
 * written, names are quoted and values are escaped, so nothing else can get through.
 */

export function setupToSql({ tables, rows }: Setup): string[] {
  return [
    ...tables.map(({ name, columns, unique }) => {
      const parts = [
        ...columns.map((column) => `${quote(column.name)} ${column.type} not null`),
        ...unique.map((group) => `unique (${group.map(quote).join(', ')})`),
      ];
      return `create table ${quote(name)} (${parts.join(', ')})`;
    }),
    ...rows.map(
      ({ table, values }) =>
        `insert into ${quote(table)} (${Object.keys(values).map(quote).join(', ')}) values (${Object.values(values).map(literal).join(', ')})`,
    ),
  ];
}

export function toSql(statement: Exclude<Statement, { kind: 'stop' }>, variables: Values): string {
  const write = (expression: Expression) => toExpression(expression, variables);
  const where = (condition: Expression | null) => (condition ? ` where ${write(condition)}` : '');
  switch (statement.kind) {
    case 'begin':
      return `begin isolation level ${statement.isolation}`;
    case 'commit':
    case 'rollback':
      return statement.kind;
    case 'select':
      return `select ${statement.items.map(write).join(', ')} from ${quote(statement.table)}${where(statement.where)}${statement.forUpdate ? ' for update' : ''}`;
    case 'update': {
      const set = statement.set.map(({ column, to }) => `${quote(column)} = ${write(to)}`);
      return `update ${quote(statement.table)} set ${set.join(', ')}${where(statement.where)}`;
    }
    case 'insert':
      return `insert into ${quote(statement.table)} (${statement.columns.map(quote).join(', ')}) values (${statement.values.map(write).join(', ')})${statement.skipConflicts ? ' on conflict do nothing' : ''}`;
    case 'delete':
      return `delete from ${quote(statement.table)}${where(statement.where)}`;
  }
}

function toExpression(expression: Expression, variables: Values): string {
  switch (expression.kind) {
    case 'value':
      return literal(expression.value);
    case 'variable':
      return literal(variables[expression.name] ?? 0);
    case 'column':
      return quote(expression.name);
    case 'not':
      return `(not ${toExpression(expression.of, variables)})`;
    case 'total':
      if (expression.of === 'count') return 'count(*)::int';
      return `coalesce(${expression.of}(${quote(expression.column ?? '')}), 0)::int`;
    case 'operation':
      return `(${toExpression(expression.left, variables)} ${expression.operator} ${toExpression(expression.right, variables)})`;
  }
}

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;
const literal = (value: Value) =>
  typeof value === 'number' ? `(${value})` : `'${value.replaceAll("'", "''")}'::text`;
