/**
 * Контракт HTTP API: схемы запросов и ответов.
 * Сервер использует их для валидации и документации (OpenAPI),
 * фронтенд — для типов через z.infer.
 */
import { z } from 'zod';
import { ROLES, STAGES, SYLLABUS_ACTIONS, SYLLABUS_STATUSES } from './domain';
import { languageSchema, syllabusContentSchema } from './syllabus';

const uuid = z.string().uuid();
const timestamp = z.string().describe('ISO 8601');

export const errorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;

// ---------- Пользователи ----------

export const roleSchema = z.enum(ROLES);
export const stageSchema = z.enum(STAGES);
export const statusSchema = z.enum(SYLLABUS_STATUSES);
export const actionSchema = z.enum(SYLLABUS_ACTIONS);

export const userSchema = z.object({
  id: uuid,
  fullName: z.string(),
  loginName: z.string().nullable().optional(),
  email: z.string().nullable(),
  position: z.string().nullable(),
  roles: z.array(roleSchema),
  departmentId: uuid.nullable(),
  instituteId: uuid.nullable(),
  /** ИИН показывается только частично: ••••••••1234. */
  iinMasked: z.string().nullable(),
  isActive: z.boolean(),
  lastLoginAt: timestamp.nullable(),
});
export type User = z.infer<typeof userSchema>;

export const userRefSchema = z.object({ id: uuid, fullName: z.string() });

export const meResponseSchema = z.object({
  user: userSchema,
  authMode: z.enum(['oidc', 'dev']),
  approvalRoute: z.array(stageSchema),
});
export type MeResponse = z.infer<typeof meResponseSchema>;

export const teacherProfileSchema = z.object({
  fullName: z.string().trim().min(1).max(200),
  position: z.string().trim().max(200),
  email: z.union([z.string().trim().email().max(200), z.literal('')]),
}).strict();

export const updateUserSchema = z.object({
  roles: z.array(roleSchema).min(1).optional(),
  departmentId: uuid.nullable().optional(),
  instituteId: uuid.nullable().optional(),
  isActive: z.boolean().optional(),
});

/**
 * Заранее завести пользователя (например, назначить роль до первого входа).
 * При первом входе через SSO запись найдётся по ИИН.
 */
export const createUserSchema = z.object({
  iin: z.string().regex(/^\d{12}$/, 'ИИН — 12 цифр'),
  fullName: z.string().trim().min(1).max(200),
  email: z.string().trim().email().max(200).nullable().default(null),
  position: z.string().trim().max(200).nullable().default(null),
  roles: z.array(roleSchema).min(1).default(['teacher']),
  departmentId: uuid.nullable().default(null),
  instituteId: uuid.nullable().default(null),
});

export const userListSchema = z.object({ items: z.array(userSchema), total: z.number(), limit: z.number(), offset: z.number() });

export const auditEntrySchema = z.object({
  id: z.number(),
  action: z.string(),
  entity: z.string(),
  entityId: z.string().nullable(),
  data: z.unknown(),
  actor: userRefSchema.nullable(),
  createdAt: timestamp,
});

