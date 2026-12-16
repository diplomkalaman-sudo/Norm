import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DOMParser } from '@xmldom/xmldom';
import JSZip from 'jszip';
import { deferred, generatedResult, manualLecture, missingWeeks, openEditor, readingUrl, selectCalendarOnly, sourceUrl } from './syllabus-fixture';

const generate = (page: Page) => page.getByRole('button', { name: 'Сгенерировать', exact: true });
const feedback = (page: Page) => page.locator('.floating-ai-feedback');
const weeks = (page: Page) => page.locator('.document-pages tr[data-week-row]');
const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

async function openScoreMenu(page: Page, row: number, week: number) {
  const score = page.locator(`.syl-field[data-field="score"][data-row="${row}"][data-col="${week}"]`);
  await score.evaluate(field => {
    field.scrollIntoView({ block: 'center', behavior: 'instant' });
    field.focus({ preventScroll: true });
    return new Promise<void>(ready => requestAnimationFrame(() => requestAnimationFrame(() => ready())));
  });
  await score.press('Enter');
  const menu = page.locator('.syl-menu[role="listbox"]');
  await expect(menu).toBeVisible();
  return { score, menu };
}

async function tableColumn(page: Page, title: RegExp) {
  const captions = await page.locator('table[data-omit-schedule-columns] tr:has([data-week-label])').first()
    .locator('td,th').allTextContents();
  const index = captions.findIndex(label => title.test(label));
  expect(index).toBeGreaterThan(0);
  return index;
}

