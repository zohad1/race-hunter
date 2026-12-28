import type { RaceSource } from '@race-hunter/engine';
import { useState } from 'react';
import { OWN, useSession } from '../store.ts';
import styles from './Attempts.module.css';

/** The program that both people run, with a mark where each of them is. */
export default function Program() {
  const { scenario, attemptId } = useSession();
  const [isEditing, setIsEditing] = useState(false);
  const isOwn = attemptId === OWN;
  return (
    <section key={scenario.id} className={styles.program} aria-labelledby="program-title">
      <div className={styles.head}>
        <h2 id="program-title" className={styles.title}>
          What each of them runs
        </h2>
        <button type="button" onClick={() => setIsEditing(!isEditing)}>
          {isEditing ? 'Done' : isOwn ? 'Keep editing' : 'Change it'}
        </button>
      </div>
      {isEditing ? <Editor /> : <Listing />}
    </section>
  );
}

function Listing() {
  const { race, run, at } = useSession();
  const now = [0, 1].map((lane) => {
    const latest = run.moments.slice(0, at + 1).findLast((moment) => moment.lane === lane);
    return latest?.query ?? latest?.lines.at(-1) ?? null;
  });
  return (
    <ol className={styles.code}>
      {race.program.map(({ number, text, statement }, i) => (
        <li key={number} data-app={statement.kind === 'stop' || undefined}>
          {now.map((line, lane) => (
            <i key={lane} data-on={line === i ? lane : undefined} />
          ))}
          <code>{text}</code>
        </li>
      ))}
    </ol>
  );
}

const PARTS = [
  { part: 'program', label: 'Program', rows: 9 },
  { part: 'setup', label: 'Tables', rows: 4 },
  { part: 'goal', label: 'Rule that must hold at the end', rows: 2 },
] as const satisfies { part: keyof RaceSource; label: string; rows: number }[];

function Editor() {
  const { source, problem, edit } = useSession();
  return (
    <div className={styles.editor}>
      {PARTS.map(({ part, label, rows }) => (
        <label key={part}>
          {label}
          <textarea
            rows={rows}
            spellCheck={false}
            maxLength={2000}
            value={source[part]}
            aria-invalid={problem?.part === part}
            onChange={(event) => edit({ ...source, [part]: event.target.value })}
          />
        </label>
      ))}
      <p className={styles.problem} role="alert">
        {problem && `${problem.message}${problem.line ? ` (line ${problem.line})` : ''}`}
      </p>
    </div>
  );
}
