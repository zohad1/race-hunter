# Architecture

```
apps/
  web/                the site (React, Vite)
    src/features/     track, attempts, database, orders, real, and the store
    src/lib/          wording, moving steps, calls to the API
    tests/e2e/        a browser drives the site with the real API
  api/                the optional server (Fastify, PostgreSQL)
    src/              arena, person, replay, experiment, queue
    tests/            the engine against PostgreSQL
packages/
  engine/             reads the SQL, plays an order, tries all orders
  scenarios/          the four stories and their fixes, as data
docs/
```

## Rules

- `engine` depends on nothing. It knows no story, browser or server.
- `scenarios` is only data. A new story needs no new code.
- The site works without the API. It asks `/api/health` once and hides the buttons if nobody answers.
- Text from a visitor never reaches PostgreSQL. It is parsed first, and the API writes new SQL from the result.

## The API

| Request | Body | Answer |
| --- | --- | --- |
| `GET /api/health` | | the version of PostgreSQL |
| `POST /api/replays` | `race`, `order` | each step, the final tables, and whether the engine agrees |
| `POST /api/experiments` | `race`, `times` (up to 200), `delay` in ms (up to 50) | how often the rule broke |

`race` holds the texts `setup`, `program` and `goal`, and the variables of both `people`. `order` is a list such as `[0, 1, 1, 0]`: whose turn it is.

Mistakes in a race answer 422 with the message, the line and the part. A busy server answers 503.

## How the server protects itself

- Every race gets its own schema, which is removed afterwards.
- Statements have a time limit, and only a few races run at the same time.
- Each address can send 60 requests a minute.
- Without `DATABASE_URL`, it starts a private PostgreSQL in `.data/`.
