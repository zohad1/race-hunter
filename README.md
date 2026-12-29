# Race Hunter

**Sell the last ticket twice, then fix it.** Two people press Buy at the same time. Drag their steps through time until the shop breaks, and find the code that holds in every possible order.

**[Open race-hunter.vercel.app](https://race-hunter.vercel.app)**

[![CI](https://github.com/zohad1/race-hunter/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/zohad1/race-hunter/actions/workflows/ci.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-1c62b8)](LICENSE)

![Dragging a step until the seat is no longer sold twice, then trying two fixes with the same timing](docs/images/demo.webp)

In 2017, researchers tested 12 web shop systems and found [22 weaknesses of this kind](http://www.bailis.org/papers/acidrain-sigmod2017.pdf). They let people overspend vouchers or buy more than there was in stock.

## What you can do

- **Break four stories:** the last ticket, a coupon for one use, two doctors on call, and a bank transfer.
- **Try the fixes.** Some popular ones do not work. A transaction alone still sells the seat twice in 22 of 24 orders.
- **See every order at once** and click one to watch it.
- **Look into the database** at any moment: who sees what, and who holds a lock.
- **Write your own** tables, program and rule.
- **Ask a real PostgreSQL** to play the same order, or to let both run freely 100 times.

| On a computer | On a phone |
| --- | --- |
| ![Two doctors on call, where one of them is refused](docs/images/doctors.webp) | <img src="docs/images/phone.webp" alt="Time runs down the screen" width="260"> |

## Is it what a real database does?

The site runs its own small transaction engine, because no database lets a visitor choose the order of events in a browser. The tests compare it with PostgreSQL 18, step by step:

- all **228 orders** of the four stories
- **1,000 random programs** in every CI run

Every answer, wait, refusal and final table has to be equal. [The comparison of approaches](docs/adr/0001-own-engine-checked-by-postgresql.md) says why, and what it found.

## How it works

- [Step by step, with the reasons](docs/how-it-works.md)
- [Architecture, folder rules and API](docs/architecture.md)
- [Four ways to show a race, compared](docs/adr/0001-own-engine-checked-by-postgresql.md)
- [Design notes and references](docs/design.md)

Built with TypeScript, React, Vite, Fastify and PostgreSQL.

## Limits

- Two people, up to 12 lines, 4 tables and 12 rows
- A small part of SQL, with numbers and text only
- It follows PostgreSQL. MySQL behaves differently in several of these cases

## Run it

You need Node 22.18 or newer. There are no accounts or keys.

```bash
git clone https://github.com/zohad1/race-hunter.git
cd race-hunter
npm install
npm run dev        # http://localhost:5173
npm run api        # optional, in a second terminal: starts a private PostgreSQL
```

| Command | What it does |
| --- | --- |
| `npm test` | Tests the engine, and compares it with a real PostgreSQL |
| `npm run build && npm run test:e2e` | Drives the site and the API on desktop and phone sizes. Needs Chrome |

## Licence

[MIT](LICENSE)
