/**
 * Сессии: случайный токен в httpOnly-cookie, в базе хранится только его SHA-256.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Role } from '../../../shared/domain';
import type { Queryable } from '../db/pool';

export const SESSION_COOKIE = 'sid';

/** Separate frontend deployments use a tab-scoped bearer session, not third-party cookies. */
export function requestSessionToken(request: FastifyRequest): string | null {
  const authorization = request.headers.authorization;
  if (authorization?.startsWith('Bearer ')) {
    const token = authorization.slice(7);
    return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
  }
  return request.cookies?.[SESSION_COOKIE] ?? null;
}

export interface AuthUser {
  id: string;
  fullName: string;
  email: string | null;
  roles: Role[];
  departmentId: string | null;
  /** Институт кафедры пользователя или явно назначенный (для директоров). */
  instituteId: string | null;
  sessionId: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null;
  }
}

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

export async function createSession(
  db: Queryable,
  userId: string,
  ttlHours: number,
  meta: { ip?: string; userAgent?: string } = {},
): Promise<string> {
  const token = randomToken();
  await db.query(
    `INSERT INTO sessions (id, user_id, expires_at, ip, user_agent)
     VALUES ($1, $2, now() + $3::double precision * interval '1 hour', $4, $5)`,
    [hashToken(token), userId, ttlHours, meta.ip ?? null, meta.userAgent?.slice(0, 500) ?? null],
  );
  return token;
}

/**
 * Находит активную сессию и пользователя. Продлевает сессию,
 * если прошло больше половины срока (скользящее окно).
 */
export async function findSession(db: Queryable, token: string, ttlHours: number): Promise<{ user: AuthUser; renewed: boolean } | null> {
  const id = hashToken(token);
  const { rows } = await db.query<{
    id: string;
    full_name: string;
    email: string | null;
    roles: Role[];
    department_id: string | null;
    institute_id: string | null;
    renew: boolean;
  }>(
    `SELECT u.id, u.full_name, u.email, u.roles, u.department_id,
            COALESCE(d.institute_id, u.institute_id) AS institute_id,
            s.expires_at < now() + $2::double precision / 2 * interval '1 hour' AS renew
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN departments d ON d.id = u.department_id
      WHERE s.id = $1 AND s.expires_at > now() AND u.is_active`,
    [id, ttlHours],
  );
  const row = rows[0];
  if (!row) return null;
  if (row.renew) {
    await db.query(`UPDATE sessions SET expires_at = now() + $2::double precision * interval '1 hour', last_seen_at = now() WHERE id = $1`, [id, ttlHours]);
  }
  return {
    renewed: row.renew,
    user: {
      id: row.id,
      fullName: row.full_name,
      email: row.email,
      roles: row.roles,
      departmentId: row.department_id,
      instituteId: row.institute_id,
      sessionId: id,
    },
  };
}

export async function deleteSession(db: Queryable, sessionId: string) {
  await db.query('DELETE FROM sessions WHERE id = $1', [sessionId]);
}

export async function deleteUserSessions(db: Queryable, userId: string) {
  await db.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
}

export async function cleanupExpired(db: Queryable) {
  await db.query('DELETE FROM sessions WHERE expires_at < now()');
  await db.query(`DELETE FROM auth_transactions WHERE created_at < now() - interval '10 minutes'`);
}

export function setSessionCookie(reply: FastifyReply, token: string, ttlHours: number, secure: boolean) {
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure,
    maxAge: Math.round(ttlHours * 3600),
  });
}

export function clearSessionCookie(reply: FastifyReply, secure: boolean) {
  reply.clearCookie(SESSION_COOKIE, { path: '/', httpOnly: true, sameSite: 'lax', secure });
}

export function clientMeta(request: FastifyRequest) {
  return { ip: request.ip, userAgent: request.headers['user-agent'] };
}
