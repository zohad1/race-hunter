import type { Scenario } from './types.ts';

export const transfer: Scenario = {
  id: 'transfer',
  title: 'Money that vanishes',
  story: 'Zara sends 10 to Ali. At the same moment, Ali sends 10 to Zara.',
  rule: 'Together they always own 200',
  damage: 'Money appeared or disappeared',
  setup: `create table accounts (id int primary key, owner text, balance int)
insert into accounts values (1, 'Zara', 100), (2, 'Ali', 100)`,
  goal: 'sum(accounts.balance) = 200',
  names: ['Zara', 'Ali'],
  people: [
    { mine: 1, theirs: 2 },
    { mine: 2, theirs: 1 },
  ],
  attempts: [
    {
      id: 'first',
      name: 'As first written',
      program: `begin
select balance into :balance from accounts where id = :mine
stop 'Not enough money' if :balance < 10
update accounts set balance = :balance - 10 where id = :mine
update accounts set balance = balance + 10 where id = :theirs
commit`,
      why: 'The app writes back a balance that it read earlier, and erases whatever arrived in between.',
    },
    {
      id: 'relative',
      name: 'Change it in place',
      program: `begin
update accounts set balance = balance - 10 where id = :mine and balance >= 10
stop 'Not enough money' if :rows = 0
update accounts set balance = balance + 10 where id = :theirs
commit`,
      why: 'No money is lost. But each can hold one account and wait for the other, and then PostgreSQL has to refuse one of them.',
    },
    {
      id: 'ordered',
      name: 'Always lock in one order',
      program: `begin
select balance from accounts where id = 1 for update
update accounts set balance = balance - 10 where id = :mine and balance >= 10
stop 'Not enough money' if :rows = 0
update accounts set balance = balance + 10 where id = :theirs
commit`,
      why: 'Everybody takes the account with the lowest number first. One may wait, but they can never wait for each other.',
    },
  ],
  source: {
    text: 'In 2014, the Bitcoin service Flexcoin lost 896 coins to many transfers sent at once, and closed.',
    url: 'https://hackingdistributed.com/2014/04/06/another-one-bites-the-dust-flexcoin',
  },
};