test('календарь дополняется, сохраняется и экспортируется со ссылками', async ({ page }, info) => {
  const catalogueStarted = deferred();
  const releaseCatalogue = deferred();
  const fixture = await openEditor(page, {
    async generate(form) {
      if (form.bibliographyOnly) {
        catalogueStarted.resolve();
        await releaseCatalogue.done;
      }
      return generatedResult(!!form.bibliographyOnly);
    },
  });
  await page.evaluate(() => {
    let calls = 0;
    window.print = () => { document.documentElement.dataset.printCalls = String(++calls); };
  });
  const lecture = await tableColumn(page, /лекц/i);
  const lab = await tableColumn(page, /лаборатор/i);
  const lectureCell = weeks(page).first().locator('td').nth(lecture);
  await lectureCell.fill(manualLecture);
  await selectCalendarOnly(page);
  await generate(page).click();
  try {
    await catalogueStarted.done;
    // Change viewport and run print layout while verified readings are pending.
    await page.setViewportSize({ width: 1120, height: 760 });
    await page.evaluate(() => dispatchEvent(new Event('beforeprint')));
  } finally { releaseCatalogue.resolve(); }
  await expect(feedback(page)).toContainText('1, 5, 12');
  await expect(lectureCell).toHaveText(manualLecture);
  expect(fixture.requests.map(form => form.bibliographyOnly)).toEqual([false, true]);
  expect(fixture.requests[0].hasLab).toBe(true);
  expect(fixture.requests[1].notes).toContain(manualLecture);
  await expect(weeks(page)).toHaveCount(15);
  for (const [index, row] of (await weeks(page).all()).entries()) {
    const week = index + 1;
    await expect(row.locator('td').nth(lab)).toContainText(`Макет-${week}.`);
    await expect(row.locator(`a[href="${readingUrl}"]`)).toHaveCount(missingWeeks.has(week) ? 0 : 1);
  }
  await expect(page.locator(`.document-pages a[href="${sourceUrl}"]`)).toBeVisible();
  await expect.poll(() => fixture.editor().state?.pages?.some(page => page.includes(readingUrl))).toBe(true);

  await page.locator('.floating-ai-close').click();
  const { score, menu } = await openScoreMenu(page, 3, 8);
  await menu.getByRole('option', { name: '53', exact: true }).click();
  await expect(score).toHaveText('53');
  const downloadMenu = page.locator('.download-menu > button');
  await downloadMenu.click();
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('menuitem', { name: /Word/i }).click(),
  ]);
  const wordPath = info.outputPath('syllabus.docx');
  await download.saveAs(wordPath);
  const word = await JSZip.loadAsync(await readFile(wordPath));
  const properties = await word.file('docProps/core.xml')!.async('string');
  expect(properties.toLocaleLowerCase()).toContain('история казахстана');
  const xml = await word.file('word/document.xml')!.async('string');
  const relationships = await word.file('word/_rels/document.xml.rels')!.async('string');
  const parsed = new DOMParser().parseFromString(xml, 'application/xml');
  expect(relationships).toContain(readingUrl);
  expect(parsed.getElementsByTagNameNS(WORD, 'tblHeader').length).toBeGreaterThan(1);
  const docxText = Array.from(parsed.getElementsByTagNameNS(WORD, 't'), node => node.textContent).join('');
  for (let i = 1; i <= 15; i++) expect(docxText).toContain(`Макет-${i}.`);
  const narrowScore = Array.from(parsed.getElementsByTagNameNS(WORD, 'tc')).find(cell =>
    cell.textContent?.trim() === '53' && cell.getElementsByTagNameNS(WORD, 'left')[0]?.getAttributeNS(WORD, 'w') === '8',
  );
  expect(narrowScore).toBeDefined();

  await downloadMenu.click();
  await page.getByRole('menuitem', { name: /PDF/i }).click();
  await expect(page.locator('html')).toHaveAttribute('data-print-calls', '1');
  const pdfPath = info.outputPath('syllabus.pdf');
  await page.pdf({ path: pdfPath, preferCSSPageSize: true });
  await page.getByRole('button', { name: 'Печать', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-print-calls', '2');
  const printPath = info.outputPath('syllabus-print.pdf');
  await page.pdf({ path: printPath, preferCSSPageSize: true });
  for (const file of [pdfPath, printPath]) {
    const pdfInfo = process.env.SYLLABUS_PDFINFO ?? 'pdfinfo';
    expect(execFileSync(pdfInfo, [file], { encoding: 'utf8' })).toMatch(/^Pages:\s+(?:[2-9]|[1-9]\d+)\s*$/m);
    expect(execFileSync(pdfInfo, ['-url', file], { encoding: 'utf8' })).toContain(readingUrl);
  }
  await page.emulateMedia({ media: 'print' });
  const labWidths = await page.locator('table[data-omit-schedule-columns]').evaluateAll((tables, index: number) =>
    tables.map(table => {
      const cell = (table as HTMLTableElement).rows[0]?.cells[index];
      return cell ? cell.getBoundingClientRect().width / table.getBoundingClientRect().width : 0;
    }), lab);
  expect(labWidths.length).toBeGreaterThan(1);
  expect(Math.min(...labWidths)).toBeGreaterThan(0.13);
  expect(Math.max(...labWidths) - Math.min(...labWidths)).toBeLessThan(0.01);
  await page.emulateMedia({ media: null });
  await page.reload();
  await expect(lectureCell).toHaveText(manualLecture);
  await expect(weeks(page).last().locator('td').nth(lab)).toContainText('Макет-15.');
});

