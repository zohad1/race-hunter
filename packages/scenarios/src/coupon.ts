import type { Scenario } from './types.ts';

const setup = `create table coupons (code text primary key, value int)
create table uses (code text, customer text)
insert into coupons values ('WELCOME', 20)`;

export const coupon: Scenario = {
  id: 'coupon',
  title: 'One coupon each',
  story: 'A coupon works once for each customer. Sana sends it from her phone and her laptop.',
  rule: 'One customer, so at most one use',
  damage: 'The same coupon was used twice',
  setup,
  goal: 'count(uses) <= 1',
  names: ['Phone', 'Laptop'],
  people: [{ customer: 'Sana' }, { customer: 'Sana' }],
  attempts: [
    {
      id: 'first',
      name: 'As first written',
      program: `select count(*) into :used from uses where customer = :customer
stop 'Already used' if :used > 0
insert into uses (code, customer) values ('WELCOME', :customer)`,
      why: 'Both devices count zero uses, and both add one.',
    },
    {
      id: 'repeatable',
      name: 'Repeatable read',
      program: `begin isolation level repeatable read
select count(*) into :used from uses where customer = :customer
stop 'Already used' if :used > 0
insert into uses (code, customer) values ('WELCOME', :customer)
commit`,
      why: 'Stronger than the default, but it only protects rows that exist. Two new rows do not touch each other.',
    },
    {
      id: 'lock',
      name: 'Lock the coupon',
      program: `begin
select value into :value from coupons where code = 'WELCOME' for update
select count(*) into :used from uses where customer = :customer
stop 'Already used' if :used > 0
insert into uses (code, customer) values ('WELCOME', :customer)
commit`,
      why: 'There is no use to lock yet, so lock something that both need. It works, but every customer now queues for this coupon.',
    },
    {
      id: 'unique',
      name: 'Unique rule',
      setup: setup.replace('customer text)', 'customer text, unique (code, customer))'),
      program: `insert into uses (code, customer) values ('WELCOME', :customer) on conflict do nothing
stop 'Already used' if :rows = 0`,
      why: 'The table itself refuses a second row. No code can forget the rule, and other customers never wait.',
    },
  ],
  source: {
    text: 'Of 22 weaknesses that researchers found in web shops in 2017, 8 let people overuse vouchers.',
    url: 'https://blog.acolyer.org/2017/08/07/acidrain-concurrency-related-attacks-on-database-backed-web-applications/',
  },
};
