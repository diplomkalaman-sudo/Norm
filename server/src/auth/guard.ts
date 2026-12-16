import type { FastifyRequest } from 'fastify';
import type { Role } from '../../../shared/domain';
import { forbidden, unauthorized } from '../lib/errors';
import type { AuthUser } from './session';

export function requireUser(request: FastifyRequest): AuthUser {
  if (!request.user) throw unauthorized();
  return request.user;
}

export function hasRole(user: AuthUser | null, ...roles: Role[]): boolean {
  return !!user && roles.some((role) => user.roles.includes(role));
}

/** Пользователь с одной из ролей. */
export function requireRole(request: FastifyRequest, ...roles: Role[]): AuthUser {
  const user = requireUser(request);
  if (!hasRole(user, ...roles)) throw forbidden();
  return user;
}

export const requireAdmin = (request: FastifyRequest) => requireRole(request, 'admin');