export const userListQuerySchema = z.object({
  q: z.string().max(200).optional(),
  role: roleSchema.optional(),
  departmentId: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

// ---------- Справочники ----------

const names = {
  nameRu: z.string().min(1).max(300),
  nameKk: z.string().max(300).default(''),
  nameEn: z.string().max(300).default(''),
};
const code = z.string().min(1).max(50);

export const instituteSchema = z.object({ id: uuid, code: z.string(), nameRu: z.string(), nameKk: z.string(), nameEn: z.string(), isActive: z.boolean() });
export const departmentSchema = instituteSchema.extend({ instituteId: uuid });
export const programSchema = instituteSchema.extend({ departmentId: uuid.nullable(), level: z.string().nullable() });
export const disciplineSchema = instituteSchema.extend({ departmentId: uuid.nullable(), credits: z.number().nullable() });
export type Institute = z.infer<typeof instituteSchema>;
export type Department = z.infer<typeof departmentSchema>;
export type Program = z.infer<typeof programSchema>;
export type Discipline = z.infer<typeof disciplineSchema>;

export const instituteInputSchema = z.object({ code, ...names, isActive: z.boolean().default(true) });
export const departmentInputSchema = instituteInputSchema.extend({ instituteId: uuid });
export const programInputSchema = instituteInputSchema.extend({ departmentId: uuid.nullable().default(null), level: z.string().max(50).nullable().default(null) });
export const disciplineInputSchema = instituteInputSchema.extend({ departmentId: uuid.nullable().default(null), credits: z.number().min(0).max(60).nullable().default(null) });

/**
 * Массовая загрузка справочников (например, выгрузка из университетской платформы).
 * Записи сопоставляются по коду: существующие обновляются, новые добавляются.
 * Связи указываются кодами: departmentCode → instituteCode.
 */
export const importSchema = z.object({
  institutes: z.array(z.object({ code, ...names })).max(500).default([]),
  departments: z.array(z.object({ code, instituteCode: code, ...names })).max(2000).default([]),
  programs: z.array(z.object({ code, departmentCode: code.nullable().default(null), level: z.string().max(50).nullable().default(null), ...names })).max(5000).default([]),
  disciplines: z.array(z.object({ code, departmentCode: code.nullable().default(null), credits: z.number().min(0).max(60).nullable().default(null), ...names })).max(20000).default([]),
});
export type ImportPayload = z.input<typeof importSchema>;

export const importResultSchema = z.object({
  institutes: z.number(),
  departments: z.number(),
  programs: z.number(),
  disciplines: z.number(),
});

export const referenceQuerySchema = z.object({
  q: z.string().max(200).optional(),
  departmentId: uuid.optional(),
  instituteId: uuid.optional(),
  includeInactive: z.preprocess((value) => value === true || value === 'true' || value === '1', z.boolean()),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

// ---------- Силлабусы ----------

/** form — силлабус из полей (Word собирает сервер); editor — документ из редактора (Word выгружает браузер). */
export const syllabusFormatSchema = z.enum(['form', 'editor']);
export type SyllabusFormat = z.infer<typeof syllabusFormatSchema>;

export const syllabusSummarySchema = z.object({
  id: uuid,
  format: syllabusFormatSchema,
  language: languageSchema,
  status: statusSchema,
  /** Текущий этап, если силлабус на согласовании. */
  stage: stageSchema.nullable(),
  disciplineCode: z.string(),
  disciplineName: z.string(),
  academicYearStart: z.number().nullable(),
  semester: z.number().nullable(),
  programCode: z.string(),
  owner: userRefSchema,
  departmentId: uuid,
  instituteId: uuid,
  /** Номер версии для защиты от одновременной правки (передавать в PUT). */
  version: z.number(),
  parentId: uuid.nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
  submittedAt: timestamp.nullable(),
  approvedAt: timestamp.nullable(),
});
export type SyllabusSummary = z.infer<typeof syllabusSummarySchema>;

export const routeStepSchema = z.object({
  stage: stageSchema,
  state: z.enum(['done', 'current', 'pending']),
  approvedBy: userRefSchema.nullable(),
  approvedAt: timestamp.nullable(),
});

export const submissionIssueSchema = z.object({ path: z.string(), code: z.string(), message: z.string() });

export const syllabusDetailSchema = syllabusSummarySchema.extend({
  content: syllabusContentSchema,
  /** Что текущий пользователь может сделать с силлабусом. */
  allowedActions: z.array(actionSchema),
  route: z.array(routeStepSchema),
  /** Чего не хватает для отправки на согласование (пусто — можно отправлять). */
  issues: z.array(submissionIssueSchema),
  hasApprovedDocument: z.boolean(),
  /** Есть Word, отправленный на согласование (для формата editor). */
  hasReviewDocument: z.boolean(),
});
export type SyllabusDetail = z.infer<typeof syllabusDetailSchema>;

export const syllabusListQuerySchema = z.object({
  /** mine — мои; review — ждут моего решения; all — всё, что мне доступно. */
  scope: z.enum(['mine', 'review', 'all']).default('all'),
  status: statusSchema.optional(),
  language: languageSchema.optional(),
  academicYearStart: z.coerce.number().int().optional(),
  departmentId: uuid.optional(),
  instituteId: uuid.optional(),
  q: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export const syllabusListSchema = z.object({
  items: z.array(syllabusSummarySchema),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
});

/** Word в base64 (для формата editor): до ~15 МБ. */
const base64Docx = z.string().min(100).max(20_000_000);

export const createSyllabusSchema = z.object({
  format: syllabusFormatSchema.default('form'),
  language: languageSchema,
  /** Кафедра-владелец; по умолчанию кафедра автора. */
  departmentId: uuid.optional(),
  /** Если указаны, поля титульного листа заполнятся из справочников. */
  disciplineId: uuid.optional(),
  programId: uuid.optional(),
  rupSelection: z.object({ planId: z.string().max(100), disciplineId: z.string().max(100) }).optional(),
  content: syllabusContentSchema.optional(),
  /** Для формата editor: основа документа (шаблон с заполненным титульным листом). */
  base: base64Docx.optional(),
});

export const updateSyllabusSchema = z.object({
  /** Версия, которую редактировал клиент. Если на сервере новее — 409. */
  version: z.number().int(),
  content: syllabusContentSchema,
  departmentId: uuid.optional(),
});

export const commentBodySchema = z.object({ comment: z.string().trim().max(5000).optional() });
/** Отправка на согласование. Для формата editor обязателен Word, выгруженный редактором. */
export const submitBodySchema = commentBodySchema.extend({ docx: base64Docx.optional() });

/** Состояние редактора документа: страницы с правками (HTML) и подпись шаблона. */
export const editorStateSchema = z.object({
  signature: z.string().max(1000),
  pages: z.array(z.string().max(10_000_000)).min(1).max(300),
});
export type EditorState = z.infer<typeof editorStateSchema>;

export const editorResponseSchema = z.object({
  version: z.number(),
  state: editorStateSchema.nullable(),
  hasBase: z.boolean(),
});

/** Ответ на сохранение редактора: новая версия (состояние обратно не пересылается). */
export const saveEditorResponseSchema = z.object({
  version: z.number(),
  hasBase: z.boolean(),
  updatedAt: timestamp,
});

export const saveEditorSchema = z.object({
  version: z.number().int(),
  /** null — сбросить правки (документ снова равен основе). */
  state: editorStateSchema.nullable().optional(),
  /** Новая основа документа (например, результат ИИ-помощника); null — вернуть чистый шаблон. */
  base: base64Docx.nullable().optional(),
});
export const approveBodySchema = commentBodySchema.extend({
  /** Для этапа «Кафедра»: номер и дата протокола заседания. */
  meetingProtocolNumber: z.string().trim().max(30).optional(),
  meetingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
export const returnBodySchema = z.object({ comment: z.string().trim().min(3).max(5000) });
export const addCommentSchema = z.object({ text: z.string().trim().min(1).max(5000) });
export const copySyllabusSchema = z.object({
  language: languageSchema.optional(),
  academicYearStart: z.number().int().min(2000).max(2100).optional(),
});

export const syllabusEventSchema = z.object({
  id: uuid,
  action: z.string(),
  stage: stageSchema.nullable(),
  fromStatus: statusSchema.nullable(),
  toStatus: statusSchema.nullable(),
  comment: z.string().nullable(),
  actor: userRefSchema.nullable(),
  createdAt: timestamp,
});
export type SyllabusEvent = z.infer<typeof syllabusEventSchema>;

export const syllabusVersionSchema = z.object({
  revision: z.number(),
  reason: z.string(),
  createdBy: userRefSchema.nullable(),
  createdAt: timestamp,
  /** Снимок хранит Word (формат editor): GET …/versions/{revision}/document.docx. */
  hasDocument: z.boolean(),
});
export const syllabusVersionDetailSchema = syllabusVersionSchema.extend({ content: syllabusContentSchema });

export const previewDocumentSchema = z.object({
  language: languageSchema,
  content: syllabusContentSchema,
});
