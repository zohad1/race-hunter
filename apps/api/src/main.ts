import { createApp } from './app.ts';
import { config } from './config.ts';

/** Starts the API, with its own PostgreSQL when no other one is given. */
const local = config.databaseUrl
  ? null
  : await import('./local.ts').then(({ startLocalPostgres }) => startLocalPostgres('.data/api'));

const app = await createApp({
  databaseUrl: config.databaseUrl ?? (local?.url as string),
  requestsPerMinute: config.requestsPerMinute,
  logger: true,
});
await app.listen({ port: config.port, host: config.host });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close();
    await local?.stop();
    process.exit(0);
  });
}
