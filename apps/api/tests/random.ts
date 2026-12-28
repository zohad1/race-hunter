import type { RaceSource } from '@race-hunter/engine';

/** Small random programs that touch the same few rows, so that they get in each other's way. */

const SETUP = `create table a (id int primary key, n int)
create table b (id int unique, who text)
insert into a values (1, 5), (2, 5)
insert into b values (1, 'x')`;

export function randomRace(seed: number): RaceSource {
  const random = generator(seed);
  const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)] as T;
  const condition = () =>
    pick([
      'id = :mine',
      'id = :other',
      'id = 1',
      'n > 4',
      'n < 7 and id <> :mine',
      'n = :v',
      'id > 0',
    ]);
  const statement = () =>
    pick([
      () => `select n into :v from a where id = ${pick([':mine', ':other', '1'])}`,
      () => `select n into :v from a where id = ${pick([':mine', '1'])} for update`,
      () => `select sum(n), count(*) into :v, :w from a where ${condition()}`,
      () => 'select count(*) into :w from b',
      () => `update a set n = n ${pick(['+', '-'])} ${pick(['1', ':mine'])} where ${condition()}`,
      () => `update a set n = :v + ${pick(['0', '1', '3'])} where ${condition()}`,
      () => `update a set id = id + ${pick(['1', '2'])} where id = :mine`,
      () => `update b set who = :me where id = ${pick(['1', ':mine'])}`,
      () => `update b set id = ${pick(['1', '2', ':mine'])} where who = 'x'`,
      () => `insert into b (id, who) values (${pick(['2', ':mine', ':other + 1'])}, :me)`,
      () => `insert into b (id, who) values (${pick(['2', ':mine'])}, :me) on conflict do nothing`,
      () => `insert into a (id, n) values (${pick(['3', ':mine + 2'])}, :v)`,
      () => `delete from ${pick(['a where id = :mine', 'a where n > 5', 'b where id = 1'])}`,
      () => `stop 'Enough' if ${pick([':rows = 0', ':v > 6', ':w > 1'])}`,
    ])();
  const lines = Array.from({ length: 2 + Math.floor(random() * 3) }, statement);
  const isolation = pick(['', 'read committed', 'repeatable read', 'serializable', 'serializable']);
  if (isolation) {
    lines.unshift(`begin isolation level ${isolation}`);
    if (random() < 0.15) lines.push('rollback', 'select count(*) into :w from a');
    else lines.push('commit');
  }
  const other = pick([1, 2]);
  return {
    setup: SETUP,
    // Isolation is set for everybody, but one person can stop early and miss the rest.
    program: lines.some((line) => !line.startsWith('stop') && !line.startsWith('begin'))
      ? lines.join('\n')
      : 'select count(*) from a',
    goal: 'sum(a.n) = 10',
    people: [
      { me: 'ann', mine: 1, other: 2, v: 5, w: 0 },
      { me: 'ben', mine: other, other: 3 - other, v: 6, w: 0 },
    ],
  };
}

export function randomOrder(seed: number): number[] {
  const random = generator(seed);
  return Array.from({ length: 40 }, () => (random() < 0.5 ? 0 : 1));
}

/** Always the same numbers for the same seed, so that a failure can be repeated (mulberry32). */
function generator(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}
