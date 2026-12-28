import type { Scenario } from './types.ts';

export const doctors: Scenario = {
  id: 'doctors',
  title: 'Nobody on call',
  story: 'Two doctors are on call tonight. Both feel ill and sign off at the same time.',
  rule: 'At least one doctor stays on call',
  damage: 'No doctor is on call tonight',
  setup: `create table doctors (name text primary key, on_call int)
insert into doctors values ('Hina', 1), ('Omar', 1)`,
  goal: 'sum(doctors.on_call) >= 1',
  names: ['Hina', 'Omar'],
  people: [{ me: 'Hina' }, { me: 'Omar' }],
  attempts: [
    {
      id: 'first',
      name: 'As first written',
      program: `begin
select sum(on_call) into :others from doctors where name <> :me
stop 'You are the last one' if :others < 1
update doctors set on_call = 0 where name = :me
commit`,
      why: 'Each sees that the other one is still there. They change different rows, so nothing clashes.',
    },
    {
      id: 'repeatable',
      name: 'Repeatable read',
      program: `begin isolation level repeatable read
select sum(on_call) into :others from doctors where name <> :me
stop 'You are the last one' if :others < 1
update doctors set on_call = 0 where name = :me
commit`,
      why: 'It refuses two changes to the same row. These are two different rows, so both pass. This is called write skew.',
    },
    {
      id: 'lock',
      name: 'Lock the other row',
      program: `begin
select on_call into :other from doctors where name <> :me for update
stop 'You are the last one' if :other < 1
update doctors set on_call = 0 where name = :me
commit`,
      why: 'Each locks what the decision depends on. If both do so at once, each waits for the other, and PostgreSQL ends it by refusing one.',
    },
    {
      id: 'serializable',
      name: 'Serializable',
      program: `begin isolation level serializable
select sum(on_call) into :others from doctors where name <> :me
stop 'You are the last one' if :others < 1
update doctors set on_call = 0 where name = :me
commit`,
      why: 'PostgreSQL remembers what each transaction read, notices that no order explains the result, and refuses the second one.',
    },
  ],
  source: {
    text: 'The paper about how PostgreSQL learned to prevent this explains the problem with two doctors on call.',
    url: 'https://arxiv.org/abs/1208.4179',
  },
};
