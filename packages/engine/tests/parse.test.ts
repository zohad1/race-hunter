import { describe, expect, it } from 'vitest';
import { parseGoal, parseProgram, parseSetup, setupToSql, toSql } from '../src/index.ts';

const setup = parseSetup(`-- a shop
create table items (id int primary key, name text, stock int)
insert into items values (1, 'it''s -- fine', -2)`);
const program = (text: string) => parseProgram(text, setup, ['me']);
const sql = (text: string) => {
  const statement = program(text).at(-1)?.statement;
  if (!statement || statement.kind === 'stop') throw new Error('no query');
  return toSql(statement, { me: "o'neil", rows: 0 });
};

describe('parser', () => {
  it('reads tables and rows', () => {
    expect(setup.tables[0]?.unique).toEqual([['id']]);
    expect(setup.rows[0]?.values).toEqual({ id: 1, name: "it's -- fine", stock: -2 });
    expect(setupToSql(setup)[1]).toContain("'it''s -- fine'::text");
  });

  it('follows the usual order of operations', () => {
    expect(
      sql('update items set stock = stock - 1 - 2 * 3 where not id = 1 or id > 2 and id < 9'),
    ).toBe(
      'update "items" set "stock" = (("stock" - (1)) - ((2) * (3))) where ((not ("id" = (1))) or (("id" > (2)) and ("id" < (9))))',
    );
  });

  it('escapes texts and quotes names', () => {
    expect(sql('delete from items where name = :me')).toBe(
      `delete from "items" where ("name" = 'o''neil'::text)`,
    );
  });

  it.each([
    ['select price from items', 'no column “price”'],
    ['select stock from shop', 'no table “shop”'],
    ['select stock into :a, :b from items', '1 values cannot go into 2'],
    ["stop 'x' if :stock > 1\ncommit", ':stock has no value yet'],
    ['commit', 'no “begin”'],
    ['begin\nselect stock from items', 'never ends'],
    ['select count(*) from items for update', 'does not allow'],
    ['insert into items (id) values (1)', 'every column'],
    ['update items set stock = stock > 1', 'Expected a value'],
    ['drop table items', 'Start with'],
    ['select stock from items; delete from items', 'Did not expect'],
    ['update items set stock = 99999999999', 'too large'],
  ])('explains what is wrong with %s', (text, message) => {
    expect(() => program(text)).toThrow(message);
  });

  it('accepts only goals about whole tables', () => {
    expect(() => parseGoal('count(items) <= 1 and min(items.stock) >= 0', setup)).not.toThrow();
    expect(() => parseGoal('stock > 1', setup)).toThrow('Write a total');
    expect(() => parseGoal('sum(items.name) > 1', setup)).toThrow('int column');
    expect(() => parseGoal('count(items)', setup)).toThrow('compare');
  });
});
