/**
 * Сборка HTTP-приложения. Используется и при запуске сервера (index.ts), и в тестах.
 */
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createGunzip } from 'node:zlib';
import fastifyCookie from '@fastify/cookie';
import fastifyHelmet from '@fastify/helmet';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import fastifySwagger from '@fastify/swagger';
import fastifySwaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyInstance } from 'fastify';
import { jsonSchemaTransform, serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import { OidcClient } from './auth/oidc';
import { aiRoutes, aiStatus } from './ai/routes';
import { authRoutes } from './auth/routes';
import { findSession, hashToken, requestSessionToken, SESSION_COOKIE, setSessionCookie } from './auth/session';
import type { Config } from './config';
import type { AppContext } from './context';
import type { Db } from './db/pool';
import { PdfConverter } from './documents/pdf';
import { DocumentRenderer } from './documents/render';
import { AppError, registerErrorHandler } from './lib/errors';
import { referenceRoutes } from './org/routes';
import { syllabusRoutes } from './syllabi/routes';
import { userRoutes } from './users/routes';
import { mailRoutes } from './mail/routes';

const MAX_JSON_VALUES = 400_000;

export interface BuildOptions {
  config: Config;
  /** null — режим без базы: сайт и ИИ-помощник без входа, как раньше. */
  db: Db | null;
  /** Подменить зависимости в тестах. */
  overrides?: Partial<Pick<AppContext, 'oidc' | 'pdf' | 'renderer'>>;
  logger?: boolean;
}

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export async function buildApp({ config, db, overrides = {}, logger = true }: BuildOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: logger
      ? {
          level: config.logLevel,
          serializers: {
            // Код авторизации SSO и state не пишем в журнал.
            req: (request) => ({
              method: request.method,
              url: request.url.startsWith('/api/auth/callback') ? '/api/auth/callback' : request.url,
              remoteAddress: request.ip,
            }),
          },
        }
      : false,
    trustProxy: config.trustProxy,
    bodyLimit: 2 * 1024 * 1024,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registerErrorHandler(app);

  // Only explicitly configured frontend origins can read the API or send credentialed requests.
  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin;
    const allowed = !!origin && config.allowedOrigins.includes(origin);
    if (allowed) {
      reply.header('Access-Control-Allow-Origin', origin);
      reply.header('Access-Control-Allow-Credentials', 'true');
      reply.header('Access-Control-Expose-Headers', 'Content-Disposition, X-Document-Fixed');
      reply.header('Vary', 'Origin');
    }
    if (request.method !== 'OPTIONS') return;
    if (!allowed) return reply.status(403).send({ error: { code: 'ORIGIN_NOT_ALLOWED', message: 'Origin is not allowed' } });
    const headers = (request.headers['access-control-request-headers'] ?? '').toString().toLowerCase().split(',').map(value => value.trim()).filter(Boolean);
    if (headers.some(value => !['authorization', 'content-type', 'content-encoding'].includes(value))) {
      return reply.status(403).send({ error: { code: 'HEADERS_NOT_ALLOWED', message: 'Request headers are not allowed' } });
    }
    reply.header('Access-Control-Allow-Methods', 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS');
    reply.header('Access-Control-Allow-Headers', 'Authorization, Content-Type, Content-Encoding');
    reply.header('Access-Control-Max-Age', '600');
    return reply.status(204).send();
  });

  // JSON: пустое тело допускается (POST /submit без комментария), ключи __proto__/constructor отбрасываются.
  // Число значений ограничено: zod 3 проверяет каждый элемент массива до проверки длины, и огромный
  // массив из мелких значений съел бы память ещё до отказа. Самый большой законный запрос — выгрузка
  // справочников — это около 200 тысяч значений.
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) => {
    if (body === '') return done(null, null);
    let values = 0;
    try {
      done(null, JSON.parse(body as string, (key, value) => {
        if (++values > MAX_JSON_VALUES) throw new Error('too many values');
        return key === '__proto__' || key === 'constructor' ? undefined : value;
      }));
    } catch {
      done(
        values > MAX_JSON_VALUES
          ? Object.assign(new Error('Слишком много значений в теле запроса'), { statusCode: 413, code: 'TOO_MANY_VALUES' })
          : Object.assign(new Error('Некорректный JSON в теле запроса'), { statusCode: 400, code: 'INVALID_JSON' }),
        undefined,
      );
    }
  });

  // Сжатые тела запросов (автосохранение редактора шлёт gzip). Лимит размера считается по распакованным данным,
  // поэтому «zip-бомба» упрётся в bodyLimit маршрута.
  app.addHook('preParsing', async (request, _reply, payload) => {
    const encoding = request.headers['content-encoding']?.toLowerCase();
    if (!encoding || encoding === 'identity') return payload;
    if (encoding !== 'gzip') throw new AppError(415, 'UNSUPPORTED_ENCODING', 'Поддерживается только сжатие gzip');
    const gunzip = createGunzip();
    let received = 0;
    payload.on('data', (chunk: Buffer) => {
      received += chunk.length;
      Object.assign(gunzip, { receivedEncodedLength: received });
    });
    payload.on('error', (error) => gunzip.destroy(error));
    gunzip.on('error', (error) => Object.assign(error, { statusCode: 400, code: 'INVALID_COMPRESSION', message: 'Повреждённое сжатое тело запроса' }));
    return payload.pipe(gunzip);
  });

  // Всё, что связано с базой (вход, силлабусы, согласование), включается только при DATABASE_URL.
  let ctx: AppContext | null = null;
  if (db) {
    let pdf: PdfConverter | null = null;
    if (overrides.pdf !== undefined) pdf = overrides.pdf;
    else if (config.pdfMode === 'on' || ((config.pdfMode === 'auto' || config.mail) && (await PdfConverter.available(config.sofficePath)))) {
      pdf = new PdfConverter(config.sofficePath, config.mail ? 1 : 2);
    }
    const renderer = overrides.renderer ?? new DocumentRenderer(config.paths.templates, config.legacyApprovals);
    renderer.check();
    ctx = {
      config,
      db,
      renderer,
      pdf,
      oidc: overrides.oidc !== undefined ? overrides.oidc : config.oidc ? new OidcClient(config.oidc) : null,
      secureCookies: config.appUrl.startsWith('https://'),
    };
  }
  const secureCookies = config.appUrl.startsWith('https://');

  await app.register(fastifyCookie);
  await app.register(fastifyHelmet, {
    // Политика для фронтенда: docx-preview вставляет стили и картинки data:/blob:.
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'self'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: null,
      },
    },
    crossOriginEmbedderPolicy: false,
    // Не no-referrer: с ним браузер отправляет в POST-запросах «Origin: null»,
    // и проверка источника ниже отклоняла бы запросы собственного сайта.
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });
  await app.register(fastifyRateLimit, {
    max: config.rateLimitPerMinute,
    timeWindow: '1 minute',
    // Считаем по сессии, а не по IP: в университете сотни пользователей выходят в сеть с одного адреса.
    keyGenerator: (request) => {
      const token = requestSessionToken(request);
      return token ? `sid:${hashToken(token).slice(0, 32)}` : `ip:${request.ip}`;
    },
    errorResponseBuilder: (_request, context) =>
      new AppError(429, 'RATE_LIMITED', `Слишком много запросов. Повторите через ${context.after}.`),
  });

  // Защита от CSRF: изменяющие запросы принимаются только со своего сайта.
  // (Cookie сессии и так SameSite=Lax; это вторая линия защиты.)
  app.addHook('onRequest', async (request, reply) => {
    if (!UNSAFE_METHODS.has(request.method)) return;
    const origin = request.headers.origin;
    if (!origin) return;
    let host: string | null = null;
    try {
      host = new URL(origin).host;
    } catch {
      /* некорректный Origin */
    }
    if (config.allowedOrigins.includes(origin) || (host && host === request.host)) return;
    return reply.status(403).send({ error: { code: 'ORIGIN_NOT_ALLOWED', message: 'Запрос с чужого сайта отклонён' } });
  });

  // Пользователь из cookie сессии.
  app.decorateRequest('user', null);
  app.addHook('onRequest', async (request, reply) => {
    request.user = null;
    if (!db || !request.url.startsWith('/api/')) return;
    const token = requestSessionToken(request);
    if (!token) return;
    const session = await findSession(db, token, config.sessionTtlHours);
    if (!session) return;
    request.user = session.user;
    if (session.renewed) setSessionCookie(reply, token, config.sessionTtlHours, secureCookies);
  });

  if (config.apiDocs) {
    await app.register(fastifySwagger, {
      openapi: {
        info: {
          title: 'Силлабус Satbayev University — API',
          version: '1.0.0',
          description:
            'API сервиса силлабусов по форме Ф КазНИТУ 703-08. Авторизация — cookie сессии `sid`, ' +
            'которую выдаёт вход через университетский SSO (`GET /api/auth/login`). ' +
            'Ошибки: `{ "error": { "code", "message", "details" } }`.',
        },
        components: { securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: SESSION_COOKIE } } },
        security: [{ session: [] }],
      },
      transform: jsonSchemaTransform,
    });
    await app.register(fastifySwaggerUi, { routePrefix: '/api/docs' });
  }

  // ok и keyConfigured читает ИИ-помощник (syllabus/api.ts), database, authMode и authenticated — интерфейс входа.
  app.get('/api/health', { schema: { tags: ['system'], summary: 'Проверка работы сервера, базы и ИИ' } }, async (request) => {
    if (db) await db.query('SELECT 1');
    return {
      ok: true,
      status: 'ok',
      revision: process.env.RENDER_GIT_COMMIT ?? null,
      ...aiStatus(),
      database: !!db,
      authMode: ctx ? config.authMode : null,
      authenticated: !!request.user,
      pdf: !!ctx?.pdf,
      mail: !!config.mail && !!ctx?.pdf,
    };
  });

  await app.register(aiRoutes, { prefix: '/api', requireLogin: !!db, limitPerHour: config.aiRateLimitPerHour });
  if (ctx) {
    await app.register(authRoutes, { prefix: '/api/auth', ctx });
    await app.register(userRoutes, { prefix: '/api/users', ctx });
    await app.register(mailRoutes, { prefix: '/api', ctx });
    await app.register(referenceRoutes, { prefix: '/api', ctx });
    await app.register(syllabusRoutes, { prefix: '/api', ctx });
  }

  // Собранный фронтенд (npm run build в корне) отдаётся этим же сервером.
  const frontend = config.paths.frontend;
  const serveFrontend = config.serveFrontend && existsSync(path.join(frontend, 'index.html'));
  if (serveFrontend) await app.register(fastifyStatic, { root: frontend, wildcard: false, index: ['index.html'] });

  // Значок сайта для служебных страниц (документация API, тестовый вход): логотип из сборки (имя с хешем).
  const logo = serveFrontend ? readdirSync(path.join(frontend, 'assets'), { withFileTypes: true }).find((entry) => /^satbayev-logo.*\.png$/.test(entry.name))?.name : undefined;
  app.get('/favicon.ico', { schema: { hide: true } }, async (_request, reply) => (logo ? reply.redirect(`/assets/${logo}`) : reply.status(204).send()));

  app.setNotFoundHandler((request, reply) => {
    const isPage = request.method === 'GET' && !request.url.startsWith('/api/') && (request.headers.accept ?? '').includes('text/html');
    if (serveFrontend && isPage) return reply.type('text/html; charset=utf-8').sendFile('index.html');
    return reply.status(404).send({ error: { code: 'NOT_FOUND', message: `Маршрут ${request.method} ${request.url.split('?')[0]} не найден` } });
  });

  return app;
}
