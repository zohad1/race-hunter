import {
  evaluate,
  type Race,
  setupToSql,
  type Table,
  type Value,
  type Values,
} from '@race-hunter/engine';
import pg from 'pg';

const { Client, escapeIdentifier } = pg;

/** Tables this small are always read whole, so that serializable gives the same answer each time. */
const SETTINGS = [
  'enable_indexscan = off',
  'enable_indexonlyscan = off',
  'enable_bitmapscan = off',
  "statement_timeout = '4s'",
  "idle_in_transaction_session_timeout = '10s'",
];

/** A private place in the database for one race: its own tables and one connection a person. */
export class Arena {
  readonly people: pg.Client[] = [];
  readonly watcher: pg.Client;
  private readonly race: Race;
  private readonly schema = `race_${crypto.randomUUID().replaceAll('-', '')}`;

  private constructor(url: string, race: Race) {
    this.race = race;
    const connect = () => {
      const client = new Client({ connectionString: url, connectionTimeoutMillis: 5000 });
      // A lost connection also rejects the query that needs it.
      client.on('error', () => {});
      return client;
    };
    this.watcher = connect();
    for (const _ of race.people) this.people.push(connect());
  }

  /** Opens an arena, uses it and always cleans up. */
  static async use<T>(url: string, race: Race, act: (arena: Arena) => Promise<T>): Promise<T> {
    const arena = new Arena(url, race);
    try {
      await arena.open();
      return await act(arena);
    } finally {
      await arena.close();
    }
  }

  private async open(): Promise<void> {
    const clients = [this.watcher, ...this.people];
    await Promise.all(clients.map((client) => client.connect()));
    const schema = escapeIdentifier(this.schema);
    await this.watcher.query(`create schema ${schema}`);
    const settings = [`search_path = ${schema}`, ...SETTINGS].map((setting) => `set ${setting}`);
    await Promise.all(clients.map((client) => client.query(settings.join(';'))));
    await this.watcher.query(setupToSql(this.race.setup).join(';'));
  }

  /** Puts the first rows back. */
  async reset(): Promise<void> {
    const names = this.race.setup.tables.map(({ name }) => escapeIdentifier(name));
    const rows = setupToSql(this.race.setup).filter((sql) => sql.startsWith('insert'));
    await this.watcher.query([`truncate ${names.join(', ')}`, ...rows].join(';'));
  }

  async tables(): Promise<Record<string, Values[]>> {
    const tables: Record<string, Values[]> = {};
    for (const { name, columns } of this.race.setup.tables) {
      const { rows } = await this.watcher.query<Values>(`select * from ${escapeIdentifier(name)}`);
      tables[name] = rows.map((row) => pick(row, columns));
    }
    return tables;
  }

  async isSafe(): Promise<boolean> {
    const tables = await this.tables();
    return evaluate(this.race.goal, { rows: (table) => tables[table ?? ''] ?? [] }) === true;
  }

  async version(): Promise<string> {
    const { rows } = await this.watcher.query<{ server_version: string }>('show server_version');
    return rows[0]?.server_version ?? 'unknown';
  }

  private async close(): Promise<void> {
    // Closing the two people first releases every lock they still hold.
    await Promise.allSettled(this.people.map((client) => client.end()));
    await this.watcher
      .query(`drop schema if exists ${escapeIdentifier(this.schema)} cascade`)
      .catch(() => {});
    await this.watcher.end().catch(() => {});
  }
}

const pick = (row: Values, columns: Table['columns']): Values =>
  Object.fromEntries(columns.map(({ name }) => [name, row[name] as Value]));
