/**
 * Роли, статусы и этапы согласования — общие для фронтенда и бэкенда.
 */
import type { Language } from './syllabus';

export const ROLES = ['teacher', 'head', 'coordinator', 'umr', 'director', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export const SYLLABUS_STATUSES = ['draft', 'in_review', 'returned', 'approved'] as const;
export type SyllabusStatus = (typeof SYLLABUS_STATUSES)[number];

/**
 * Возможные этапы согласования. Какие из них используются и в каком порядке,
 * задаётся на сервере переменной APPROVAL_ROUTE (по умолчанию department,umr,director).
 */
export const STAGES = ['department', 'coordinator', 'umr', 'director'] as const;
export type Stage = (typeof STAGES)[number];

export const SYLLABUS_ACTIONS = ['edit', 'delete', 'submit', 'withdraw', 'approve', 'return', 'comment', 'copy'] as const;
export type SyllabusAction = (typeof SYLLABUS_ACTIONS)[number];

type Labels<K extends string> = Record<Language, Record<K, string>>;

export const ROLE_LABELS: Labels<Role> = {
  ru: {
    teacher: 'Преподаватель',
    head: 'Заведующий кафедрой',
    coordinator: 'Ответственный сотрудник кафедры',
    umr: 'Сотрудник ОУМР',
    director: 'Директор института',
    admin: 'Администратор',
  },
  kk: {
    teacher: 'Оқытушы',
    head: 'Кафедра меңгерушісі',
    coordinator: 'Кафедраның жауапты қызметкері',
    umr: 'ОӘЖБ қызметкері',
    director: 'Институт директоры',
    admin: 'Әкімші',
  },
  en: {
    teacher: 'Teacher',
    head: 'Head of department',
    coordinator: 'Department responsible employee',
    umr: 'DEMW officer',
    director: 'Institute director',
    admin: 'Administrator',
  },
};

export const STATUS_LABELS: Labels<SyllabusStatus> = {
  ru: { draft: 'Черновик', in_review: 'На согласовании', returned: 'Возвращён на доработку', approved: 'Утверждён' },
  kk: { draft: 'Жоба', in_review: 'Келісуде', returned: 'Пысықтауға қайтарылды', approved: 'Бекітілді' },
  en: { draft: 'Draft', in_review: 'In review', returned: 'Returned for revision', approved: 'Approved' },
};

export const STAGE_LABELS: Labels<Stage> = {
  ru: {
    department: 'Кафедра',
    coordinator: 'Ответственный сотрудник кафедры',
    umr: 'ОУМР',
    director: 'Директор института',
  },
  kk: {
    department: 'Кафедра',
    coordinator: 'Кафедраның жауапты қызметкері',
    umr: 'ОӘЖБ',
    director: 'Институт директоры',
  },
  en: {
    department: 'Department',
    coordinator: 'Department responsible employee',
    umr: 'DEMW',
    director: 'Institute director',
  },
};
