import { expect, type Page } from '@playwright/test';
import { gunzipSync } from 'node:zlib';
import { syllabusContentSchema, WEEK_COUNT } from '../shared/syllabus';
import type { EditorState, MeResponse, SyllabusDetail } from '../shared/api';
import type { GenerateResult, SyllabusForm } from '../syllabus/ai';

const documentId = '10000000-0000-4000-8000-000000000001';
const unit = '10000000-0000-4000-8000-000000000003';
const date = '2026-11-01T09:00:00.000Z';
const teacher = { fullName: 'Тестовый Преподаватель', position: 'Доцент', email: 'teacher@example.test' };
const me: MeResponse = {
  authMode: 'dev', approvalRoute: [],
  user: {
    ...teacher, id: '10000000-0000-4000-8000-000000000002', roles: ['teacher'],
    isActive: true, iinMasked: null, lastLoginAt: null, departmentId: unit, instituteId: unit,
  },
};

export const sourceUrl = 'https://repository.satbayev.university/uploads/3d6a7b991612e3f299ee7d25e.pdf';
export const readingUrl = `${sourceUrl}#page=76`;
export const missingWeeks = new Set([1, 5, 12]);
export const manualLecture = 'Тема преподавателя о методах анализа исторических источников';

export function generatedResult(bibliographyOnly: boolean): GenerateResult {
  return {
    content: {
      goal: 'Изучить методы исследования', objectives: 'Научиться анализировать источники',
      description: ['Курс включает работу с историческими источниками.'], prerequisites: [], postrequisites: [],
      outcomes: { know: [], able: [], skills: [] }, examType: 'Письменный экзамен',
      weeks: Array.from({ length: WEEK_COUNT }, (_, index) => {
        const week = index + 1;
        return {
          lecture: `Лекция ${week}. Критика и сопоставление исторических источников`,
          practice: `Практика ${week}. Сопоставление описаний одного события в разных изданиях`,
          lab: `Макет-${week}. Подготовить таблицу источников и обосновать оценку достоверности`,
          selfStudy: `СРО ${week}. Изучить термины и подготовить краткий конспект`,
          literature: bibliographyOnly && !missingWeeks.has(week) ? '[1] стр. 75' : '', deadline: String(week),
        };
      }),
      literature: { main: [], additional: bibliographyOnly ? ['1. Тұрсынова Г. Т. Жалпы қазақ тілі.'] : [] },
    },
    sources: bibliographyOnly ? [{ title: 'Жалпы қазақ тілі', url: sourceUrl, pdfPages: { 75: 76 } }] : [],
    warnings: [], searches: 0,
  };
}

export function deferred() {
  let resolve!: () => void;
  const done = new Promise<void>(finish => { resolve = finish; });
  return { done, resolve };
}

export async function openEditor(page: Page, {
  workload = '1/1/1/2',
  generate = async (form: SyllabusForm) => generatedResult(!!form.bibliographyOnly),
}: {
  workload?: string;
  generate?: (form: SyllabusForm) => Promise<GenerateResult>;
} = {}) {
  const content = syllabusContentSchema.parse({
    disciplineCode: 'HUM137', disciplineName: 'История Казахстана', programCode: '6B06301',
    programName: 'Информационная безопасность', credits: 5, course: 1, semester: 1, academicYearStart: 2026,
    creditsDistribution: workload, lecturers: [teacher],
  });
  const detail: SyllabusDetail = {
    id: documentId, format: 'editor', language: 'ru', status: 'draft', stage: null, owner: me.user,
    disciplineCode: content.disciplineCode, disciplineName: content.disciplineName, programCode: content.programCode,
    academicYearStart: content.academicYearStart, semester: content.semester, departmentId: unit, instituteId: unit,
    version: 1, parentId: null, createdAt: date, updatedAt: date, submittedAt: null, approvedAt: null,
    content, allowedActions: ['edit'], route: [], issues: [], hasApprovedDocument: false, hasReviewDocument: false,
  };
  let editor: { version: number; state: EditorState | null; hasBase: boolean } = { version: 1, state: null, hasBase: false };
  const requests: SyllabusForm[] = [];
  await page.addInitScript(() => sessionStorage.setItem('syllabus-demo-persona', 'teacher'));
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const document = `/api/syllabi/${documentId}`;
    if (path === '/api/health') return route.fulfill({ json: { database: true, authMode: 'dev', authenticated: true } });
    if (path === '/api/auth/me') return route.fulfill({ json: me });
    if (path === document) return route.fulfill({ json: detail });
    if (path === `${document}/editor`) {
      if (request.method() === 'PUT') {
        const body = request.postDataBuffer()!;
        const json = request.headers()['content-encoding'] === 'gzip' ? gunzipSync(body) : body;
        editor = { ...editor, state: JSON.parse(json.toString()).state, version: editor.version + 1 };
      }
      return route.fulfill({ json: editor });
    }
    if (path === '/api/syllabus' && request.method() === 'POST') {
      const form = request.postDataJSON() as SyllabusForm;
      requests.push(form);
      return route.fulfill({ json: await generate(form) });
    }
    throw new Error(`Неожиданный запрос в тесте: ${request.method()} ${path}`);
  });
  await page.goto(`/#syllabus/${documentId}`);
  await expect(page.locator('.floating-ai-toggle')).toBeVisible();
  return { requests, editor: () => editor };
}

export async function selectCalendarOnly(page: Page) {
  await page.getByRole('button', { name: 'ИИ генератор', exact: true }).click();
  for (const box of await page.locator('.floating-ai-options input').all()) {
    await box.setChecked(await box.getAttribute('value') === '6');
  }
}
