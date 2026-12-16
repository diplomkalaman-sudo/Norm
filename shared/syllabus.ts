/**
 * Модель содержимого силлабуса по форме Ф КазНИТУ 703-08.
 *
 * Файл общий для фронтенда и бэкенда: фронтенд строит по нему редактор и
 * подсказывает ошибки до отправки, бэкенд валидирует сохранение и проверяет
 * полноту перед отправкой на согласование.
 *
 * Правила:
 *  - черновик можно сохранять в любом состоянии (все поля имеют значения по умолчанию);
 *  - полнота проверяется только при отправке на согласование (validateForSubmission);
 *  - неизвестные поля молча отбрасываются, поэтому старые клиенты не ломают данные.
 */
import { z } from 'zod';

export const LANGUAGES = ['ru', 'kk', 'en'] as const;
export const languageSchema = z.enum(LANGUAGES);
export type Language = z.infer<typeof languageSchema>;

/** Количество учебных недель в календарно-тематическом плане и графике сдачи работ. */
export const WEEK_COUNT = 15;
/** Текущий контроль (строки 1–7 графика сдачи работ) в шаблоне зафиксирован как 60 баллов. */
export const CONTINUOUS_ASSESSMENT_MAX = 60;
/** Итоговый экзамен в шаблоне зафиксирован как 40 баллов. */
export const FINAL_EXAM_MAX = 40;

const text = (max: number) => z.string().max(max).default('');
const list = (maxItems: number, maxLength: number) => z.array(z.string().max(maxLength)).max(maxItems).default([]);
const isoDate = z
  .union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Дата в формате ГГГГ-ММ-ДД')])
  .default('');
const nullableInt = (min: number, max: number) => z.number().int().min(min).max(max).nullable().default(null);
const score = z.number().min(0).max(100).nullable().default(null);

/** Массив фиксированной длины: короткий дополняется пустыми элементами, длинный обрезается. */
function fixedArray<T extends z.ZodTypeAny>(item: T, length: number) {
  return z.preprocess((value) => {
    const items = Array.isArray(value) ? value.slice(0, length) : [];
    while (items.length < length) items.push(undefined);
    return items;
  }, z.array(item).length(length));
}

export const teacherSchema = z.object({
  fullName: text(200),
  position: text(200),
  /** Кабинет, корпус. */
  office: text(200),
  officeHours: text(200),
  email: text(200),
});
export type Teacher = z.infer<typeof teacherSchema>;

export const weekPlanSchema = z.object({
  lecture: text(1000),
  practice: text(1000),
  lab: text(1000),
  /** СРО / СРОП. */
  independentWork: text(1000),
  /** Ссылка на литературу, например «[1], [3]». */
  literature: text(300),
  /** Срок сдачи, например «3 неделя». */
  deadline: text(100),
});
export type WeekPlan = z.infer<typeof weekPlanSchema>;

/** Строки таблицы «График сдачи требуемых работ» в порядке шаблона. */
export const ASSESSMENT_ROWS = [
  'lectureActivity',
  'tsis',
  'sis',
  'practical',
  'lab',
  'midterm1',
  'midterm2',
  'finalExam',
] as const;
export type AssessmentRowKey = (typeof ASSESSMENT_ROWS)[number];

export const assessmentRowSchema = z.object({
  /** «Макс балл недели». */
  weeklyMax: score,
  /** Баллы по неделям 1–15. */
  weeks: fixedArray(score, WEEK_COUNT),
});
export type AssessmentRow = z.infer<typeof assessmentRowSchema>;

/** Строки «Рамки компетенций» (дескрипторы обучения). */
export const COMPETENCY_DESCRIPTORS = ['knowledge', 'application', 'judgement', 'communication', 'selfLearning'] as const;
/** Столбцы «Рамки компетенций». */
export const COMPETENCY_TYPES = [
  'naturalScience',
  'socialPersonal',
  'generalEngineering',
  'crossCultural',
  'specialProfessional',
] as const;

export const CRITERIA = ['accuracy', 'creativity', 'completeness', 'originality'] as const;
export const CRITERION_LEVELS = ['excellent', 'good', 'satisfactory', 'unsatisfactory'] as const;
export const criterionLevelsSchema = z.object({
  excellent: text(1000),
  good: text(1000),
  satisfactory: text(1000),
  unsatisfactory: text(1000),
});

