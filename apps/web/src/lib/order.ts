import type { Moment, Order, Outcome } from '@race-hunter/engine';

/** Moves the turn at one place of the order to another. Turns of the same person are alike. */
export function move(order: Order, from: number, to: number): Order {
  const next = [...order];
  const [turn] = next.splice(from, 1);
  if (turn === undefined) return order;
  next.splice(to, 0, turn);
  return next;
}

/** Which turn of the order each moment belongs to. An ended wait is not a turn. */
export function turnsOf(moments: Moment[]): (number | null)[] {
  let turn = 0;
  return moments.map(({ isResumed }) => (isResumed ? null : turn++));
}

const switches = (order: Order) => order.filter((lane, i) => i > 0 && lane !== order[i - 1]).length;

/** The easiest order to follow among those that break the rule, or among all if none does. */
export function clearest(outcomes: Outcome[]): Order {
  const broken = outcomes.filter(({ isSafe }) => !isSafe);
  const choices = broken.length > 0 ? broken : outcomes;
  return choices.reduce<Order>(
    (best, { order }) => (best.length === 0 || switches(order) < switches(best) ? order : best),
    [],
  );
}
