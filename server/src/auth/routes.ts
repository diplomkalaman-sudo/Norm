/**
 * Вход и выход.
 *
 * SSO (AUTH_MODE=oidc):
 *   GET  /api/auth/login?returnTo=/path  → перенаправление на страницу входа университета
 *   GET  /api/auth/callback              → возврат из SSO, создание сессии
 * Разработка (AUTH_MODE=dev):
 *   GET  /api/auth/dev                   → страница выбора тестового пользователя
 *   POST /api/auth/dev-login             → вход без пароля
 * Общие:
 *   GET  /api/auth/me, POST /api/auth/logout
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { meResponseSchema } from '../../../shared/api';
import { ROLE_LABELS } from '../../../shared/domain';
import type { AppContext } from '../context';
import { AppError, notFound, unauthorized } from '../lib/errors';
import { verifyPassword } from './password';
import { findUser, toUserDto, USER_SELECT, type UserRow } from '../users/repo';
import { requireUser } from './guard';
import { createPkce, OidcError } from './oidc';
import { mapClaims, syncSsoUser } from './profile';
import {
  clearSessionCookie,
  clientMeta,
  createSession,
  deleteSession,
  hashToken,
  randomToken,
  setSessionCookie,
} from './session';

const TX_COOKIE = 'oidc_tx';

/** Только относительные пути внутри сайта — защита от открытого редиректа. */
export function safeReturnTo(value: string | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/';
  return value;
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

export const authRoutes: FastifyPluginAsyncZod<{ ctx: AppContext }> = async (app, { ctx }) => {
  const { config, db } = ctx;
  const toApp = (path: string) => `${config.appUrl}${path}`;

  async function startSession(request: FastifyRequest, reply: FastifyReply, userId: string) {
    const token = await createSession(db, userId, config.sessionTtlHours, clientMeta(request));
    setSessionCookie(reply, token, config.sessionTtlHours, ctx.secureCookies);
    return token;
  }

  app.get(
    '/login',
    {
      schema: {
        tags: ['auth'],
        summary: 'Начать вход через университетский SSO',
        querystring: z.object({ returnTo: z.string().max(1000).optional() }),
      },
    },
    async (request, reply) => {
      const returnTo = safeReturnTo(request.query.returnTo);
      if (config.authMode === 'dev' || !ctx.oidc) return reply.redirect(`/api/auth/dev?returnTo=${encodeURIComponent(returnTo)}`);
      const transaction = randomToken();
      const state = randomToken();
      const nonce = randomToken();
      const pkce = createPkce();
      await db.query('INSERT INTO auth_transactions (id, state, nonce, code_verifier, return_to) VALUES ($1, $2, $3, $4, $5)', [
        hashToken(transaction),
        state,
        nonce,
        pkce.verifier,
        returnTo,
      ]);
      reply.setCookie(TX_COOKIE, transaction, { path: '/api/auth', httpOnly: true, sameSite: 'lax', secure: ctx.secureCookies, maxAge: 600 });
      return reply.redirect(await ctx.oidc.authorizationUrl({ state, nonce, codeChallenge: pkce.challenge }));
    },
  );

  app.get(
    '/callback',
    {
      schema: {
        hide: true,
        querystring: z.object({
          code: z.string().max(4000).optional(),
          state: z.string().max(500).optional(),
          error: z.string().max(200).optional(),
          error_description: z.string().max(1000).optional(),
        }),
      },
    },
    async (request, reply) => {
      const fail = (code: string) => {
        reply.clearCookie(TX_COOKIE, { path: '/api/auth' });
        return reply.redirect(toApp(`/?authError=${code}`));
      };
      if (!ctx.oidc || !config.oidc) return fail('SSO_DISABLED');
      const cookie = request.cookies[TX_COOKIE];
      if (!cookie) return fail('LOGIN_EXPIRED');
      const transaction = (
        await db.query<{ state: string; nonce: string; code_verifier: string; return_to: string }>(
          `DELETE FROM auth_transactions WHERE id = $1 AND created_at > now() - interval '10 minutes'
           RETURNING state, nonce, code_verifier, return_to`,
          [hashToken(cookie)],
        )
      ).rows[0];
      if (!transaction) return fail('LOGIN_EXPIRED');
      if (request.query.error) {
        request.log.warn({ error: request.query.error, description: request.query.error_description }, 'SSO вернул ошибку');
        return fail('ACCESS_DENIED');
      }
      if (!request.query.code || request.query.state !== transaction.state) return fail('STATE_MISMATCH');

      try {
        const tokens = await ctx.oidc.exchangeCode(request.query.code, transaction.code_verifier);
        const claims = await ctx.oidc.verifyIdToken(tokens.id_token, transaction.nonce);
        const userinfo = await ctx.oidc.userinfo(tokens.access_token);
        if (userinfo.sub !== undefined && userinfo.sub !== claims.sub) throw new OidcError('USERINFO_MISMATCH', 'sub в userinfo не совпадает с id_token');
        const profile = mapClaims({ ...claims, ...userinfo }, config.oidc);
        const userId = await syncSsoUser(db, profile, config);
        await startSession(request, reply, userId);
        reply.clearCookie(TX_COOKIE, { path: '/api/auth' });
        return reply.redirect(toApp(transaction.return_to));
      } catch (error) {
        request.log.warn({ err: error }, 'Вход через SSO не удался');
        if (error instanceof AppError && error.statusCode === 403) return fail('ACCOUNT_DISABLED');
        return fail(error instanceof OidcError ? error.code : 'SSO_ERROR');
      }
    },
  );

  app.post(
    '/logout',
    {
      schema: {
        tags: ['auth'],
        summary: 'Выйти. Если SSO поддерживает выход, вернёт адрес для перехода.',
        response: { 200: z.object({ redirectUrl: z.string().nullable() }) },
      },
    },
    async (request, reply) => {
      if (request.user) await deleteSession(db, request.user.sessionId);
      clearSessionCookie(reply, ctx.secureCookies);
      const redirectUrl = ctx.oidc ? await ctx.oidc.endSessionUrl(`${config.appUrl}/`) : null;
      return { redirectUrl };
    },
  );

  app.get(
    '/me',
    { schema: { tags: ['auth'], summary: 'Текущий пользователь', response: { 200: meResponseSchema } } },
    async (request) => {
      const user = await findUser(db, requireUser(request).id);
      if (!user) throw notFound('Пользователь не найден');
      return { user: toUserDto(user), authMode: config.authMode, approvalRoute: config.approvalRoute };
    },
  );

  if (config.authMode !== 'dev') return;

  app.post('/account-login', {
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    schema: { tags: ['auth'], summary: 'Войти в личный кабинет', body: z.object({
      username: z.string().trim().toLowerCase().regex(/^teacher[1-5]$/),
      password: z.string().min(1).max(200),
      tokenMode: z.boolean().optional(),
    }).strict() },
  }, async (request, reply) => {
    const row = (await db.query<{ id: string; password_hash: string }>(
      'SELECT id, password_hash FROM users WHERE login_name = $1 AND is_active', [request.body.username],
    )).rows[0];
    if (!row || !await verifyPassword(request.body.password, row.password_hash)) throw unauthorized('Неверный логин или пароль');
    const user = (await findUser(db, row.id))!;
    const token = await startSession(request, reply, user.id);
    await db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
    return { user: toUserDto(user), username: request.body.username, authMode: config.authMode, approvalRoute: config.approvalRoute,
      ...(request.body.tokenMode ? { sessionToken: token } : {}) };
  });

  // Hosted accounts must never be accessible via the password-free developer selector.
  if (!config.allowDevUserSelection) return;

  // ---------- Тестовый вход (только AUTH_MODE=dev, запрещён в production) ----------

  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_request, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(body as string)));
  });

  const devUsers = async () =>
    (await db.query<UserRow>(`${USER_SELECT} WHERE u.is_active ORDER BY u.full_name LIMIT 200`)).rows;

  app.get(
    '/dev-users',
    { schema: { tags: ['auth'], summary: 'Тестовые пользователи (режим разработки)', response: { 200: z.array(z.any()) } } },
    async () => (await devUsers()).map(toUserDto),
  );

  app.get('/dev', { schema: { hide: true, querystring: z.object({ returnTo: z.string().max(1000).optional() }) } }, async (request, reply) => {
    const returnTo = escapeHtml(safeReturnTo(request.query.returnTo));
    const rows = (await devUsers())
      .map((user) => {
        const roles = user.roles.map((role) => ROLE_LABELS.ru[role]).join(', ');
        return `<form method="post" action="/api/auth/dev-login">
          <input type="hidden" name="userId" value="${user.id}"><input type="hidden" name="returnTo" value="${returnTo}">
          <button type="submit"><b>${escapeHtml(user.full_name)}</b><span>${escapeHtml(roles)}</span></button>
        </form>`;
      })
      .join('');
    reply.type('text/html; charset=utf-8');
    return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Тестовый вход — Силлабус</title>
<style>
  body{margin:0;font:15px/1.4 Arial,sans-serif;background:#f6f8fb;color:#182132}
  main{max-width:520px;margin:40px auto;padding:0 16px}
  h1{font-size:20px;margin:0 0 6px} p{color:#647084;margin:0 0 20px}
  form{margin:0 0 8px} button{width:100%;text-align:left;padding:12px 14px;border:1px solid #dce2ea;border-radius:8px;background:#fff;cursor:pointer;font:inherit;display:flex;flex-direction:column;gap:2px}
  button:hover{border-color:#ef3838} span{color:#647084;font-size:13px}
</style></head><body><main>
<h1>Тестовый вход</h1>
<p>Режим разработки: SSO не подключён. Выберите пользователя. В рабочей версии здесь будет вход через университетскую платформу по ИИН.</p>
${rows || '<p>Пользователей нет. Выполните <code>npm run db:seed</code>.</p>'}
</main></body></html>`;
  });

  app.post(
    '/dev-login',
    {
      schema: {
        tags: ['auth'],
        summary: 'Войти тестовым пользователем (режим разработки)',
        body: z.object({ userId: z.string().uuid(), returnTo: z.string().max(1000).optional(), tokenMode: z.boolean().optional() }),
      },
    },
    async (request, reply) => {
      const user = await findUser(db, request.body.userId);
      if (!user || !user.is_active) throw notFound('Пользователь не найден');
      const token = await startSession(request, reply, user.id);
      await db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
      if (request.headers['content-type']?.startsWith('application/x-www-form-urlencoded')) {
        return reply.redirect(safeReturnTo(request.body.returnTo));
      }
      return { user: toUserDto(user), authMode: config.authMode, approvalRoute: config.approvalRoute, ...(request.body.tokenMode ? { sessionToken: token } : {}) };
    },
  );
};
