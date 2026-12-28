import {
  type Contents,
  evaluate,
  type Line,
  type Moment,
  type Refusal,
  type Statement,
  type Values,
} from '@race-hunter/engine';

/** Says in a few words what somebody did in one turn. */
export function describe(
  moment: Moment,
  before: Contents,
  program: Line[],
  names: readonly string[],
): string {
  const { ending, isWaiting, lane } = moment;
  if (isWaiting) return `waits for ${names[1 - lane]}`;
  if (ending?.kind === 'refused') return `refused: ${REFUSALS[ending.refusal]}`;
  const action = act(moment, before, program);
  return ending?.kind === 'stopped'
    ? [action, `“${ending.reason}”`].filter(Boolean).join(', ')
    : action;
}

export const REFUSALS: Record<Refusal, string> = {
  'changed by someone else': 'changed meanwhile',
  'could not be ordered': 'no valid order',
  deadlock: 'deadlock',
  duplicate: 'already exists',
};

function act(
  { query, answer, contents, variables }: Moment,
  before: Contents,
  program: Line[],
): string {
  const statement = query === null ? null : program[query]?.statement;
  switch (statement?.kind) {
    case undefined:
      return '';
    case 'commit':
      return 'commits';
    case 'rollback':
      return 'takes it back';
    case 'select':
      if (!answer?.values) return 'finds nothing';
      if (statement.into.length === 0) return 'locks a row';
      return `reads ${statement.into.map((name, i) => `${name} = ${answer.values?.[i]}`).join(', ')}`;
    default: {
      const changes = changesOf(before, contents);
      if (changes.length > 0) return changes.slice(0, 2).join(', ');
      if (statement?.kind === 'update' && answer?.rows) return sameAgain(statement, variables);
      return 'changes nothing';
    }
  }
}

/** Writing a value that is already there. Often this is exactly how a change gets lost. */
function sameAgain({ set }: Statement & { kind: 'update' }, variables: Values): string {
  try {
    const parts = set.map(({ column, to }) => `${column} ${evaluate(to, { variables })}`);
    return `writes ${parts.join(', ')} again`;
  } catch {
    return 'writes the same again'; // The new value depends on the old one.
  }
}

/** What is different between two moments. */
export function changesOf(before: Contents, after: Contents): string[] {
  return Object.entries(after).flatMap(([table, rows]) => {
    const old = before[table] ?? [];
    return rows.flatMap((row, i) => {
      const now = latest(row);
      const then = old[i] ? latest(old[i]) : null;
      if (!then) return now ? [`adds to ${table}`] : [];
      if (!now) return [`removes from ${table}`];
      return Object.keys(now)
        .filter((column) => now[column] !== then[column])
        .map((column) => `${column} ${then[column]} → ${now[column]}`);
    });
  });
}

const latest = ({ now, next }: Contents[string][number]): Values | null =>
  next ? next.values : now;