test('график сдачи работ зелёный только при 60 баллах по неделям', async ({ page }) => {
  await openEditor(page);
  const status = page.getByRole('button', { name: '9. График сдачи работ', exact: true });
  const progress = page.locator('[data-grid-work-progress]');
  await expect(status).toHaveClass(/\bis-idle\b/);
  await expect(progress).toHaveAttribute('data-grid-work-progress', '0/60');

  const first = await openScoreMenu(page, 2, 6);
  await first.menu.getByRole('option', { name: '30', exact: true }).click();
  const second = await openScoreMenu(page, 2, 12);
  await second.menu.getByRole('option', { name: '29', exact: true }).click();
  // A saved editor field outside the assessment grid must not count as a weekly score.
  await page.locator('.document-pages article').first().evaluate(article => {
    const field = document.createElement('span');
    field.className = 'syl-field';
    field.dataset.field = 'score';
    field.dataset.row = '2';
    field.textContent = '1';
    article.append(field);
  });
  await expect(progress).toHaveAttribute('data-grid-work-progress', '59/60');
  await expect(status).toHaveClass(/\bis-manual\b/);

  const limit = await openScoreMenu(page, 2, 12);
  await expect(limit.menu.getByRole('option', { name: '31', exact: true })).toHaveAttribute('aria-disabled', 'true');
  await limit.menu.getByRole('option', { name: '30', exact: true }).click();
  await expect(status).toHaveClass(/\bis-ok\b/);
  await expect(progress).toHaveCount(0);

  // Open a draft with an out-of-range value as it could arrive from an older editor.
  await second.score.evaluate(field => { field.textContent = '31'; });
  await expect(progress).toHaveAttribute('data-grid-work-progress', '61/60');
  await expect(status).toHaveClass(/\bis-manual\b/);
  await expect(page.locator('.document-warning')).toContainText('61');
  const restore = await openScoreMenu(page, 2, 12);
  await restore.menu.getByRole('option', { name: '29', exact: true }).click();
  await expect(progress).toHaveAttribute('data-grid-work-progress', '59/60');
  await expect(status).toHaveClass(/\bis-manual\b/);
});