export const syllabusContentSchema = z.object({
  schemaVersion: z.literal(1).default(1),

  // Титульный лист
  institute: text(300),
  department: text(300),
  disciplineCode: text(50),
  disciplineName: text(300),
  programCode: text(50),
  programName: text(300),
  /** Цикл и компонент дисциплины, например «БД, КВ». */
  cycle: text(50),
  credits: z.number().min(0).max(60).nullable().default(null),
  /** Распределение кредитов «(_/_/_/_)», например «1/1/1/2». */
  creditsDistribution: text(30),
  course: nullableInt(1, 7),
  semester: nullableInt(1, 14),
  /** Начало учебного года: 2026 → «2026–2027 учебный год», «Алматы 2026». */
  academicYearStart: nullableInt(2000, 2100),

  // 1. Информация о преподавателях
  lecturers: z.array(teacherSchema).max(10).default([{}]),
  /** Преподаватели практических/лабораторных занятий. */
  instructors: z.array(teacherSchema).max(10).default([{}]),

  // 2. Пререквизиты и постреквизиты
  prerequisites: text(2000),
  postrequisites: text(2000),

  // 3. Цель и задачи
  goal: text(5000),
  /** Задачи: каждая строка — отдельный абзац в документе. */
  objectives: text(5000),

  // 4. Описание курса (абзацы разделяются переводом строки)
  description: text(10000),
  sdgIds: z.array(z.number().int().min(1).max(17)).max(17).default([]),

  // 5. Результаты обучения
  outcomes: z
    .object({
      /** Знать. */
      knowledge: list(30, 1000),
      /** Уметь. */
      skills: list(30, 1000),
      /** Владеть навыками. */
      abilities: list(30, 1000),
    })
    .default({}),

  // 6. Календарно-тематический план
  schedule: z
    .object({
      /** Если в РУП нет практических занятий, столбец удаляется из документа. */
      hasPractice: z.boolean().default(true),
      /** Если в РУП нет лабораторных работ, столбец удаляется из документа. */
      hasLab: z.boolean().default(true),
      weeks: fixedArray(weekPlanSchema.default({}), WEEK_COUNT),
      /** Вид итогового экзамена: письменный, тестирование и т. п. */
      finalExamType: text(200),
    })
    .default({}),

  // 7. Литература
  literature: z
    .object({
      main: list(50, 1000),
      additional: list(50, 1000),
    })
    .default({}),

  // 8. Рамка компетенций: 5 дескрипторов × 5 видов компетенций
  competencies: fixedArray(fixedArray(text(500), COMPETENCY_TYPES.length), COMPETENCY_DESCRIPTORS.length),

  // 9. График сдачи требуемых работ
  assessment: z
    .object({
      lectureActivity: assessmentRowSchema.default({}),
      tsis: assessmentRowSchema.default({}),
      sis: assessmentRowSchema.default({}),
      practical: assessmentRowSchema.default({}),
      lab: assessmentRowSchema.default({}),
      midterm1: assessmentRowSchema.default({}),
      midterm2: assessmentRowSchema.default({}),
      finalExam: assessmentRowSchema.default({}),
    })
    .default({}),

  // 11. Критерии оценивания (описания уровней)
  criteria: z
    .object({
      accuracy: criterionLevelsSchema.default({}),
      creativity: criterionLevelsSchema.default({}),
      completeness: criterionLevelsSchema.default({}),
      originality: criterionLevelsSchema.default({}),
    })
    .default({}),

  // Подписи. Часть полей сервер заполняет сам при согласовании.
  approval: z
    .object({
      /** «УТВЕРЖДАЮ Директор института» — заполняется при утверждении директором. */
      directorName: text(200),
      approvalDate: isoDate,
      /** «Рассмотрено и одобрено на заседании кафедры, протокол № … от …». */
      meetingProtocolNumber: text(30),
      meetingDate: isoDate,
      headOfDepartmentName: text(200),
      /** «Составитель» — по умолчанию автор силлабуса. */
      compilerName: text(200),
      /** «Согласовано: ответственный сотрудник кафедры». */
      departmentCoordinatorName: text(200),
      /** «Согласовано: ответственный сотрудник ОУМР». */
      umrCoordinatorName: text(200),
    })
    .default({}),
});

export type SyllabusContent = z.infer<typeof syllabusContentSchema>;
export type SyllabusContentInput = z.input<typeof syllabusContentSchema>;

/** Пустой силлабус со всеми значениями по умолчанию. */
export function createEmptyContent(overrides: Partial<SyllabusContent> = {}): SyllabusContent {
  return syllabusContentSchema.parse({ ...overrides });
}

