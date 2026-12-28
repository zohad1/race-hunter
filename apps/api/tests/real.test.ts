import { explore, play, type RaceSource, readRace } from '@race-hunter/engine';
import { SCENARIOS, sourceOf } from '@race-hunter/scenarios';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { startLocalPostgres } from '../src/local.ts';
import { replay, summary } from '../src/replay.ts';
import { randomOrder, randomRace } from './random.ts';

/** How many random races to compare. CI and a careful person can ask for more. */
const RANDOM_RACES = Number(process.env.RANDOM_RACES ?? 150);
const AT_ONCE = 6;

let database: Awaited<ReturnType<typeof startLocalPostgres>>;
let app: FastifyInstance;

beforeAll(async () => {
  database = await startLocalPostgres('.data/test');
  app = await createApp({ databaseUrl: database.url, requestsPerMinute: 10_000 });
});

afterAll(async () => {
  await app?.close();
  await database?.stop();
});

async function each<T>(items: T[], act: (item: T) => Promise<void>): Promise<void> {
  const left = [...items];
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let item = left.shift(); item !== undefined; item = left.shift()) await act(item);
    }),
  );
}

describe('the engine says what PostgreSQL does', () => {
  it('in every order of every story', { timeout: 120_000 }, async () => {
    const jobs = SCENARIOS.flatMap((scenario) =>
      scenario.attempts.flatMap((attempt) => {
        const race = readRace(sourceOf(scenario, attempt));
        return explore(race).outcomes.map(({ order }) => ({ race, order }));
      }),
    );
    expect(jobs.length).toBeGreaterThan(200);
    await each(jobs, async ({ race, order }) => {
      expect(summary(await replay(database.url, race, order))).toEqual(summary(play(race, order)));
    });
  });

  it(`in ${RANDOM_RACES} random races`, { timeout: 900_000 }, async () => {
    const seeds = Array.from({ length: RANDOM_RACES }, (_, i) => i);
    await each(seeds, async (seed) => {
      const race = readRace(randomRace(seed));
      const order = randomOrder(seed + 1_000_000);
      const real = summary(await replay(database.url, race, order));
      expect({ seed, ...real }).toEqual({ seed, ...summary(play(race, order)) });
    });
  });
});

describe('the API', () => {
  const [ticket] = SCENARIOS;
  const first = sourceOf(ticket, ticket.attempts[0]);
  const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload });
  const wrong = (change: Partial<RaceSource>) =>
    post('/api/replays', { race: { ...first, ...change }, order: [0, 1] });

  it('says which PostgreSQL it uses', async () => {
    const response = await app.inject('/api/health');
    expect(response.json()).toMatchObject({ status: 'ok', postgres: expect.stringMatching(/^18/) });
  });

  it('replays one order', async () => {
    const response = await post('/api/replays', { race: first, order: [0, 1, 0, 0, 1, 1] });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      isSafe: false,
      isAsPredicted: true,
      tables: { orders: [{ buyer: 'Ayesha' }, { buyer: 'Bilal' }] },
    });
  });

  it('counts what happens when nobody chooses the order', async () => {
    const race = (id: string) => {
      const attempt = ticket.attempts.find((candidate) => candidate.id === id);
      return sourceOf(ticket, attempt ?? ticket.attempts[0]);
    };
    const broken = await post('/api/experiments', { race: race('first'), times: 30 });
    expect(broken.json().broken).toBeGreaterThan(0);
    for (const id of ['lock', 'single', 'serializable']) {
      const fixed = await post('/api/experiments', { race: race(id), times: 30 });
      expect(fixed.json()).toMatchObject({ times: 30, broken: 0 });
    }
  });

  it('explains mistakes with the line', async () => {
    const response = await wrong({ program: 'begin\nselect price from tickets\ncommit' });
    expect(response.statusCode).toBe(422);
    expect(response.json().error).toMatchObject({ part: 'program', line: 2 });
    expect((await wrong({ goal: 'count(orders)' })).json().error.part).toBe('goal');
  });

  it('never passes anything else to the database', async () => {
    for (const program of [
      'drop table tickets',
      'select stock from tickets; drop table tickets',
      'select pg_sleep(10) from tickets',
      'select usename from pg_user',
      'update tickets set stock = (select 1)',
    ]) {
      expect((await wrong({ program })).statusCode, program).toBe(422);
    }
    const quote = "x'); drop table orders; --";
    const race = { ...first, people: [{ me: quote }, { me: quote }] };
    const response = await post('/api/replays', { race, order: [0, 0, 0, 1, 1, 1] });
    expect(response.json().tables.orders).toEqual([{ buyer: quote }]);
  });

  it('refuses requests of the wrong shape', async () => {
    expect((await wrong({ setup: 'x'.repeat(3000) })).statusCode).toBe(400);
    expect((await post('/api/replays', { race: first, order: [0, 7] })).statusCode).toBe(400);
    expect((await post('/api/experiments', { race: first, times: 9999 })).statusCode).toBe(400);
  });

  it('leaves nothing behind in the database', async () => {
    const client = new pg.Client({ connectionString: database.url });
    await client.connect();
    const { rows } = await client.query("select 1 from pg_namespace where nspname like 'race%'");
    await client.end();
    expect(rows).toEqual([]);
  });
});
