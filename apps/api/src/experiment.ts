import { setTimeout as sleep } from 'node:timers/promises';
import type { Race } from '@race-hunter/engine';
import { Arena } from './arena.ts';
import { Person } from './person.ts';

export interface Experiment {
  times: number;
  /** How often the rule was broken. */
  broken: number;
  /** How often the database refused somebody. */
  refused: number;
  version: string;
}

/** Lets both people run freely, many times, and counts what happens. Nobody chooses the order. */
export function experiment(
  url: string,
  race: Race,
  { times, delay }: { times: number; delay: number },
): Promise<Experiment> {
  return Arena.use(url, race, async (arena) => {
    const result: Experiment = { times, broken: 0, refused: 0, version: await arena.version() };
    for (let i = 0; i < times; i++) {
      if (i > 0) await arena.reset();
      const people = race.people.map(
        (values, lane) => new Person(arena.people[lane] as Arena['watcher'], race.program, values),
      );
      await Promise.all(
        people.map(async (person, lane) => {
          if (lane === 1 && delay > 0) await sleep(delay);
          while (!person.ending) await person.turn();
        }),
      );
      if (!(await arena.isSafe())) result.broken += 1;
      if (people.some(({ ending }) => ending?.kind === 'refused')) result.refused += 1;
    }
    return result;
  });
}