export interface AssessmentTotals {
  /** Сумма баллов по каждой строке. */
  rows: Record<AssessmentRowKey, number>;
  /** Сумма баллов по каждой неделе (строка «Итого»). */
  weeks: number[];
  /** Текущий контроль: все строки, кроме итогового экзамена. Должно быть 60. */
  continuous: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export function computeAssessmentTotals(assessment: SyllabusContent['assessment']): AssessmentTotals {
  const rows = {} as Record<AssessmentRowKey, number>;
  const weeks = Array.from({ length: WEEK_COUNT }, () => 0);
  let continuous = 0;
  for (const key of ASSESSMENT_ROWS) {
    const row = assessment[key];
    let total = 0;
    row.weeks.forEach((value, index) => {
      if (value == null) return;
      total += value;
      weeks[index] += value;
    });
    rows[key] = round2(total);
    if (key !== 'finalExam') continuous += total;
  }
  return { rows, weeks: weeks.map(round2), continuous: round2(continuous) };
}

export type SubmissionIssueCode =
  | 'required'
  | 'min_items'
  | 'invalid_email'
  | 'week_without_topic'
  | 'assessment_sum';

export interface SubmissionIssue {
  /** Путь к полю в содержимом, например «lecturers.0.fullName» или «schedule.weeks.4». */
  path: string;
  code: SubmissionIssueCode;
  message: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const blank = (value: string | null | undefined) => !value || !value.trim();

/**
 * Проверка полноты перед отправкой на согласование.
 * Возвращает пустой массив, если силлабус можно отправлять.
 */
export function validateForSubmission(content: SyllabusContent): SubmissionIssue[] {
  const issues: SubmissionIssue[] = [];
  const required = (path: string, value: string | number | null, label: string) => {
    if (value == null || (typeof value === 'string' && blank(value))) {
      issues.push({ path, code: 'required', message: `Заполните поле «${label}»` });
    }
  };

  required('institute', content.institute, 'Институт');
  required('department', content.department, 'Кафедра');
  required('disciplineCode', content.disciplineCode, 'Код дисциплины');
  required('disciplineName', content.disciplineName, 'Наименование дисциплины');
  required('programName', content.programName, 'Образовательная программа');
  required('cycle', content.cycle, 'Цикл дисциплины');
  required('credits', content.credits, 'Количество кредитов');
  required('course', content.course, 'Курс');
  required('semester', content.semester, 'Семестр');
  required('academicYearStart', content.academicYearStart, 'Учебный год');

  const lecturers = content.lecturers.filter((teacher) => !blank(teacher.fullName));
  if (!lecturers.length) {
    issues.push({ path: 'lecturers', code: 'min_items', message: 'Укажите хотя бы одного лектора' });
  }
  (['lecturers', 'instructors'] as const).forEach((group) => {
    content[group].forEach((teacher, index) => {
      if (blank(teacher.fullName)) return;
      if (blank(teacher.position)) {
        issues.push({ path: `${group}.${index}.position`, code: 'required', message: 'Укажите должность преподавателя' });
      }
      if (!blank(teacher.email) && !EMAIL.test(teacher.email.trim())) {
        issues.push({ path: `${group}.${index}.email`, code: 'invalid_email', message: 'Некорректный e-mail' });
      }
    });
  });

  required('goal', content.goal, 'Цель');
  required('objectives', content.objectives, 'Задачи');
  required('description', content.description, 'Описание курса');

  (
    [
      ['knowledge', 'Знать'],
      ['skills', 'Уметь'],
      ['abilities', 'Владеть навыками'],
    ] as const
  ).forEach(([key, label]) => {
    if (!content.outcomes[key].some((item) => !blank(item))) {
      issues.push({ path: `outcomes.${key}`, code: 'min_items', message: `Добавьте результаты обучения «${label}»` });
    }
  });

  content.schedule.weeks.forEach((week, index) => {
    const topics = [week.lecture, content.schedule.hasPractice ? week.practice : '', content.schedule.hasLab ? week.lab : ''];
    if (topics.every(blank)) {
      issues.push({
        path: `schedule.weeks.${index}`,
        code: 'week_without_topic',
        message: `Неделя ${index + 1}: укажите тему лекции, практического или лабораторного занятия`,
      });
    }
  });
  required('schedule.finalExamType', content.schedule.finalExamType, 'Вид итогового экзамена');

  if (!content.literature.main.some((item) => !blank(item))) {
    issues.push({ path: 'literature.main', code: 'min_items', message: 'Укажите основную литературу' });
  }

  const totals = computeAssessmentTotals(content.assessment);
  if (totals.continuous !== CONTINUOUS_ASSESSMENT_MAX) {
    issues.push({
      path: 'assessment',
      code: 'assessment_sum',
      message: `Сумма баллов текущего контроля должна быть ${CONTINUOUS_ASSESSMENT_MAX}, сейчас ${totals.continuous}`,
    });
  }

  return issues;
}
