import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const track = (page: Page) => page.getByRole('region', { name: 'Track' });
const verdict = (page: Page) => track(page).getByRole('status');
const steps = (page: Page) => track(page).getByRole('button', { name: /^(Ayesha|Bilal) / });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('opens with a seat that is sold twice', async ({ page }) => {
  await expect(verdict(page)).toHaveText('The same seat was sold twice');
  await expect(steps(page)).toHaveCount(6);
  await expect(page.getByRole('heading', { name: '12 of 16 possible orders' })).toBeVisible();
  await expect(track(page).getByText('writes stock 0 again')).toBeVisible();
});

test('is repaired by dragging a step', async ({ page }) => {
  // Ayesha finishes writing before Bilal looks.
  const late = track(page).getByRole('button', { name: 'Ayesha writes stock 0 again' });
  const early = steps(page).nth(1);
  await late.waitFor();
  // Letters of another width would move the steps while they are dragged.
  await page.evaluate(() => document.fonts.ready);
  const [from, to] = [await late.boundingBox(), await early.boundingBox()];
  if (!from || !to) throw new Error('no steps');
  const middle = (box: typeof from) => [box.x + box.width / 2, box.y + box.height / 2] as const;
  await page.mouse.move(...middle(from));
  await page.mouse.down();
  await page.mouse.move(...middle(to), { steps: 12 });
  await page.mouse.up();
  await expect(verdict(page)).toHaveText('The rule holds');
  await expect(track(page).getByText('“Sold out”')).toBeVisible();
});

test('is repaired with the keyboard, and the focus follows', async ({ page }) => {
  await steps(page).nth(4).focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
  await expect(verdict(page)).toHaveText('The rule holds');
  await expect(track(page).getByRole('button', { name: 'Ayesha stock 1 → 0' })).toBeFocused();
});

test('keeps the timing when the code changes', async ({ page }) => {
  await page.getByRole('button', { name: /Add a transaction/ }).click();
  await expect(verdict(page)).toHaveText('The same seat was sold twice');
  await page.getByRole('button', { name: /Lock the row/ }).click();
  await expect(verdict(page)).toHaveText('The rule holds');
  await expect(track(page).getByText('waits for Ayesha')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Safe in all 8 possible orders' })).toBeVisible();
});

test('opens an order from the list and from a link', async ({ page }) => {
  await page.getByRole('button', { name: 'Ayesha, Ayesha, Ayesha, Bilal: safe' }).click();
  await expect(verdict(page)).toHaveText('The rule holds');
  const address = page.url();
  expect(address).toContain('#ticket/first/0001');
  await page.getByRole('button', { name: 'Nobody on call' }).click();
  await expect(verdict(page)).toHaveText('No doctor is on call tonight');
  await page.goto('about:blank');
  await page.goto(address);
  await expect(verdict(page)).toHaveText('The rule holds');
});

test('plays slowly and shows who sees what', async ({ page }) => {
  await page.goto('about:blank');
  await page.goto('/#ticket/transaction/00001111');
  await steps(page).nth(1).click();
  await expect(page.getByText('Only Ayesha sees this change')).toBeVisible();
  await track(page).getByRole('button', { name: 'Play it slowly' }).click();
  await expect(track(page).getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(track(page).getByRole('button', { name: 'Play it slowly' })).toBeVisible({
    timeout: 9000,
  });
  await expect(page.getByRole('heading', { name: 'The tables at the end' })).toBeVisible();
});

test('runs code that a visitor wrote, and explains mistakes', async ({ page }) => {
  await page.getByRole('button', { name: 'Change it' }).click();
  const program = page.getByRole('textbox', { name: 'Program' });
  await program.fill('update tickets set stock = stock - 1 where id = 1 and stock > 0');
  await expect(verdict(page)).toHaveText('The rule holds');
  await program.fill('update tickets set price = 1');
  await expect(page.getByRole('alert')).toHaveText(/no column “price” in tickets \(line 1\)/);
  // The last good race stays.
  await expect(verdict(page)).toHaveText('The rule holds');
  await page.getByRole('button', { name: /As first written/ }).click();
  await page.getByRole('button', { name: /Your version/ }).click();
  await expect(program).toHaveValue('update tickets set price = 1');
});

test('asks a real PostgreSQL', async ({ page }) => {
  const answer = page.getByRole('region', { name: /real database/ }).getByRole('status');
  await page.getByRole('button', { name: /Play this order on PostgreSQL/ }).click();
  await expect(answer).toHaveText(/same answer in all 6 steps. The rule was broken there too/);
  await page.getByRole('button', { name: /race freely/ }).click();
  await expect(answer).toHaveText(/broken in \d+ of 100 races/, { timeout: 20_000 });
  await page.getByRole('button', { name: /Check and change at once/ }).click();
  await page.getByRole('button', { name: /race freely/ }).click();
  await expect(answer).toHaveText('The rule held in all 100 races.', { timeout: 20_000 });
});

test('works without a server', async ({ page }) => {
  await page.route('**/api/**', (route) => route.abort());
  await page.reload();
  await expect(verdict(page)).toHaveText('The same seat was sold twice');
  await expect(page.getByRole('button', { name: /PostgreSQL/ })).toHaveCount(0);
});

test('has no accessibility problems', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const check = async () => {
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  };
  await check();
  await page.getByRole('button', { name: 'Money that vanishes' }).click();
  await page.getByRole('button', { name: /Change it in place/ }).click();
  await page.waitForTimeout(100);
  await check();
  await page.getByRole('button', { name: 'Change it', exact: true }).click();
  await page.getByRole('textbox', { name: 'Program' }).fill('nonsense');
  await check();
  const width = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(width).toBeLessThanOrEqual(0);
});