test('литература занимает отдельные ячейки, с общим лимитом в шесть книг', async ({ page }, info) => {
  const existing = ['https://repository.satbayev.university/uploads/bookoldone.pdf', sourceUrl];
  const added = Array.from({ length: 7 }, (_, i) => `https://repository.satbayev.university/uploads/booknew${i}.pdf`);
  const accepted = [...existing, ...added.slice(0, 4)];
  const fixture = await openEditor(page, {
    async generate(form) {
      const result = generatedResult(!!form.bibliographyOnly);
      result.sources = [sourceUrl, ...added].map(url => ({ title: 'Тестовое издание', url, pdfPages: { 75: 76 } }));
      result.content.literature = {
        main: ['1. Существующая книга', '2. Новая основная книга', '3. Ещё одна основная книга'],
        additional: added.slice(2).map((_, i) => `${i+4}. Новая дополнительная книга ${i+1}`),
      };
      result.content.weeks[0].literature = '[1] стр. 75; [8] стр. 75';
      return result;
    },
  });
  const table = page.locator('.document-pages table').filter({ hasText: 'Дополнительная литература' });
  await expect(table).toHaveCount(1);
  const firstBookCell = table.locator('tr').nth(1).locator('td').nth(1);
  await firstBookCell.evaluate((cell, urls) => {
    const paragraph = cell.querySelector('p')!;
    paragraph.replaceChildren();
    urls.forEach((url, index) => {
      if (index) paragraph.append(document.createElement('br'), document.createElement('br'));
      const link = document.createElement('a');
      link.href = url;
      link.dataset.libraryLink = '1';
      link.dataset.libraryNumber = String(index + 1);
      link.textContent = 'Издание в репозитории';
      paragraph.append(`${index+1}. Уже сохранённая книга ${index+1}. `, link);
    });
  }, existing);
  await expect.poll(() => fixture.editor().state?.pages.join('').includes(existing[0])).toBe(true);
  await page.reload();
  await expect(page.locator('.floating-ai-toggle')).toBeVisible();
  const bookCells = table.locator('tr:not(:first-child) td').filter({ has: page.locator('a[data-library-link]') });
  await expect(bookCells).toHaveCount(2);

  const lecture = await tableColumn(page, /лекц/i);
  await weeks(page).first().locator('td').nth(lecture).fill(manualLecture);
  await page.getByRole('button', { name: 'ИИ генератор', exact: true }).click();
  for (const box of await page.locator('.floating-ai-options input').all()) {
    await box.setChecked(await box.getAttribute('value') === '7');
  }
  await generate(page).click();
  await expect(feedback(page)).toContainText('/15');
  await expect(bookCells).toHaveCount(6);
  for (const cell of await bookCells.all()) await expect(cell.locator('a[data-library-link]')).toHaveCount(1);
  await expect(table.locator(`a[data-library-number="2"][href="${sourceUrl}"]`)).toHaveCount(1);
  await expect(weeks(page).first().locator(`a[href="${readingUrl}"]`)).toHaveText('[2] стр. 75');
  await expect(weeks(page).first().locator(`a[href="${added.at(-1)}#page=76"]`)).toHaveCount(0);
  const mainUrls = await table.locator('tr td:first-child a[data-library-link]').evaluateAll(links => links.map(link => (link as HTMLAnchorElement).href));
  expect(mainUrls).toEqual(added.slice(0, 2));
  for (const url of accepted) await expect(table.locator(`a[href="${url}"]`)).toHaveCount(1);

  await page.locator('.floating-ai-close').click();
  await page.locator('.download-menu > button').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: /Word/i }).click()]);
  const wordPath = info.outputPath('syllabus-books.docx');
  await download.saveAs(wordPath);
  const word = await JSZip.loadAsync(await readFile(wordPath));
  const xml = await word.file('word/document.xml')!.async('string');
  const rels = await word.file('word/_rels/document.xml.rels')!.async('string');
  const parsed = new DOMParser().parseFromString(xml, 'application/xml');
  const books = Array.from(parsed.getElementsByTagNameNS(WORD, 'tbl')).find(table =>
    Array.from(table.getElementsByTagNameNS(WORD, 'tr'))[0]?.textContent?.includes('Дополнительная литература'),
  );
  expect(books).toBeDefined();
  const cells = Array.from(books!.getElementsByTagNameNS(WORD, 'tc')).filter(cell => cell.getElementsByTagNameNS(WORD, 'hyperlink').length);
  expect(cells).toHaveLength(6);
  for (const cell of cells) expect(cell.getElementsByTagNameNS(WORD, 'hyperlink').length).toBe(1);
  for (const url of accepted) expect(rels).toContain(`Target="${url}"`);
  await page.evaluate(() => { window.print = () => { document.documentElement.dataset.printCalls = '1'; }; });
  await page.locator('.download-menu > button').click();
  await page.getByRole('menuitem', { name: /PDF/i }).click();
  await expect(page.locator('html')).toHaveAttribute('data-print-calls', '1');
  const pdfPath = info.outputPath('syllabus-books.pdf');
  await page.pdf({ path: pdfPath, preferCSSPageSize: true });
  const pdfs = [pdfPath];
  if (process.env.SYLLABUS_SOFFICE) {
    // The mail service converts the exported Word file with LibreOffice.
    const outDir = info.outputPath('mail');
    const profile = pathToFileURL(info.outputPath('lo-profile')).href;
    execFileSync(process.env.SYLLABUS_SOFFICE, ['--headless', `-env:UserInstallation=${profile}`, '--convert-to', 'pdf', '--outdir', outDir, wordPath]);
    pdfs.push(join(outDir, 'syllabus-books.pdf'));
  }
  for (const file of pdfs) {
    const annotations = execFileSync(process.env.SYLLABUS_PDFINFO ?? 'pdfinfo', ['-url', file], { encoding: 'utf8' });
    const targets = new Set(annotations.split(/\r?\n/).map(line => line.trim().split(/\s+/).at(-1)));
    for (const url of [...accepted, readingUrl]) expect(targets.has(url)).toBe(true);
    for (const url of added.slice(4)) expect(targets.has(url)).toBe(false);
  }
});

test('повторный поиск литературы после сбоя каталога получает свежие данные', async ({ page }) => {
  let attempts = 0;
  await openEditor(page, {
    async generate() {
      if (++attempts === 1) return { ...generatedResult(false), sources: [], warnings: ['libraryUnavailable'] };
      return generatedResult(true);
    },
  });
  const lecture = await tableColumn(page, /лекц/i);
  await weeks(page).nth(1).locator('td').nth(lecture).fill(manualLecture);
  await page.locator('.floating-ai-toggle').click();
  for (const box of await page.locator('.floating-ai-options input').all()) {
    await box.setChecked(await box.getAttribute('value') === '7');
  }
  await generate(page).click();
  await expect(feedback(page)).toContainText('недоступен');
  await generate(page).click();
  await expect(feedback(page)).toContainText('1/15');
  await expect(page.locator('.document-pages a[data-library-number]')).toHaveCount(1);
  await generate(page).click();
  await expect.poll(() => attempts).toBe(3);
  await expect(generate(page)).toBeEnabled();
  await expect(page.locator('.document-pages a[data-library-number]')).toHaveCount(1);
});

