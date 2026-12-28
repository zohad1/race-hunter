import type { Moment, Run } from '@race-hunter/engine';
import { type CSSProperties, type PointerEvent, useEffect, useRef, useState } from 'react';
import { describe } from '../../lib/describe.ts';
import { move, turnsOf } from '../../lib/order.ts';
import { useSession } from '../store.ts';
import styles from './Track.module.css';

const PACE = 750;
/** On a phone, time runs down. The same width is in the style sheet. */
const UPRIGHT = '(max-width: 760px)';

/** Both people on their lanes, with time running from the start line to the finish. */
export default function Track() {
  const { scenario, race, run, order, at, setOrder, setAt } = useSession();
  const lanes = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<number | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const { moments } = run;
  const turns = turnsOf(moments);
  const moved = useRef<number | null>(null);

  // The keyboard focus follows a step to its new place.
  useEffect(() => {
    if (moved.current === null || order.length === 0) return;
    lanes.current?.querySelector<HTMLElement>(`[data-turn="${moved.current}"]`)?.focus();
    moved.current = null;
  }, [order]);

  useEffect(() => {
    if (!isRunning) return;
    const timer = setTimeout(() => {
      if (at + 1 >= moments.length) setIsRunning(false);
      else setAt(at + 1);
    }, PACE);
    return () => clearTimeout(timer);
  }, [isRunning, at, moments.length, setAt]);

  const start = () => {
    setAt(0);
    setIsRunning(true);
  };

  const shift = (turn: number, to: number) => {
    if (to < 0 || to >= order.length || order[turn] === order[to]) return false;
    setOrder(move(order, turn, to));
    return true;
  };

  const drag = (event: PointerEvent<HTMLElement>) => {
    if (held === null || !lanes.current) return;
    const box = lanes.current.getBoundingClientRect();
    const share = matchMedia(UPRIGHT).matches
      ? (event.clientY - box.top) / box.height
      : (event.clientX - box.left) / box.width;
    const place = Math.max(0, Math.min(moments.length - 1, Math.floor(share * moments.length)));
    const target = turns.slice(0, place + 1).findLast((turn) => turn !== null);
    if (target !== undefined && target !== null && target !== held && shift(held, target)) {
      setHeld(target);
    }
  };

  const verdict = verdictOf(run, scenario.damage, scenario.names);
  return (
    <section
      className={styles.track}
      aria-label="Track"
      data-broken={!run.isSafe || undefined}
      style={{ '--slots': moments.length } as CSSProperties}
    >
      <div className={styles.names}>
        {scenario.names.map((name) => (
          <span key={name}>{name}</span>
        ))}
      </div>
      <div
        className={styles.lanes}
        ref={lanes}
        onPointerMove={drag}
        onPointerUp={() => setHeld(null)}
        onPointerCancel={() => setHeld(null)}
      >
        <span className={styles.head} style={{ '--slot': at + 1 } as CSSProperties} />
        {moments.map((moment, i) => {
          const turn = turns[i] ?? null;
          const before = moments[i - 1]?.contents ?? run.start;
          const text = describe(moment, before, race.program, scenario.names);
          const place = { '--slot': i + 1, '--lane': moment.lane + 1 } as CSSProperties;
          return (
            <button
              key={i}
              type="button"
              className={styles.step}
              style={place}
              data-lane={moment.lane}
              data-turn={turn}
              data-state={stateOf(moment)}
              data-later={i > at || undefined}
              data-held={(turn !== null && held === turn) || undefined}
              aria-label={`${scenario.names[moment.lane]} ${text}`}
              aria-describedby="track-help"
              onPointerDown={(event) => {
                if (turn === null || event.button !== 0) return;
                event.currentTarget.parentElement?.setPointerCapture(event.pointerId);
                setIsRunning(false);
                setHeld(turn);
                setAt(i);
              }}
              onClick={() => setAt(i)}
              onKeyDown={(event) => {
                const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
                if (!by || turn === null) return;
                event.preventDefault();
                if (shift(turn, turn + by)) moved.current = turn + by;
              }}
            >
              <span>{text}</span>
            </button>
          );
        })}
      </div>
      <div className={styles.finish}>
        <p className={styles.verdict} role="status">
          {verdict}
        </p>
        <button type="button" onClick={isRunning ? () => setIsRunning(false) : start}>
          {isRunning ? 'Pause' : 'Play it slowly'}
        </button>
      </div>
      <p id="track-help" className="visually-hidden">
        Press the arrow keys to move this step earlier or later.
      </p>
    </section>
  );
}

function stateOf({ isWaiting, ending }: Moment): string {
  if (isWaiting) return 'waits';
  return ending?.kind ?? 'runs';
}

function verdictOf({ isSafe, endings }: Run, damage: string, names: readonly string[]): string {
  if (!isSafe) return damage;
  const refused = endings.findIndex((ending) => ending?.kind === 'refused');
  if (refused >= 0) return `Safe, but ${names[refused]} must try again`;
  return 'The rule holds';
}
