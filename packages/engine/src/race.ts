import { parseGoal, parseProgram, parseSetup } from './parse.ts';
import { type Race, RaceError, type Values } from './types.ts';

/** A race as text, which is how it is written, shared and sent to the API. */
export interface RaceSource {
  setup: string;
  program: string;
  goal: string;
  /** Variables of the two people. Both have the same names. */
  people: [Values, Values];
}

export function readRace({ setup: setupText, program, goal, people }: RaceSource): Race {
  const names = Object.keys(people[0]);
  if (names.join() !== Object.keys(people[1]).join()) {
    throw new RaceError('Both people need the same variables');
  }
  const setup = within('setup', () => parseSetup(setupText));
  return {
    setup,
    program: within('program', () => parseProgram(program, setup, names)),
    goal: within('goal', () => parseGoal(goal, setup)),
    people,
  };
}

/** Says which text a mistake is in. */
export class SourceError extends RaceError {
  readonly part: 'setup' | 'program' | 'goal';
  constructor(part: SourceError['part'], { message, line }: RaceError) {
    super(message, line);
    this.part = part;
  }
}

function within<T>(part: SourceError['part'], read: () => T): T {
  try {
    return read();
  } catch (error) {
    throw error instanceof RaceError ? new SourceError(part, error) : error;
  }
}
