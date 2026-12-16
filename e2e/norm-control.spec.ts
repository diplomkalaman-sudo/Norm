import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';

test('student formats a DOCX with the default settings and clears the form', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('syllabus-demo-persona', 'student'));
  await page.route('**/api/**', route => route.fulfill({ status: 503, body: '{}' }));
  await page.goto('/#control');
  await page.getByRole('button', { name: 'Нормоконтроль', exact: true }).click();
  const panel = page.locator('.control-module');
  await expect(panel.getByText('Загрузить', { exact: true })).toBeVisible();
  await expect(panel.locator('.settings-body select').first()).toHaveId('title_institute');
  await expect(panel.locator('.settings-body select').nth(1)).toHaveId('title_department');
  await expect(panel.locator('.zoom-tools, details')).toHaveCount(0);
  await page.getByRole('button', { name: 'Eng', exact: true }).click();
  await expect(panel.getByLabel('Specialty', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Қаз', exact: true }).click();
  await expect(panel.getByLabel('Мамандық', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Рус', exact: true }).click();
  await panel.locator('#document_type').selectOption('course');

  const fixture = await JSZip.loadAsync(await readFile('syllabus/templates/syllabus-ru.docx'));
  fixture.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Текст для проверки оформления документа.</w:t></w:r></w:p><w:sectPr/></w:body></w:document>');
  await panel.getByLabel('Загрузить DOCX').setInputFiles({
    name: 'sample.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: await fixture.generateAsync({ type: 'nodebuffer' }),
  });
  await expect(panel.locator('#upload-label')).toContainText('sample.docx');
  await panel.getByLabel('Институт', { exact: true }).selectOption({ index: 1 });
  await panel.getByLabel('Кафедра', { exact: true }).selectOption({ index: 1 });
  await panel.getByLabel('Специальность', { exact: true }).fill('Информатика');
  await panel.locator('#no-title-btn').click();
  await expect(panel.locator('#download-word-btn')).toBeEnabled();
  await panel.locator('#report-close').click();
  await panel.getByRole('button', { name: 'Применить оформление' }).click();
  await panel.locator('#report-close').click();
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Скачать', exact: true }).click();
  const file = await (await download).path();
  const result = await JSZip.loadAsync(await readFile(file!));
  const xml = await result.file('word/document.xml')!.async('string');
  const formatting = await page.evaluate(text => {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    const ns = doc.documentElement.namespaceURI!;
    const paragraph = [...doc.getElementsByTagNameNS(ns, 'p')].find(p => p.textContent?.includes('Текст для проверки'))!;
    const attr = (root: Document | Element, tag: string, name: string) => root.getElementsByTagNameNS(ns, tag)[0]?.getAttributeNS(ns, name);
    return {
      font: attr(paragraph, 'rFonts', 'ascii'), size: attr(paragraph, 'sz', 'val'),
      spacing: [attr(paragraph, 'spacing', 'lineRule'), attr(paragraph, 'spacing', 'line')],
      indent: attr(paragraph, 'ind', 'firstLine'),
      margins: ['left', 'right', 'top', 'bottom'].map(side => attr(doc, 'pgMar', side)),
    };
  }, xml);
  expect(formatting).toEqual({ font: 'Times New Roman', size: '28', spacing: ['exact', '420'], indent: '709', margins: ['1701', '1134', '1134', '1134'] });
  await panel.getByRole('button', { name: 'Очистить', exact: true }).click();
  await expect(panel.locator('#upload-label')).toBeEmpty();
  await expect(panel.getByLabel('Специальность', { exact: true })).toHaveValue('');
  await expect(panel.locator('#download-word-btn')).toBeDisabled();
});

test('diploma contains four editable front pages before the uploaded text', async ({ page }, testInfo) => {
  await page.addInitScript(() => sessionStorage.setItem('syllabus-demo-persona', 'student'));
  await page.route('**/api/**', route => route.fulfill({ status: 503, body: '{}' }));
  await page.goto('/#control');
  await page.getByRole('button', { name: 'Нормоконтроль', exact: true }).click();
  const panel = page.locator('.control-module');
  await panel.locator('#document_type').selectOption('diploma');
  await expect(panel.locator('#title_number')).toBeHidden();
  await expect(panel.locator('#document_type option[value="lab"]')).toHaveCount(0);
  const fixture = await JSZip.loadAsync(await readFile('syllabus/templates/syllabus-ru.docx'));
  fixture.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Введение</w:t></w:r></w:p><w:p><w:r><w:t>Основной текст дипломной работы.</w:t></w:r></w:p><w:sectPr/></w:body></w:document>');
  await panel.locator('#file-input').setInputFiles({
    name: 'diploma.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: await fixture.generateAsync({ type: 'nodebuffer' }),
  });
  await panel.locator('#no-title-btn').waitFor();
  await panel.locator('#title_institute').selectOption({index:1});
  await panel.locator('#title_department').selectOption({index:1});
  await panel.locator('#title_topic').fill('Защита данных в информационных системах');
  await panel.locator('#title_author').fill('Алиева Алия');
  await panel.locator('#title_teacher').fill('Иванов Иван Иванович');
  await panel.locator('#title_code').fill('6B06301 — Информационная безопасность');
  await panel.locator('#no-title-btn').click();
  await expect(panel.locator('#download-word-btn')).toBeEnabled();
  await panel.locator('#report-close').click();
  const pages = panel.locator('section.control-docx');
  await expect(pages).toHaveCount(5);
  await expect(pages.nth(0)).toContainText('ДИПЛОМНАЯ РАБОТА');
  await expect(pages.nth(1)).toContainText('ДОПУЩЕН К ЗАЩИТЕ');
  await expect(pages.nth(2)).toContainText('ЗАДАНИЕ');
  await expect(pages.nth(3)).toContainText('ГРАФИК');
  await expect(pages.nth(3)).toContainText('Нормоконтролер');
  await expect(pages.nth(4)).toContainText('Основной текст дипломной работы.');
  for (let index = 0; index < 4; index++) {
    await pages.nth(index).screenshot({path:testInfo.outputPath('page-' + (index+1) + '.png')});
  }
  const downloaded = page.waitForEvent('download');
  await panel.locator('#download-word-btn').click();
  const download = await downloaded;
  await download.saveAs(testInfo.outputPath('diploma.docx'));
  await page.pdf({path:testInfo.outputPath('diploma.pdf'), preferCSSPageSize:true});
  const zip = await JSZip.loadAsync(await readFile((await download.path())!));
  const xml = await zip.file('word/document.xml')!.async('string');
  expect(xml).toContain('Иванов Иван Иванович');
  expect(xml).toContain('Сроки представления научному руководителю');
  // Reapplying must replace the entire four-page block.
  await panel.locator('#process-btn').click();
  await panel.locator('#report-close').click();
  await expect(pages).toHaveCount(5);
});
