/**
 * Генерирует образцы документов для ручной проверки шаблонов:
 *   <язык>-filled.docx  — полностью заполненный силлабус;
 *   <язык>-blank.docx   — пустой силлабус (должен выглядеть как исходный бланк);
 *   <язык>-no-lab.docx  — без лабораторных и практик (столбцы удалены).
 *
 * Запуск: npx tsx scripts/render-samples.ts <папка для результатов>
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEmptyContent, LANGUAGES } from '../../shared/syllabus';
import { demoContent } from '../src/cli/demo-content';
import { DocumentRenderer } from '../src/documents/render';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(process.argv[2] ?? path.join(here, '../samples'));
const renderer = new DocumentRenderer(path.resolve(here, '../templates'));
await mkdir(out, { recursive: true });

for (const language of LANGUAGES) {
  const filled = demoContent(language);
  filled.approval = {
    ...filled.approval,
    directorName: 'Сапаров Б. К.',
    approvalDate: '2026-08-28',
    meetingProtocolNumber: '1',
    meetingDate: '2026-08-25',
    headOfDepartmentName: 'Нурланова А. Б.',
    departmentCoordinatorName: 'Касымова Г. Т.',
    umrCoordinatorName: 'Ержанов М. С.',
  };
  filled.lecturers.push({ fullName: 'Second Lecturer', position: 'Lecturer', office: '101', officeHours: 'Fri 10:00', email: 'second@satbayev.university' });
  await writeFile(path.join(out, `${language}-filled.docx`), renderer.renderDocx(language, filled));
  await writeFile(path.join(out, `${language}-blank.docx`), renderer.renderDocx(language, createEmptyContent()));
  const noLab = demoContent(language);
  noLab.schedule.hasLab = false;
  noLab.schedule.hasPractice = false;
  await writeFile(path.join(out, `${language}-no-lab.docx`), renderer.renderDocx(language, noLab));
  console.log(`✓ ${language}`);
}
console.log(`Готово: ${out}`);
