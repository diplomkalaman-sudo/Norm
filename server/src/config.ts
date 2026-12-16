/**
 * Настройки сервера из переменных окружения (см. server/.env.example).
 * Ошибка в настройках останавливает запуск с понятным сообщением.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { ROLES, STAGES, type Role, type Stage } from '../../shared/domain';

const bool = (fallback: boolean) =>
  z
    .enum(['true', 'false', '1', '0', 'yes', 'no', ''])
    .optional()
    .transform((value) => (value === undefined || value === '' ? fallback : ['true', '1', 'yes'].includes(value)));

const list = (fallback: string) =>
  z
    .string()
    .default(fallback)
    .transform((value) =>
      value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    );

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Без базы работают только сайт и ИИ-помощник (как раньше): без входа, черновики в браузере. */
  DATABASE_URL: z.string().min(1).optional(),
  DATABASE_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(10),
  /** Публичный адрес сайта: на него SSO возвращает пользователя после входа. */
  APP_URL: z.string().url().default('http://localhost:5173'),
  /** Дополнительные адреса, с которых разрешены изменяющие запросы (через запятую). */
  ALLOWED_ORIGINS: list(''),
  TRUST_PROXY: bool(false),
  MIGRATE_ON_START: bool(true),
  SESSION_TTL_HOURS: z.coerce.number().min(1).max(24 * 30).default(12),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(10).default(600),
  /** Генераций ИИ-помощника в час на пользователя (без базы — на IP). */
  RATE_LIMIT_PER_HOUR: z.coerce.number().int().min(1).default(10),
  /** По умолчанию включена везде, кроме production. */
  API_DOCS: z.enum(['true', 'false', '1', '0', 'yes', 'no']).optional(),
  /** Render hosts only the API; the public interface is published on GitHub Pages. */
  RENDER: bool(false),
  SERVE_FRONTEND: bool(true),
  LEGACY_APPROVALS: bool(false),

  /** oidc — вход через университетский SSO; dev — тестовый вход без пароля (только для разработки). */
  AUTH_MODE: z.enum(['oidc', 'dev']).default('dev'),
  OIDC_ISSUER: z.string().url().optional(),
  OIDC_CLIENT_ID: z.string().optional(),
  OIDC_CLIENT_SECRET: z.string().optional(),
  OIDC_REDIRECT_URI: z.string().url().optional(),
  OIDC_SCOPES: z.string().default('openid profile email'),
  OIDC_TOKEN_AUTH_METHOD: z.enum(['client_secret_basic', 'client_secret_post', 'none']).default('client_secret_basic'),
  OIDC_USE_USERINFO: bool(true),
  OIDC_LOGOUT: bool(true),
  /** Названия полей (claims) в ответе SSO. Поддерживаются вложенные пути через точку. */
  OIDC_CLAIM_SUBJECT: z.string().default('sub'),
  OIDC_CLAIM_IIN: z.string().default('iin'),
  OIDC_CLAIM_NAME: z.string().default('name'),
  OIDC_CLAIM_EMAIL: z.string().default('email'),
  OIDC_CLAIM_POSITION: z.string().default('position'),
  OIDC_CLAIM_DEPARTMENT: z.string().default('department_code'),
  /** Если задано, роли берутся из SSO при каждом входе. Иначе роли назначает администратор. */
  OIDC_CLAIM_ROLES: z.string().optional(),
  /** Соответствие ролей SSO ролям системы, JSON: {"kafedra_head":"head","dir":"director"}. */
  OIDC_ROLE_MAP: z.string().default('{}'),

  /** ИИН пользователей, которые при входе автоматически получают роль администратора. */
  ADMIN_IINS: list(''),
  /** Порядок этапов согласования. Доступные этапы: department, coordinator, umr, director. */
  APPROVAL_ROUTE: list('department,umr,director'),

  /** PDF через LibreOffice: auto — включить, если soffice найден. */
  PDF_MODE: z.enum(['auto', 'on', 'off']).default('auto'),
  SOFFICE_PATH: z.string().default('soffice'),
  GOOGLE_APPS_SCRIPT_URL: z.string().url().optional(),
  GOOGLE_APPS_SCRIPT_SECRET: z.string().min(32).optional(),
  GOOGLE_MAIL_SENDER: z.string().email().optional(),
});

export interface OidcSettings {
  issuer: string;
  clientId: string;
  clientSecret?: string;
  redirectUri: string;
  scopes: string;
  tokenAuthMethod: 'client_secret_basic' | 'client_secret_post' | 'none';
  useUserinfo: boolean;
  logout: boolean;
  claims: {
    subject: string;
    iin: string;
    name: string;
    email: string;
    position: string;
    department: string;
    roles?: string;
  };
  roleMap: Record<string, Role>;
}

