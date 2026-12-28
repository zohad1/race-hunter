import type { RaceSource, Values } from '@race-hunter/engine';

/** One way to write the program. */
export interface Attempt {
  id: string;
  name: string;
  program: string;
  /** Only when this attempt also changes the tables. */
  setup?: string;
  /** Why it works or fails. */
  why: string;
}

export interface Scenario {
  id: string;
  title: string;
  /** What two people do at the same time. */
  story: string;
  /** The rule in words. The same rule as `goal`. */
  rule: string;
  /** What it means when the rule is broken. */
  damage: string;
  setup: string;
  goal: string;
  names: [string, string];
  people: [Values, Values];
  attempts: [Attempt, ...Attempt[]];
  /** Where this went wrong for real. */
  source: { text: string; url: string };
}

export const sourceOf = (
  { setup, goal, people }: Scenario,
  attempt: Pick<Attempt, 'program' | 'setup'>,
): RaceSource => ({ setup: attempt.setup ?? setup, goal, people, program: attempt.program });
