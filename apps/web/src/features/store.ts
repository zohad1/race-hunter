import {
  complete,
  explore,
  type Order,
  play,
  type Race,
  RaceError,
  type RaceSource,
  type Run,
  readRace,
  type Search,
  SourceError,
} from '@race-hunter/engine';
import { type Attempt, SCENARIOS, type Scenario, sourceOf } from '@race-hunter/scenarios';
import { create } from 'zustand';
import { clearest } from '../lib/order.ts';

export const OWN = 'own';

export interface Problem {
  message: string;
  line: number | null;
  part: 'setup' | 'program' | 'goal' | null;
}

export interface Session {
  scenario: Scenario;
  /** `own` after the visitor changed the program. */
  attemptId: string;
  source: RaceSource;
  race: Race;
  search: Search;
  order: Order;
  run: Run;
  /** The moment that is shown in the tables. */
  at: number;
  /** A mistake in the visitor's own text. The last good race stays on the track. */
  problem: Problem | null;
  /** The visitor's own version of each story. */
  own: Record<string, RaceSource>;

  openScenario: (id: string) => void;
  openAttempt: (id: string) => void;
  edit: (source: RaceSource) => void;
  setOrder: (order: Order, at?: number) => void;
  setAt: (at: number) => void;
}

/** Everything that follows from the text of a race. */
function prepare(source: RaceSource, wanted: Order | null) {
  const race = readRace(source);
  const search = explore(race);
  const order = wanted ? complete(race, wanted) : clearest(search.outcomes);
  return { source, race, search, problem: null, ...follow(race, order) };
}

function follow(race: Race, order: Order) {
  const run = play(race, order);
  return { order, run, at: run.moments.length - 1 };
}

const [first] = SCENARIOS;

function fromAddress() {
  const [scenarioId, attemptId, turns = ''] = location.hash.slice(1).split('/');
  const scenario = SCENARIOS.find(({ id }) => id === scenarioId) ?? first;
  const attempt = scenario.attempts.find(({ id }) => id === attemptId) ?? scenario.attempts[0];
  const order = /^[01]{1,40}$/.test(turns) ? [...turns].map(Number) : null;
  return { scenario, attemptId: attempt.id, ...prepare(sourceOf(scenario, attempt), order) };
}

export const useSession = create<Session>((set, get) => ({
  ...fromAddress(),
  own: {},

  openScenario: (id) => {
    const scenario = SCENARIOS.find((candidate) => candidate.id === id) ?? first;
    const [attempt] = scenario.attempts;
    set({ scenario, attemptId: attempt.id, ...prepare(sourceOf(scenario, attempt), null) });
  },

  openAttempt: (id) => {
    const { scenario, order, own, edit } = get();
    const attempt = scenario.attempts.find((candidate) => candidate.id === id);
    const mine = own[scenario.id];
    // The same timing again, to see if this attempt survives it.
    if (attempt) set({ attemptId: id, ...prepare(sourceOf(scenario, attempt), order) });
    else if (mine) edit(mine);
  },

  edit: (source) => {
    const { order, scenario, own } = get();
    try {
      set({ ...prepare(source, order), attemptId: OWN, own: { ...own, [scenario.id]: source } });
    } catch (error) {
      if (!(error instanceof RaceError)) throw error;
      const part = error instanceof SourceError ? error.part : null;
      set({
        source,
        attemptId: OWN,
        own: { ...own, [scenario.id]: source },
        problem: { message: error.message, line: error.line, part },
      });
    }
  },

  setOrder: (wanted, at) => {
    const { race } = get();
    const next = follow(race, complete(race, wanted));
    set({ ...next, at: Math.min(at ?? next.at, next.at) });
  },

  setAt: (at) => set(({ run }) => ({ at: Math.max(0, Math.min(at, run.moments.length - 1)) })),
}));

/** Keeps the address up to date, so that a race can be shared or reloaded. */
useSession.subscribe(({ scenario, attemptId, order }) => {
  if (attemptId === OWN) return;
  const address = `#${scenario.id}/${attemptId}/${order.join('')}`;
  if (location.hash !== address) history.replaceState(null, '', address);
});

/** How each attempt of a story does over all orders. Counted once. */
const counted = new WeakMap<Attempt, Search>();
export function searchOf(scenario: Scenario, attempt: Attempt): Search {
  const known = counted.get(attempt);
  if (known) return known;
  const search = explore(readRace(sourceOf(scenario, attempt)));
  counted.set(attempt, search);
  return search;
}
