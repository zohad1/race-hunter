import { describe, expect, it } from 'vitest';
import { complete, explore, play, readRace } from '../src/index.ts';

const race = (program: string) =>
  readRace({
    setup: 'create table t (id int primary key, n int)\ninsert into t values (1, 1), (2, 1)',
    program,
    goal: 'sum(t.n) = 4',
    people: [
      { mine: 1, theirs: 2 },
      { mine: 2, theirs: 1 },
    ],
  });
const kinds = (r: ReturnType<typeof play>) => r.endings.map((ending) => ending?.kind);

describe('play', () => {
  it('loses a change when both write back what they read', () => {
    const careless = race(
      'select n into :n from t where id = 1\nupdate t set n = :n + 1 where id = 1',
    );
    expect(play(careless, [0, 0, 1, 1]).isSafe).toBe(true);
    expect(play(careless, [0, 1, 0, 1]).isSafe).toBe(false);
  });

  it('makes the second one wait, and lets it go on by itself', () => {
    const { moments, isSafe } = play(
      race('begin\nupdate t set n = n + 1 where id = 1\ncommit'),
      [0, 1, 0, 1],
    );
    expect(moments.map((m) => [m.lane, m.isWaiting, m.isResumed])).toEqual([
      [0, false, false],
      [1, true, false],
      [0, false, false],
      [1, false, true],
      [1, false, false],
    ]);
    expect(isSafe).toBe(true);
  });

  it('ends a deadlock by refusing the one who closed the circle', () => {
    const crossed = race(
      'begin\nupdate t set n = n + 1 where id = :mine\nupdate t set n = n + 1 where id = :theirs\ncommit',
    );
    const run = play(crossed, [0, 1, 0, 1, 0]);
    expect(run.endings[1]).toEqual({ kind: 'refused', refusal: 'deadlock' });
    expect(kinds(run)).toEqual(['done', 'refused']);
  });

  it('forgets everything from a transaction that stopped', () => {
    const { tables } = play(
      race("begin\nupdate t set n = 9 where id = :mine\nstop 'No' if :rows = 1\ncommit"),
      [0, 1],
    );
    expect(tables.t).toEqual([
      { id: 1, n: 1 },
      { id: 2, n: 1 },
    ]);
  });

  it('shows changes that are not committed only to their owner', () => {
    const { moments } = play(
      race('begin\nupdate t set n = 5 where id = :mine\nselect sum(n) into :sum from t\ncommit'),
      [0, 0, 1, 1],
    );
    expect(moments[1]?.variables.sum).toBe(6);
    expect(moments[3]?.variables.sum).toBe(6);
    expect(moments[0]?.contents.t?.[0]).toEqual({
      now: { id: 1, n: 1 },
      next: { lane: 0, values: { id: 1, n: 5 } },
      lockedBy: 0,
    });
  });
});

describe('explore', () => {
  it('tries every order once', () => {
    const { outcomes, isComplete } = explore(
      race(
        'select n from t where id = 1\nselect n from t where id = 1\nselect n from t where id = 1',
      ),
    );
    // Two people with three turns each: 6 over 3.
    expect(outcomes).toHaveLength(20);
    expect(new Set(outcomes.map(({ order }) => order.join(''))).size).toBe(20);
    expect(isComplete).toBe(true);
  });

  it('says when it had to stop early', () => {
    const { outcomes, isComplete } = explore(race('select n from t where id = 1\n'.repeat(8)), 100);
    expect(outcomes).toHaveLength(100);
    expect(isComplete).toBe(false);
  });

  it('repairs an order that does not fit', () => {
    const simple = race('update t set n = 2 where id = :mine');
    expect(complete(simple, [1, 1, 1])).toEqual([1, 0]);
  });
});
