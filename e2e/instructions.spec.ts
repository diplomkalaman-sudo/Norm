import { expect, test, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const firstUser = '10000000-0000-4000-8000-000000000002';
const secondUser = '10000000-0000-4000-8000-000000000003';
const storageKey = (user: string) => `syllabus-instruction:2026-12-03:${user}`;

async function setup(page: Page) {
  let userId = firstUser;
  await page.addInitScript(() => sessionStorage.setItem('syllabus-demo-persona', 'teacher'));
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/health') return route.fulfill({ json: { database: true, authMode: 'dev', authenticated: true } });
    if (path === '/api/auth/me') return route.fulfill({ json: {
      authMode: 'dev', approvalRoute: [], user: {
        id: userId, fullName: 'Преподаватель', position: 'Доцент', email: 'teacher@example.test',
        roles: ['teacher'], isActive: true, iinMasked: null, lastLoginAt: null, departmentId: null, instituteId: null,
      },
    } });
    if (path === '/api/syllabi' || path === '/api/departments') return route.fulfill({ json: { items: [], total: 0 } });
    throw new Error(`Unexpected request ${path}`);
  });
  await page.goto('/#syllabus');
  await workspace(page);
  await expect(page.getByRole('button', { name: 'Инструкция', exact: true })).toBeVisible();
  return { changeUser: (id: string) => { userId = id; } };
}

async function workspace(page: Page) {
  if (await page.getByRole('button', { name: 'Инструкция', exact: true }).isVisible()) return;
  await page.locator('.portal-teacher-tile').click();
  await page.getByRole('button', { name: 'Силлабус', exact: true }).click();
}

async function open(page: Page) {
  await workspace(page);
  await page.getByRole('button', { name: 'Инструкция', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Инструкция', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('figure')).toHaveCount(8);
  return dialog;
}

test('инструкция восстанавливает страницу и место чтения после закрытия, перезагрузки и изменения ширины', async ({ page }) => {
  await setup(page);
  const dialog = await open(page);
  const viewport = dialog.getByRole('region', { name: 'Инструкция' });
  await expect(dialog.locator('img').first()).toHaveJSProperty('naturalWidth', 1273);
  await viewport.evaluate(element => {
    const target = element.querySelectorAll('figure')[3];
    element.scrollTop += target.getBoundingClientRect().top - element.getBoundingClientRect().top + target.getBoundingClientRect().height * 0.35;
  });
  await dialog.getByRole('button', { name: 'Закрыть', exact: true }).click();
  const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), storageKey(firstUser));
  expect(saved.page).toBe(3);
  expect(saved.fraction).toBeCloseTo(0.35, 2);
  await open(page);
  const offset = () => viewport.evaluate(element => {
    const target = element.querySelectorAll('figure')[3].getBoundingClientRect();
    return (element.getBoundingClientRect().top - target.top) / target.height;
  });
  await expect.poll(offset).toBeCloseTo(saved.fraction, 2);
  await page.keyboard.press('Escape');
  await page.reload();
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await expect.poll(offset).toBeCloseTo(saved.fraction, 2);
  const bounds = await dialog.boundingBox();
  expect(bounds!.width).toBeLessThanOrEqual(390);
  await expect(dialog.getByRole('link', { name: 'Скачать PDF' })).toBeInViewport();
  await page.screenshot({ path: 'test-results/instruction-mobile.png' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: 'test-results/instruction-desktop.png' });
});

test('скачивается исходный PDF, позиции разных аккаунтов независимы', async ({ page }) => {
  const users = await setup(page);
  await page.evaluate(key => localStorage.setItem(key, JSON.stringify({ page: 4, fraction: 0.5 })), storageKey(firstUser));
  users.changeUser(secondUser);
  await page.reload();
  const dialog = await open(page);
  await expect(dialog.getByRole('region')).toHaveJSProperty('scrollTop', 0);
  const [download] = await Promise.all([
    page.waitForEvent('download'), dialog.getByRole('link', { name: 'Скачать PDF' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('Инструкция Syllabus.pdf');
  const hash = (data: Buffer) => createHash('sha256').update(data).digest('hex');
  expect(hash(await readFile((await download.path())!))).toBe(hash(await readFile('workflow/instructions/instruction.pdf')));
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Инструкция', exact: true })).toBeFocused();
});

test('повреждённая позиция и недоступная картинка не мешают скачиванию', async ({ page }) => {
  await setup(page);
  await page.evaluate(key => localStorage.setItem(key, '{broken'), storageKey(firstUser));
  await page.route('**/page-1-*.webp', route => route.abort());
  const dialog = await open(page);
  await expect(dialog.getByRole('region')).toHaveJSProperty('scrollTop', 0);
  await expect(dialog.getByRole('alert')).toContainText('Не удалось загрузить страницу');
  await expect(dialog.getByRole('link', { name: 'Скачать PDF' })).toBeVisible();
});
