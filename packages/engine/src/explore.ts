import { type Order, play, type Run } from './run.ts';
import type { Race } from './types.ts';

export interface Outcome {
  order: Order;
  isSafe: boolean;
  /** Somebody was refused by the database and would have to try again. */
  isRefused: boolean;
}

export interface Search {
  outcomes: Outcome[];
  /** False when there were more orders than the limit. */
  isComplete: boolean;
}

export const MOST_ORDERS = 5000;

/** Tries every order in which two people can take their turns. */
export function explore(race: Race, most = MOST_ORDERS): Search {
  const outcomes: Outcome[] = [];
  const waiting: Order[] = [[]];
  while (waiting.length > 0) {
    const order = waiting.pop() as Order;
    const run = play(race, order);
    if (run.ready.length > 0) {
      // The last one added is tried first, so person 0 comes before person 1.
      for (const lane of run.ready.toReversed()) waiting.push([...order, lane]);
      continue;
    }
    if (outcomes.length === most) return { outcomes, isComplete: false };
    outcomes.push(outcomeOf(order, run));
  }
  return { outcomes, isComplete: true };
}

const outcomeOf = (order: Order, { isSafe, endings }: Run): Outcome => ({
  order,
  isSafe,
  isRefused: endings.some((ending) => ending?.kind === 'refused'),
});

/** Completes an order that stops too early, and removes turns that nobody can take. */
export function complete(race: Race, order: Order): Order {
  const real: Order = [];
  let { ready } = play(race, real);
  for (const wanted of [...order, ...Array<number>(100).fill(-1)]) {
    if (ready.length === 0) break;
    const lane = wanted === -1 ? ready[0] : wanted;
    if (lane === undefined || !ready.includes(lane)) continue;
    real.push(lane);
    ({ ready } = play(race, real));
  }
  return real;
}
