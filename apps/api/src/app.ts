import rateLimit from '@fastify/rate-limit';
import { RaceError, type RaceSource, readRace, SourceError } from '@race-hunter/engine';
import Fastify, { type FastifyInstance } from 'fastify';
import pg from 'pg';
import { experiment } from './experiment.ts';
import { Queue } from './queue.ts';
import { replay } from './replay.ts';
import { experimentBody, replayBody } from './schemas.ts';

interface Options {
  databaseUrl: string;
  requestsPerMinute: number;
  logger?: boolean;
}

export async function createApp(options: Options): Promise<FastifyInstance> {
  const { databaseUrl, requestsPerMinute, logger = false } = options;
  const app = Fastify({ logger, bodyLimit: 16_384 });
  const queue = new Queue(4, 20);
  await app.register(rateLimit, { max: requestsPerMinute, timeWindow: '1 minute' });

  app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    if (error instanceof RaceError) {
      const part = error instanceof SourceError ? error.part : null;
      return reply.code(422).send({ error: { message: error.message, line: error.line, part } });
    }
    const status = error.statusCode ?? 500;
    if (status >= 500) request.log.error(error);
    // Messages from the database could tell a stranger about the server.
    const message = status === 500 ? 'The race could not be run.' : error.message;
    return reply.code(status).send({ error: { message, line: null, part: null } });
  });

  app.get('/api/health', async (_, reply) => {
    const client = new pg.Client({
      connectionString: databaseUrl,
      connectionTimeoutMillis: 3000,
    });
    client.on('error', () => {});
    try {
      await client.connect();
      const { rows } = await client.query<{ server_version: string }>('show server_version');
      return { status: 'ok', postgres: rows[0]?.server_version };
    } catch {
      return reply.code(503).send({ status: 'no database' });
    } finally {
      await client.end().catch(() => {});
    }
  });

  app.post<{ Body: { race: RaceSource; order: number[] } }>(
    '/api/replays',
    { schema: { body: replayBody } },
    ({ body }) => {
      const race = readRace(body.race);
      return queue.run(() => replay(databaseUrl, race, body.order));
    },
  );

  app.post<{ Body: { race: RaceSource; times: number; delay: number } }>(
    '/api/experiments',
    { schema: { body: experimentBody } },
    ({ body: { race: source, times, delay } }) => {
      const race = readRace(source);
      return queue.run(() => experiment(databaseUrl, race, { times, delay }));
    },
  );

  return app;
}
