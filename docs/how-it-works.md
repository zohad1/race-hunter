# How it works

## 1. Why the seat is sold twice

The shop reads the stock, checks it, then writes the new value. Between the read and the write, somebody else can read the same old value. Both think that they got the last seat. No line of the code is wrong, only the order.

It passes every test with one buyer, so it is usually found by customers.

## 2. From text to steps

`parse.ts` turns the program into statements. It accepts a small part of SQL, and explains mistakes with a line number. `stop 'Sold out' if :stock < 1` is not SQL. It stands for the check in the application's code.

## 3. A database that remembers versions

PostgreSQL does not overwrite a row. It keeps the old version and adds a new one. `database.ts` does the same:

- Each transaction sees the versions that were finished when its snapshot was taken. In *read committed*, that is before every statement. In *repeatable read*, once.
- A change locks the row. Whoever wants the same row waits.
- After waiting, *read committed* looks at the row again. *Repeatable read* refuses.
- If two wait for each other, one of them is refused. That is a deadlock.
- *Serializable* also notes what was read. If the reads and writes cannot be put into any order, one is refused.

## 4. Trying every order

`explore.ts` starts with nobody having moved. At each point it asks who can act, and follows each choice to the end. Somebody who waits cannot act, which is why a good lock leaves fewer orders: 8 instead of 24.

For two people with 3 steps each there are 20 orders, with 6 steps each 924. That is why programs are limited to 12 lines and the search to 5,000 orders.

## 5. Why some fixes fail

| Story | Fix | Orders that break the rule |
| --- | --- | --- |
| Last ticket | a transaction | 22 of 24 |
| Last ticket | lock the row while reading | 0 of 8 |
| Last ticket | check and change in one statement | 0 of 6 |
| Last ticket | serializable | 0 of 24, but 22 need a retry |
| Doctors | repeatable read | 18 of 20 |

A transaction makes sure that all of your changes happen or none. It does not promise that what you read is still true.

Two doctors on call are a harder case. Each changes only their own row, so there is no conflict to notice. This is called write skew.

## 6. Proof on a real database

`replay.ts` opens two connections and sends the statements one by one in the chosen order. A statement that does not return might be slow or might be waiting for a lock. Instead of guessing from the time, it asks PostgreSQL with `pg_blocking_pids`.

Then every step is compared with the engine.

## Questions you might be asked

**Why not always use serializable?**
Somebody is refused in 22 of 24 orders here, and the program must be ready to try again. One statement that checks and changes has no such cost.

**How do you know that the engine is right?**
It is compared with PostgreSQL in all 228 orders of the stories and in random programs. That shows no difference in these cases. It is not a proof for all of SQL.

**Is it safe to run code from visitors?**
Their text is never run. The parser accepts a few statements, and the server writes its own SQL from them, with quoted names and escaped values.
