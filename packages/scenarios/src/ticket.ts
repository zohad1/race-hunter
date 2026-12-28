import type { Scenario } from './types.ts';

export const ticket: Scenario = {
  id: 'ticket',
  title: 'The last ticket',
  story: 'One seat is left. Ayesha and Bilal press Buy at the same time.',
  rule: 'One seat, so at most one order',
  damage: 'The same seat was sold twice',
  setup: `create table tickets (id int primary key, stock int)
create table orders (buyer text)
insert into tickets values (1, 1)`,
  goal: 'count(orders) <= 1 and min(tickets.stock) >= 0',
  names: ['Ayesha', 'Bilal'],
  people: [{ me: 'Ayesha' }, { me: 'Bilal' }],
  attempts: [
    {
      id: 'first',
      name: 'As first written',
      program: `select stock into :stock from tickets where id = 1
stop 'Sold out' if :stock < 1
update tickets set stock = :stock - 1 where id = 1
insert into orders (buyer) values (:me)`,
      why: 'Both can read “1 left” before either of them writes “0 left”. It works in every test with one buyer.',
    },
    {
      id: 'transaction',
      name: 'Add a transaction',
      program: `begin
select stock into :stock from tickets where id = 1
stop 'Sold out' if :stock < 1
update tickets set stock = :stock - 1 where id = 1
insert into orders (buyer) values (:me)
commit`,
      why: 'The usual first idea, and it does not help. A transaction makes the changes appear together. It does not stop somebody else from reading the old number meanwhile.',
    },
    {
      id: 'lock',
      name: 'Lock the row',
      program: `begin
select stock into :stock from tickets where id = 1 for update
stop 'Sold out' if :stock < 1
update tickets set stock = :stock - 1 where id = 1
insert into orders (buyer) values (:me)
commit`,
      why: '“for update” makes the second buyer wait until the first is finished, and then read the new number.',
    },
    {
      id: 'single',
      name: 'Check and change at once',
      program: `begin
update tickets set stock = stock - 1 where id = 1 and stock > 0
stop 'Sold out' if :rows = 0
insert into orders (buyer) values (:me)
commit`,
      why: 'The database checks and changes in one step, so there is no gap to slip into. The shortest fix.',
    },
    {
      id: 'serializable',
      name: 'Serializable',
      program: `begin isolation level serializable
select stock into :stock from tickets where id = 1
stop 'Sold out' if :stock < 1
update tickets set stock = :stock - 1 where id = 1
insert into orders (buyer) values (:me)
commit`,
      why: 'PostgreSQL promises a result as if one buyer came after the other. When it cannot, it refuses one of them, and the app has to try again.',
    },
  ],
  source: {
    text: 'In 2017, researchers found 22 weaknesses of this kind in 12 popular web shop systems.',
    url: 'https://blog.acolyer.org/2017/08/07/acidrain-concurrency-related-attacks-on-database-backed-web-applications/',
  },
};
