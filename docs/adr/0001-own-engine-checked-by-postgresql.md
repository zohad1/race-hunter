# 1. An own engine in the browser, checked by a real PostgreSQL

**Status:** accepted, December 2026

## The question

A visitor should drag one step and see at once what the database does. The answer has to be true, and it has to be free to host.

## What was compared

| | Scripted animation | PGlite (PostgreSQL in the browser) | Real PostgreSQL on a server | Own engine, checked by PostgreSQL |
| --- | --- | --- | --- | --- |
| Shows any order | Only prepared ones | No, one connection only | Yes | Yes |
| Visitors can write code | No | Yes | Yes | Yes, a small part of SQL |
| Tries all orders at once | No | No | Slowly | In milliseconds |
| Works without a server | Yes | Yes | No | Yes |
| Can be wrong | Yes, and nobody notices | No | No | Yes, but the tests notice |

## What was measured

- **PGlite cannot show a race.** It has one connection and ran two transactions one after the other.
- **The race is real.** The first version of the shop, raced 200 times on PostgreSQL 18.7, sold the seat twice 199 times. With the second buyer up to about 20 ms later, it still did 149 times. The clock on the test computer was coarse, so take the second number as rough.

## Decision

A small engine in TypeScript follows PostgreSQL's rules for snapshots, row locks, unique columns, deadlocks and serializable transactions. An optional API plays the same order on a real PostgreSQL.

The engine is only trusted because of the tests. They play every order of every story, and random programs in random orders, on both. Each step must have the same answer.

## What the comparison found

The first version of the engine was wrong in ways that reading the manual had not shown:

- `on conflict do nothing` looks for a duplicate before it writes, not after.
- When two rules refuse the same change, PostgreSQL reports the failed order before the duplicate.
- A row that was added and removed again by an open transaction still makes others wait.

After the corrections, 2,485 new random programs gave no difference.

## Consequences

- The site is free to host and answers instantly.
- PostgreSQL makes some choices that depend on size, such as locking a whole page of rows. The engine follows small tables with an index on the key. Larger ones may refuse more often.
- Every new SQL feature needs to be added to the random programs too.
