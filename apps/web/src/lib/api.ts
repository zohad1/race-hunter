import type { Order, RaceSource } from '@race-hunter/engine';

/** The optional server with a real PostgreSQL. */

export interface Replay {
  isSafe: boolean;
  isAsPredicted: boolean;
  version: string;
  moments: unknown[];
}

export interface Experiment {
  times: number;
  broken: number;
  refused: number;
  version: string;
}

/** The version of PostgreSQL, or `null` if there is no server. */
export async function findPostgres(): Promise<string | null> {
  try {
    const response = await fetch('/api/health', { signal: AbortSignal.timeout(4000) });
    if (!response.headers.get('content-type')?.includes('json')) return null;
    const { postgres } = (await response.json()) as { postgres?: string };
    return postgres ?? null;
  } catch {
    return null;
  }
}

export const replay = (race: RaceSource, order: Order) => post<Replay>('replays', { race, order });

export const experiment = (race: RaceSource, times: number) =>
  post<Experiment>('experiments', { race, times });

async function post<T>(path: string, body: object): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.error?.message ?? 'The server did not answer.');
  return answer as T;
}