export interface Config {
  env: 'development' | 'production' | 'test';
  host: string;
  port: number;
  logLevel: string;
  /** null — режим без базы: только сайт и ИИ-помощник. */
  databaseUrl: string | null;
  databasePoolSize: number;
  appUrl: string;
  allowedOrigins: string[];
  trustProxy: boolean;
  migrateOnStart: boolean;
  sessionTtlHours: number;
  rateLimitPerMinute: number;
  aiRateLimitPerHour: number;
  apiDocs: boolean;
  serveFrontend: boolean;
  allowDevUserSelection: boolean;
  legacyApprovals: boolean;
  authMode: 'oidc' | 'dev';
  oidc: OidcSettings | null;
  adminIins: string[];
  approvalRoute: Stage[];
  pdfMode: 'auto' | 'on' | 'off';
  sofficePath: string;
  mail: { url: string; secret: string; sender: string } | null;
  paths: { templates: string; migrations: string; frontend: string };
}

/** Корень серверного пакета: папка, где лежат templates/ и migrations/ (работает и из src, и из dist). */
function findServerRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 5; i++) {
    if (existsSync(path.join(dir, 'migrations')) && existsSync(path.join(dir, 'templates'))) return dir;
    dir = path.dirname(dir);
  }
  throw new Error('Не найдена папка сервера с templates/ и migrations/');
}

