import type { Order, RaceSource } from '@race-hunter/engine';
import { useEffect, useState } from 'react';
import { experiment, findPostgres, replay } from '../../lib/api.ts';
import { useSession } from '../store.ts';
import styles from './Postgres.module.css';

const TIMES = 100;

/** Runs the same race on a real PostgreSQL, if there is a server. */
export default function Postgres() {
  const { source, order, problem } = useSession();
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    void findPostgres().then(setVersion);
  }, []);
  return (
    <section className={styles.real} aria-labelledby="real-title">
      <h2 id="real-title">Is this what a real database does?</h2>
      <p>
        Yes. The tests of this project play every order of these stories on PostgreSQL, and compare
        each answer with what you see here.
      </p>
      {version && (
        // A new race needs new answers.
        <Buttons
          key={JSON.stringify([source, order])}
          source={source}
          order={order}
          version={version}
          isDisabled={problem !== null}
        />
      )}
    </section>
  );
}

function Buttons({
  source,
  order,
  version,
  isDisabled,
}: {
  source: RaceSource;
  order: Order;
  version: string;
  isDisabled: boolean;
}) {
  const [message, setMessage] = useState('');
  const [isBusy, setIsBusy] = useState(false);

  const run = async (act: () => Promise<string>) => {
    setIsBusy(true);
    setMessage('Running…');
    try {
      setMessage(await act());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The server did not answer.');
    } finally {
      setIsBusy(false);
    }
  };

  const playOnce = () =>
    run(async () => {
      const { isAsPredicted, isSafe, moments } = await replay(source, order);
      if (!isAsPredicted) return 'PostgreSQL answered differently. Please report this race.';
      const end = isSafe ? 'The rule held.' : 'The rule was broken there too.';
      return `PostgreSQL ${version} gave the same answer in all ${moments.length} steps. ${end}`;
    });

  const letRun = () =>
    run(async () => {
      const { broken, refused, times } = await experiment(source, TIMES);
      const again = refused > 0 ? ` Somebody was refused in ${refused}.` : '';
      return broken === 0
        ? `The rule held in all ${times} races.${again}`
        : `The rule was broken in ${broken} of ${times} races.${again}`;
    });

  return (
    <div className={styles.buttons}>
      <button type="button" disabled={isBusy || isDisabled} onClick={playOnce}>
        Play this order on PostgreSQL {version}
      </button>
      <button type="button" disabled={isBusy || isDisabled} onClick={letRun}>
        Let them race freely {TIMES} times
      </button>
      <p role="status">{message}</p>
    </div>
  );
}
