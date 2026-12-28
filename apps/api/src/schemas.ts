/** What the API accepts. Anything else is answered with 400 before it reaches the database. */

const text = (maxLength: number) => ({ type: 'string', minLength: 1, maxLength }) as const;

const person = {
  type: 'object',
  maxProperties: 6,
  propertyNames: { pattern: '^[a-z_][a-z0-9_]{0,30}$' },
  additionalProperties: {
    anyOf: [
      { type: 'integer', minimum: -1_000_000_000, maximum: 1_000_000_000 },
      { type: 'string', maxLength: 60 },
    ],
  },
} as const;

const race = {
  type: 'object',
  additionalProperties: false,
  required: ['setup', 'program', 'goal', 'people'],
  properties: {
    setup: text(2000),
    program: text(2000),
    goal: text(300),
    people: { type: 'array', minItems: 2, maxItems: 2, items: person },
  },
} as const;

export const replayBody = {
  type: 'object',
  additionalProperties: false,
  required: ['race', 'order'],
  properties: {
    race,
    order: { type: 'array', minItems: 1, maxItems: 40, items: { type: 'integer', enum: [0, 1] } },
  },
} as const;

export const experimentBody = {
  type: 'object',
  additionalProperties: false,
  required: ['race'],
  properties: {
    race,
    times: { type: 'integer', minimum: 1, maximum: 200, default: 100 },
    delay: { type: 'integer', minimum: 0, maximum: 50, default: 0 },
  },
} as const;
