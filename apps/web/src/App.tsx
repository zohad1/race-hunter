import { SCENARIOS } from '@race-hunter/scenarios';
import styles from './App.module.css';
import Attempts from './features/attempts/Attempts.tsx';
import Program from './features/attempts/Program.tsx';
import Tables from './features/database/Tables.tsx';
import Orders from './features/orders/Orders.tsx';
import Postgres from './features/real/Postgres.tsx';
import { useSession } from './features/store.ts';
import Track from './features/track/Track.tsx';

export default function App() {
  const { scenario, openScenario } = useSession();
  return (
    <>
      <header className={styles.header}>
        <h1>Race Hunter</h1>
        <nav aria-label="Stories">
          {SCENARIOS.map(({ id, title }) => (
            <button
              key={id}
              type="button"
              aria-pressed={scenario.id === id}
              onClick={() => openScenario(id)}
            >
              {title}
            </button>
          ))}
        </nav>
      </header>
      <main>
        <div className={styles.story}>
          <h2>{scenario.story}</h2>
          <p>
            <strong>{scenario.rule}.</strong>
            Drag their steps to change who comes first. Can you break the rule?
          </p>
        </div>
        <Track />
        <div className={styles.columns}>
          <Attempts />
          <Program />
          <div className={styles.side}>
            <Tables />
            <Orders />
          </div>
        </div>
        <Postgres />
      </main>
      <footer className={styles.footer}>
        <p>
          {scenario.source.text} <a href={scenario.source.url}>Read more</a>
        </p>
        <p>
          <a href="https://github.com/zohad1/race-hunter">Source code and how it works</a>
        </p>
      </footer>
    </>
  );
}
