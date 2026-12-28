import type { Outcome } from '@race-hunter/engine';
import { useSession } from '../store.ts';
import styles from './Orders.module.css';

const MOST_SHOWN = 120;

/** One small track for every order in which the two can take their turns. */
export default function Orders() {
  const { search, order, scenario, setOrder } = useSession();
  const { outcomes, isComplete } = search;
  const broken = outcomes.filter(({ isSafe }) => !isSafe).length;
  const open = order.join('');
  const longest = Math.max(...outcomes.map((outcome) => outcome.order.length));

  // Broken ones first when there are too many to show.
  const shown =
    outcomes.length <= MOST_SHOWN
      ? outcomes
      : [...outcomes].sort((a, b) => Number(a.isSafe) - Number(b.isSafe)).slice(0, MOST_SHOWN);

  return (
    <section aria-labelledby="orders-title">
      <h2 id="orders-title" className={styles.title}>
        {broken === 0
          ? `Safe in all ${outcomes.length} possible orders`
          : `${broken} of ${outcomes.length} possible orders break it`}
      </h2>
      <ul className={styles.orders}>
        {shown.map((outcome) => {
          const id = outcome.order.join('');
          return (
            <li key={id}>
              <button
                type="button"
                className={styles.order}
                data-broken={!outcome.isSafe || undefined}
                aria-pressed={id === open}
                aria-label={nameOf(outcome, scenario.names)}
                onClick={() => setOrder(outcome.order)}
              >
                <svg
                  viewBox={`0 0 ${longest * 10} 20`}
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  {outcome.order.map((lane, i) => (
                    <rect
                      key={i}
                      x={i * 10 + 1}
                      y={lane * 10 + 2}
                      width={8}
                      height={6}
                      className={lane === 0 ? styles.one : styles.two}
                    />
                  ))}
                </svg>
              </button>
            </li>
          );
        })}
      </ul>
      {(shown.length < outcomes.length || !isComplete) && (
        <p className={styles.more}>
          {isComplete
            ? `The first ${shown.length} are shown.`
            : `There are more orders than can be tried. These are from the first ${outcomes.length}.`}
        </p>
      )}
    </section>
  );
}

const nameOf = ({ order, isSafe }: Outcome, names: readonly string[]) =>
  `${order.map((lane) => names[lane]).join(', ')}: ${isSafe ? 'safe' : 'breaks the rule'}`;
