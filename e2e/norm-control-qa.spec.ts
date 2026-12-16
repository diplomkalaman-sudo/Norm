import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';

async function openControl(page: Page) {
  await page.addInitScript(() => sessionStorage.setItem('syllabus-demo-persona', 'student'));
  await page.route('**/api/**', route => route.fulfill({status:503,body:'{}'}));
  await page.goto('/#control');
  await page.getByRole('button', {name:'Нормоконтроль',exact:true}).click();
}

async function fixture() {
  const zip = await JSZip.loadAsync(await readFile('syllabus/templates/syllabus-ru.docx'));
  zip.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Введение</w:t></w:r></w:p><w:p><w:r><w:t>Контрольный текст работы. Проверка сохранности текста при оформлении и печати.</w:t></w:r></w:p><w:sectPr/></w:body></w:document>');
  return {name:'qa.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:await zip.generateAsync({type:'nodebuffer'})};
}

for (const lang of ['Рус','Қаз','Eng']) {
  test('all document types render and export in ' + lang, async ({page}, info) => {
    test.setTimeout(180000);
    await openControl(page);
    await page.getByRole('button',{name:lang,exact:true}).click();
    const options = page.locator('#document_type option');
    const ids = await options.evaluateAll(items => items.map(item => (item as HTMLOptionElement).value));
    const names = await options.allTextContents();
    expect(ids).toHaveLength(12);
    expect(new Set(names).size).toBe(names.length);
    if (lang === 'Рус') expect(names.join(' ')).not.toMatch(/[a-zәғқңөұүһі]/i);
    if (lang === 'Қаз') expect(names.join(' ')).not.toMatch(/[a-z]/i);
    if (lang === 'Eng') expect(names.join(' ')).not.toMatch(/[а-яәғқңөұүһі]/i);
    await page.locator('#file-input').setInputFiles(await fixture());
    await page.locator('#no-title-btn').waitFor();
    await page.locator('#title_author').fill('Тестов Алексей');
    await page.locator('#title_topic').fill('Исследование информационных систем');
    await page.locator('#title_teacher').fill('Иванов Иван Иванович');
    await page.locator('#no-title-btn').click();
    await page.locator('#report-close').click();
    for (const id of ids) {
      await page.locator('#document_type').selectOption(id);
      await expect(page.locator('#download-word-btn')).toBeEnabled({timeout:15000});
      await expect(page.locator('#error-message')).toBeHidden();
      await expect(page.locator('section.control-docx').last()).toContainText('Контрольный текст работы.');
      const downloadEvent = page.waitForEvent('download');
      await page.locator('#download-word-btn').click();
      const download = await downloadEvent;
      await download.saveAs(info.outputPath(id + '.docx'));
      const zip = await JSZip.loadAsync(await readFile((await download.path())!));
      const xml = await zip.file('word/document.xml')!.async('string');
      expect(xml).toContain('Контрольный текст работы.');
      expect(xml).toContain('Исследование информационных систем');
      if (['diploma','course','zerth'].includes(id)) {
        await page.pdf({path:info.outputPath(id + '.pdf'),preferCSSPageSize:true});
      }
    }
  });
}

test('invalid files and clearing during import recover without stale results', async ({page}) => {
  await openControl(page);
  for (const [name,buffer] of [['empty.docx',Buffer.alloc(0)],['broken.docx',Buffer.from('broken')],['wrong.txt',Buffer.from('text')]] as const) {
    await page.locator('#file-input').setInputFiles({name,mimeType:'application/octet-stream',buffer});
    await expect(page.locator('#error-message')).toBeVisible();
    await expect(page.locator('#download-word-btn')).toBeDisabled();
    await expect(page.locator('#download-pdf-btn')).toBeDisabled();
    await page.locator('#clear-btn').click();
    await expect(page.locator('#error-message')).toBeHidden();
  }
  await page.locator('#file-input').setInputFiles(await fixture());
  await page.locator('#clear-btn').click();
  await expect(page.locator('#upload-label')).toBeEmpty();
  await expect(page.locator('#docx-preview-box')).toHaveText('DOCX');
  await page.locator('#file-input').setInputFiles(await fixture());
  await page.locator('#no-title-btn').click();
  await page.locator('#report-close').click();
  await expect(page.locator('#download-word-btn')).toBeEnabled();
});

test('long diploma fields stay within pages and clearing cancels pending edits', async ({page}, info) => {
  await openControl(page);
  await page.locator('#file-input').setInputFiles(await fixture());
  await page.locator('#no-title-btn').waitFor();
  await page.locator('#title_topic').fill('Исследование методов обеспечения информационной безопасности распределённых систем и разработка рекомендаций для защиты персональных данных в университетской инфраструктуре');
  await page.locator('#title_author').fill('Александрова Екатерина Константиновна');
  await page.locator('#title_teacher').fill('Константинопольский Александр Александрович');
  await page.locator('#no-title-btn').click();
  await page.locator('#report-close').click();
  const pages = page.locator('section.control-docx');
  await expect(pages).toHaveCount(5);
  const overflows = await pages.evaluateAll(items => items.flatMap((page, index) => {
    const article = page.querySelector('article')!;
    const style = getComputedStyle(page);
    const available = parseFloat(style.minHeight) - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    return article.scrollHeight > available + 2 ? [index + 1] : [];
  }));
  expect(overflows).toEqual([]);
  await page.pdf({path:info.outputPath('long-diploma.pdf'),preferCSSPageSize:true});
  const downloadEvent = page.waitForEvent('download');
  await page.locator('#download-word-btn').click();
  await (await downloadEvent).saveAs(info.outputPath('long-diploma.docx'));
  await page.locator('#title_topic').fill('Новая тема');
  await page.locator('#clear-btn').click();
  await expect(page.locator('#docx-preview-box')).toHaveText('DOCX');
  await expect(page.locator('#download-word-btn')).toBeDisabled();
  await page.setViewportSize({width:390,height:844});
  await expect(page.locator('#clear-btn')).toBeVisible();
  await expect(page.locator('#upload-action')).toBeVisible();
});

test('reimport preserves diploma fields and changing the work type replaces the full title block', async ({page}) => {
  await openControl(page);
  await page.locator('#file-input').setInputFiles(await fixture());
  await page.locator('#no-title-btn').waitFor();
  await page.locator('#title_author').fill('Тестов Алексей');
  await page.locator('#title_topic').fill('Проверка сохранения реквизитов');
  await page.locator('#title_teacher').fill('Иванов Иван Иванович');
  await page.locator('#title_code').fill('6B06301 — Информационная безопасность');
  await page.locator('#no-title-btn').click();
  await page.locator('#report-close').click();
  const downloaded = page.waitForEvent('download');
  await page.locator('#download-word-btn').click();
  const download = await downloaded;
  const buffer = await readFile((await download.path())!);
  await page.locator('#clear-btn').click();
  await page.locator('#file-input').setInputFiles({name:'again.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer});
  await page.locator('#report-close').click();
  await expect(page.locator('#title_author')).toHaveValue('Тестов Алексей');
  await expect(page.locator('#title_topic')).toHaveValue('Проверка сохранения реквизитов');
  await expect(page.locator('#title_teacher')).toHaveValue('Иванов Иван Иванович');
  await expect(page.locator('#title_code')).toHaveValue('6B06301 — Информационная безопасность');
  await page.locator('#document_type').selectOption('course');
  await page.locator('#title_number').fill('abc');
  await expect(page.locator('#error-message')).toBeVisible();
  await expect(page.locator('#download-word-btn')).toBeDisabled();
  await page.locator('#title_number').fill('12');
  await expect(page.locator('#download-word-btn')).toBeEnabled();
  await expect(page.locator('section.control-docx')).toHaveCount(2);
  await expect(page.locator('section.control-docx').first()).toContainText('№12');
  await expect(page.locator('section.control-docx').last()).toContainText('Контрольный текст работы.');
});