export class ConfigError extends Error {}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // Пустая переменная (например, из docker-compose: VAR=${VAR:-}) считается незаданной.
  const parsed = envSchema.safeParse(Object.fromEntries(Object.entries(env).filter(([, value]) => value !== '')));
  if (!parsed.success) {
    const lines = parsed.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`);
    throw new ConfigError(`Ошибка в настройках окружения:\n${lines.join('\n')}`);
  }
  const e = parsed.data;
  const problems: string[] = [];
  const mailValues = [e.GOOGLE_APPS_SCRIPT_URL, e.GOOGLE_APPS_SCRIPT_SECRET, e.GOOGLE_MAIL_SENDER];
  if (mailValues.some(Boolean) && !mailValues.every(Boolean)) problems.push('Для почты задайте GOOGLE_APPS_SCRIPT_URL, GOOGLE_APPS_SCRIPT_SECRET и GOOGLE_MAIL_SENDER вместе');
  if (e.GOOGLE_APPS_SCRIPT_URL && !/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(e.GOOGLE_APPS_SCRIPT_URL)) problems.push('GOOGLE_APPS_SCRIPT_URL: нужен адрес опубликованного веб-приложения Google Apps Script, оканчивающийся на /exec');
  if (e.GOOGLE_MAIL_SENDER && !/@gmail\.com$/i.test(e.GOOGLE_MAIL_SENDER)) problems.push('GOOGLE_MAIL_SENDER: укажите отдельный адрес @gmail.com');

  const route = e.APPROVAL_ROUTE as string[];
  const unknownStages = route.filter((stage) => !(STAGES as readonly string[]).includes(stage));
  if (!route.length) problems.push('APPROVAL_ROUTE: нужен хотя бы один этап');
  if (unknownStages.length) problems.push(`APPROVAL_ROUTE: неизвестные этапы ${unknownStages.join(', ')}`);
  if (new Set(route).size !== route.length) problems.push('APPROVAL_ROUTE: этапы не должны повторяться');

  let roleMap: Record<string, Role> = {};
  try {
    const raw = JSON.parse(e.OIDC_ROLE_MAP) as Record<string, string>;
    for (const role of Object.values(raw)) {
      if (!(ROLES as readonly string[]).includes(role)) problems.push(`OIDC_ROLE_MAP: неизвестная роль ${role}`);
    }
    roleMap = raw as Record<string, Role>;
  } catch {
    problems.push('OIDC_ROLE_MAP: должен быть JSON-объектом');
  }

  const badIins = (e.ADMIN_IINS as string[]).filter((iin) => !/^\d{12}$/.test(iin));
  if (badIins.length) problems.push(`ADMIN_IINS: ИИН должен состоять из 12 цифр (${badIins.join(', ')})`);

  let oidc: OidcSettings | null = null;
  if (e.AUTH_MODE === 'oidc') {
    if (!e.OIDC_ISSUER) problems.push('OIDC_ISSUER: обязателен при AUTH_MODE=oidc');
    if (!e.OIDC_CLIENT_ID) problems.push('OIDC_CLIENT_ID: обязателен при AUTH_MODE=oidc');
    if (e.OIDC_TOKEN_AUTH_METHOD !== 'none' && !e.OIDC_CLIENT_SECRET) {
      problems.push('OIDC_CLIENT_SECRET: обязателен (или OIDC_TOKEN_AUTH_METHOD=none для публичного клиента)');
    }
    oidc = {
      issuer: e.OIDC_ISSUER ?? '',
      clientId: e.OIDC_CLIENT_ID ?? '',
      clientSecret: e.OIDC_CLIENT_SECRET,
      redirectUri: e.OIDC_REDIRECT_URI ?? new URL('/api/auth/callback', e.APP_URL).toString(),
      scopes: e.OIDC_SCOPES,
      tokenAuthMethod: e.OIDC_TOKEN_AUTH_METHOD,
      useUserinfo: e.OIDC_USE_USERINFO,
      logout: e.OIDC_LOGOUT,
      claims: {
        subject: e.OIDC_CLAIM_SUBJECT,
        iin: e.OIDC_CLAIM_IIN,
        name: e.OIDC_CLAIM_NAME,
        email: e.OIDC_CLAIM_EMAIL,
        position: e.OIDC_CLAIM_POSITION,
        department: e.OIDC_CLAIM_DEPARTMENT,
        roles: e.OIDC_CLAIM_ROLES || undefined,
      },
      roleMap,
    };
  } else if (e.NODE_ENV === 'production') {
    problems.push('AUTH_MODE=dev запрещён в production: настройте вход через SSO (AUTH_MODE=oidc)');
  }

  if (e.NODE_ENV === 'production' && !e.DATABASE_URL) {
    problems.push('DATABASE_URL: в production нужна база данных (вход, черновики, согласование)');
  }

  if (problems.length) throw new ConfigError(`Ошибка в настройках окружения:\n  ${problems.join('\n  ')}`);

  const root = findServerRoot();
  return {
    env: e.NODE_ENV,
    host: e.HOST,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    databaseUrl: e.DATABASE_URL ?? null,
    databasePoolSize: e.DATABASE_POOL_SIZE,
    appUrl: e.APP_URL.replace(/\/$/, ''),
    allowedOrigins: [new URL(e.APP_URL).origin, ...(e.ALLOWED_ORIGINS as string[]).map((origin) => new URL(origin).origin)],
    trustProxy: e.TRUST_PROXY,
    migrateOnStart: e.MIGRATE_ON_START,
    sessionTtlHours: e.SESSION_TTL_HOURS,
    rateLimitPerMinute: e.RATE_LIMIT_PER_MINUTE,
    aiRateLimitPerHour: e.RATE_LIMIT_PER_HOUR,
    apiDocs: e.API_DOCS === undefined ? e.NODE_ENV !== 'production' : ['true', '1', 'yes'].includes(e.API_DOCS),
    serveFrontend: e.SERVE_FRONTEND && !e.RENDER,
    allowDevUserSelection: !e.RENDER,
    legacyApprovals: e.LEGACY_APPROVALS && !e.RENDER,
    authMode: e.AUTH_MODE,
    oidc,
    adminIins: e.ADMIN_IINS as string[],
    approvalRoute: route as Stage[],
    pdfMode: e.PDF_MODE,
    sofficePath: e.SOFFICE_PATH,
    mail: e.GOOGLE_APPS_SCRIPT_URL && e.GOOGLE_APPS_SCRIPT_SECRET && e.GOOGLE_MAIL_SENDER ? {
      url: e.GOOGLE_APPS_SCRIPT_URL, secret: e.GOOGLE_APPS_SCRIPT_SECRET, sender: e.GOOGLE_MAIL_SENDER.toLowerCase(),
    } : null,
    paths: {
      templates: path.join(root, 'templates'),
      migrations: path.join(root, 'migrations'),
      frontend: path.resolve(root, '..', 'dist'),
    },
  };
}

/** Подхватывает server/.env, если он есть (переменные окружения важнее файла). */
/**
 * Подхватывает настройки из файлов .env: сначала server/.env, затем общий .env в корне проекта
 * (там же ключи ИИ). Переменные окружения важнее файлов, первый файл важнее второго.
 */
export function loadEnvFile() {
  const root = findServerRoot();
  for (const file of [path.join(root, '.env'), path.resolve(root, '..', '.env')]) {
    if (existsSync(file)) process.loadEnvFile(file);
  }
}
