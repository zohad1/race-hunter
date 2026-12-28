import type { Search } from '@race-hunter/engine';
import type { CSSProperties } from 'react';
import { OWN, searchOf, useSession } from '../store.ts';
import styles from './Attempts.module.css';

/** Every way to write the program, with the share of orders that break it. */
export default function Attempts() {
  const { scenario, attemptId, own, search, openAttempt } = useSession();
  return (
    <section aria-labelledby="attempts-title">
      <h2 id="attempts-title" className={styles.title}>
        How the code is written
      </h2>
      <ul className={styles.list}>
        {scenario.attempts.map((attempt) => (
          <li key={attempt.id}>
            <Choice
              name={attempt.name}
              isOpen={attemptId === attempt.id}
              search={searchOf(scenario, attempt)}
              onOpen={() => openAttempt(attempt.id)}
            />
            {attemptId === attempt.id && <p className={styles.why}>{attempt.why}</p>}
          </li>
        ))}
        {own[scenario.id] && (
          <li>
            <Choice
              name="Your version"
              isOpen={attemptId === OWN}
              search={attemptId === OWN ? search : null}
              onOpen={() => openAttempt(OWN)}
            />
          </li>
        )}
      </ul>
    </section>
  );
}

function Choice({
  name,
  isOpen,
  search,
  onOpen,
}: {
  name: string;
  isOpen: boolean;
  search: Search | null;
  onOpen: () => void;
}) {
  return (
    <button type="button" className={styles.choice} aria-pressed={isOpen} onClick={onOpen}>
      <span>{name}</span>
      {search && <Result search={search} />}
    </button>
  );
}

function Result({ search: { outcomes } }: { search: Search }) {
  const total = outcomes.length;
  const broken = outcomes.filter(({ isSafe }) => !isSafe).length;
  const refused = outcomes.filter(({ isRefused }) => isRefused).length;
  let text = 'always safe';
  if (broken > 0) text = `breaks in ${broken} of ${total}`;
  else if (refused > 0) text = `safe, ${refused} of ${total} retry`;
  return (
    <>
      <small>{text}</small>
      <span
        className={styles.bar}
        style={{ '--broken-share': `${(broken / total) * 100}%` } as CSSProperties}
      />
    </>
  );
}
