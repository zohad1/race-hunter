import { setTimeout as sleep } from 'node:timers/promises';
import { type Order, play, type Race, type Run, type Values } from '@race-hunter/engine';
import { Arena } from './arena.ts';
import { Person, type Turn } from './person.ts';

export interface ReplayMoment extends Turn {
  lane: number;
  isWaiting: boolean;
  isResumed: boolean;
}

export interface Replay {
  moments: ReplayMoment[];
  tables: Record<string, Values[]>;
  isSafe: boolean;
  /** If the browser's engine predicted every answer. */
  isAsPredicted: boolean;
  version: string;
}

/** Plays a race on a real PostgreSQL, in exactly the given order. */
export function replay(url: string, race: Race, order: Order): Promise<Replay> {
  return Arena.use(url, race, async (arena) => {
    const people = race.people.map(
      (values, i) => new Person(client(arena, i), race.program, values),
    );
    const ids = await Promise.all(people.map((_, i) => processOf(arena, i)));
    const moments: ReplayMoment[] = [];
    const waiting = new Map<number, Promise<Turn>>();

    for (const lane of order) {
      const person = people[lane];
      if (!person || person.ending || waiting.has(lane)) continue;
      const turn = person.turn();
      // Failures are handled where the turn is awaited.
      turn.catch(() => {});
      const other = 1 - lane;
      const isWaiting =
        (await isBlocked(arena, ids[lane] as number, turn)) &&
        // If both wait for each other, PostgreSQL refuses this one within a moment.
        !waiting.has(other);
      if (isWaiting) {
        waiting.set(lane, turn);
        const { lines, query } = predictLines(race, order, moments.length);
        moments.push({ lane, lines, query, answer: null, ending: null, ...flags(true, false) });
      } else moments.push({ lane, ...(await turn), ...flags(false, false) });

      const earlier = waiting.get(other);
      if (earlier && !(await isBlocked(arena, ids[other] as number, earlier))) {
        waiting.delete(other);
        const { lines, query, ...rest } = await earlier;
        const after = lines.slice(lines.indexOf(query ?? -1));
        moments.push({ lane: other, lines: after, query, ...rest, ...flags(false, true) });
      }
    }
    const tables = await arena.tables();
    const isSafe = await arena.isSafe();
    const isAsPredicted = isSame(play(race, order), { moments, tables, isSafe });
    return { moments, tables, isSafe, isAsPredicted, version: await arena.version() };
  });
}

const flags = (isWaiting: boolean, isResumed: boolean) => ({ isWaiting, isResumed });
const client = (arena: Arena, lane: number) => arena.people[lane] as Arena['watcher'];

/** While a query waits, the app has not reported its lines yet. They do not depend on the answer. */
function predictLines(race: Race, order: Order, at: number) {
  const { lines = [], query = null } = play(race, order).moments[at] ?? {};
  return { lines, query };
}

async function processOf(arena: Arena, lane: number): Promise<number> {
  const { rows } = await client(arena, lane).query<{ id: number }>('select pg_backend_pid() as id');
  return rows[0]?.id ?? 0;
}

/** Waits until the turn is over or PostgreSQL reports that it is held up by a lock. */
async function isBlocked(arena: Arena, id: number, turn: Promise<Turn>): Promise<boolean> {
  let isOver = false;
  const end = () => {
    isOver = true;
  };
  turn.then(end, end);
  for (;;) {
    await Promise.race([turn.catch(() => {}), sleep(2)]);
    if (isOver) return false;
    const { rows } = await arena.watcher.query<{ is_blocked: boolean }>(
      'select cardinality(pg_blocking_pids($1)) > 0 as is_blocked',
      [id],
    );
    if (rows[0]?.is_blocked && !isOver) {
      // Its own deadlock check has to pass first, so that a later deadlock is found by the other.
      await sleep(20);
      return !isOver;
    }
  }
}

/** Compares everything a person could notice. */
export function isSame(run: Run, real: Pick<Replay, 'moments' | 'tables' | 'isSafe'>): boolean {
  return JSON.stringify(summary(run)) === JSON.stringify(summary(real));
}

export function summary({
  moments,
  tables,
  isSafe,
}: Pick<Replay, 'moments' | 'tables' | 'isSafe'>) {
  return {
    moments: moments.map((m) => ({
      lane: m.lane,
      lines: m.lines,
      state: m.isWaiting ? 'waits' : m.isResumed ? 'resumes' : 'runs',
      answer: m.answer,
      ending: m.ending,
    })),
    // The order of rows in a table has no meaning.
    tables: Object.entries(tables).map(([name, rows]) => [
      name,
      rows.map((row) => JSON.stringify(Object.entries(row).sort())).sort(),
    ]),
    isSafe,
  };
}
