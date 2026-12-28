/** Lets a few jobs run at once and makes the others wait. Refuses when too many are waiting. */
export class Queue {
  private running = 0;
  private readonly waiting: (() => void)[] = [];
  private readonly mostRunning: number;
  private readonly mostWaiting: number;

  constructor(mostRunning: number, mostWaiting: number) {
    this.mostRunning = mostRunning;
    this.mostWaiting = mostWaiting;
  }

  async run<T>(job: () => Promise<T>): Promise<T> {
    if (this.running >= this.mostRunning) {
      if (this.waiting.length >= this.mostWaiting) throw new BusyError();
      // Whoever finishes hands over the place, so `running` stays the same.
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    } else this.running += 1;
    try {
      return await job();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.running -= 1;
    }
  }
}

export class BusyError extends Error {
  readonly statusCode = 503;
  constructor() {
    super('Too many races at the moment. Try again in a few seconds.');
  }
}