test('отмена отправки сохраняет один редактор, подтверждение отправки показывает успешный статус', async ({ page }) => {
  await openEditor(page);
  let deliveries = 0;
  await page.route('**/api/mail/status', route => route.fulfill({ json: { enabled: true, sender: 'qa@example.test', recipients: [] } }));
  await page.route('**/api/syllabi/*/email', route => {
    const req = route.request();
    const raw = req.postDataBuffer()!;
    const body = JSON.parse((req.headers()['content-encoding'] === 'gzip' ? gunzipSync(raw) : raw).toString());
    expect(body.confirmed).toBe(true);
    expect(Buffer.from(body.docx, 'base64').subarray(0, 2).toString()).toBe('PK');
    deliveries++;
    return route.fulfill({ json: { ok: true } });
  });
  const send = page.getByRole('button', { name: 'Отправить', exact: true });
  const dialog = page.getByRole('dialog');
  await send.click();
  await dialog.getByRole('button', { name: 'Нет', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.document-pages')).toHaveCount(1);
  expect(deliveries).toBe(0);
  await send.click();
  await dialog.getByRole('button', { name: 'Да', exact: true }).click();
  await expect(page.locator('.wf-banner.is-ok[role=status]')).toContainText('отправлен');
  expect(deliveries).toBe(1);
});

test('ручная правка во время генерации сохраняется', async ({ page }) => {
  const requested = deferred();
  const release = deferred();
  const fixture = await openEditor(page, {
    async generate(form) {
      requested.resolve();
      await release.done;
      return generatedResult(!!form.bibliographyOnly);
    },
  });
  const lecture = await tableColumn(page, /лекц/i);
  const cell = weeks(page).first().locator('td').nth(lecture);
  await selectCalendarOnly(page);
  await generate(page).click();
  try {
    await requested.done;
    await cell.fill(manualLecture);
  } finally { release.resolve(); }
  // Interacting outside the popover closes it. Reopen it to read the result.
  await expect(page.locator('.floating-ai-toggle')).not.toHaveClass(/is-busy/);
  if (!(await feedback(page).isVisible())) await page.locator('.floating-ai-toggle').click();
  await expect(feedback(page)).toContainText('изменились');
  await expect(cell).toHaveText(manualLecture);
  expect(fixture.requests).toHaveLength(1);
});

test('нулевые лабораторные кредиты скрывают колонку, отмена сохраняет документ', async ({ page }) => {
  const requested = deferred();
  const release = deferred();
  const fixture = await openEditor(page, {
    workload: '1/0/1/2',
    async generate(form) {
      requested.resolve();
      await release.done;
      return generatedResult(!!form.bibliographyOnly);
    },
  });
  const lecture = await tableColumn(page, /лекц/i);
  const cell = weeks(page).first().locator('td').nth(lecture);
  await cell.fill(manualLecture);
  await expect(page.locator('table[data-omit-schedule-columns] tr:has([data-week-label]) td:not([data-schedule-omit])')
    .filter({ hasText: /лаборатор/i })).toHaveCount(0);
  await selectCalendarOnly(page);
  await generate(page).click();
  try {
    await requested.done;
    await page.getByRole('button', { name: 'Отмена', exact: true }).filter({ visible: true }).last().click();
  } finally { release.resolve(); }
  await expect(feedback(page)).toContainText('отменена');
  await expect(cell).toHaveText(manualLecture);
  expect(fixture.requests).toHaveLength(1);
  expect(fixture.requests[0].hasLab).toBe(false);
});
