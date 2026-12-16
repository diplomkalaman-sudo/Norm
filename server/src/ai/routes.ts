/**
 * ИИ-помощник: POST /api/syllabus (бывший server/index.ts на Express).
 * Контракт прежний, фронтенд (syllabus/api.ts) не меняется:
 *   ответ — { content, sources, searches, warnings }, ошибка — { error: 'текст для пользователя' }.
 *
 * С базой данных генерация доступна только после входа и лимит считается на пользователя;
 * без базы — как раньше, лимит на IP.
 */
import type { FastifyPluginAsync } from 'fastify';
import type { SyllabusForm } from '../../../syllabus/ai';
import { UserFacingError } from './common';
import { provider } from './generate';
import { generateLibraryOnly } from './literature';

const LANGUAGES = ['ru', 'kk', 'en'] as const;

const str = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const num = (value: unknown, min: number, max: number, fallback: number) => {
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max ? number : fallback;
};

export function parseForm(body: unknown): SyllabusForm | string {
  const raw = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const discipline = str(raw.discipline, 200);
  if (!discipline) return 'Укажите название дисциплины';
  const language = LANGUAGES.find(id => id === raw.language);
  if (!language) return 'Неизвестный язык';
  return {
    language,
    discipline,
    code: str(raw.code, 40),
    program: str(raw.program, 200),
    cycle: str(raw.cycle, 20),
    credits: num(raw.credits, 1, 30, 5),
    course: Math.round(num(raw.course, 1, 6, 1)),
    semester: Math.round(num(raw.semester, 1, 12, 1)),
    academicYear: str(raw.academicYear, 20),
    institute: str(raw.institute, 200),
    department: str(raw.department, 200),
    lecturer: str(raw.lecturer, 200),
    email: str(raw.email, 100),
    hasLecture: raw.hasLecture !== false,
    hasPractice: raw.hasPractice !== false,
    hasLab: raw.hasLab === true,
    hasSelfStudy: raw.hasSelfStudy !== false,
    notes: str(raw.notes, 6000),
    bibliographyOnly: raw.bibliographyOnly === true,
    completeDraft: raw.completeDraft === true,
  };
}

/** Есть ли на сервере ключ выбранного провайдера ИИ (для /api/health). */
export const aiStatus = () => ({ provider: provider.name, keyConfigured: Boolean(process.env[provider.keyVar]) });

export interface AiRouteOptions {
  /** Генерация только для вошедших пользователей (когда есть база и вход). */
  requireLogin: boolean;
  /** Генераций в час на пользователя (или на IP без входа). */
  limitPerHour: number;
}

export const aiRoutes: FastifyPluginAsync<AiRouteOptions> = async (app, { requireLogin, limitPerHour }) => {
  // Простой лимит, чтобы случайно не потратить баланс API.
  const hits = new Map<string, number[]>();
  function allowed(key: string) {
    const now = Date.now();
    const recent = (hits.get(key) ?? []).filter(time => now - time < 3_600_000);
    const ok = recent.length < limitPerHour;
    if (ok) recent.push(now);
    hits.set(key, recent);
    return ok;
  }

  // Ошибки этого маршрута — в прежнем формате { error: 'текст' }: так их показывает ИИ-помощник.
  app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    const status = error.statusCode && error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 500;
    if (status === 500) request.log.error({ err: error }, 'Ошибка ИИ-помощника');
    return reply.status(status).send({ error: status === 500 ? `Не удалось завершить генерацию. Код обращения ${request.id}.` : error.message });
  });

  app.post(
    '/syllabus',
    {
      bodyLimit: 100 * 1024,
      schema: { tags: ['ai'], summary: 'ИИ-помощник: содержание силлабуса по форме (1–3 минуты)' },
    },
    async (request, reply) => {
      if (requireLogin && !request.user) return reply.status(401).send({ error: 'Войдите в систему, чтобы пользоваться ИИ-помощником.' });
      const form = parseForm(request.body);
      if (typeof form === 'string') return reply.status(400).send({ error: form });
      if (!form.bibliographyOnly && !process.env[provider.keyVar]) return reply.status(503).send({ error: `На сервере не задан ${provider.keyVar} (см. .env.example).` });
      if (!allowed(request.user ? `user:${request.user.id}` : `ip:${request.ip}`)) {
        return reply.status(429).send({ error: 'Слишком много запросов. Попробуйте позже.' });
      }
      try {
        return await (form.bibliographyOnly ? generateLibraryOnly(form) : provider.run(form));
      } catch (error) {
        if (error instanceof UserFacingError) return reply.status(error.status).send({ error: error.message });
        request.log.error({ err: error }, 'Ошибка генерации');
        return reply.status(500).send({ error: `Не удалось завершить генерацию. Код обращения ${request.id}.` });
      }
    },
  );
};
