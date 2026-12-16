/**
 * Профиль пользователя из ответа SSO и его синхронизация с таблицей users.
 */
import { ROLES, type Role } from '../../../shared/domain';
import type { Config, OidcSettings } from '../config';
import type { Queryable } from '../db/pool';
import { forbidden } from '../lib/errors';
import { audit } from '../lib/audit';

export interface SsoProfile {
  subject: string;
  iin: string | null;
  fullName: string;
  email: string | null;
  position: string | null;
  departmentCode: string | null;
  /** null — роли не приходят из SSO (назначает администратор). */
  roles: Role[] | null;
}

/** Значение claim по пути через точку: "department.code", "realm_access.roles". */
export function getClaim(claims: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((value, key) => (value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined), claims);
}

const asText = (value: unknown): string | null => {
  if (typeof value === 'number') return String(value);
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text || null;
};

/** ИИН: только 12 цифр, иначе считаем, что его нет. */
export function normalizeIin(value: unknown): string | null {
  const digits = asText(value)?.replace(/\D/g, '') ?? '';
  return /^\d{12}$/.test(digits) ? digits : null;
}

export function maskIin(iin: string | null): string | null {
  return iin ? `••••••••${iin.slice(-4)}` : null;
}

export function mapClaims(claims: Record<string, unknown>, settings: OidcSettings): SsoProfile {
  const subject = asText(getClaim(claims, settings.claims.subject));
  if (!subject) throw new Error(`В ответе SSO нет идентификатора пользователя (${settings.claims.subject})`);
  const nameParts = ['family_name', 'given_name', 'middle_name'].map((key) => asText(claims[key])).filter(Boolean);
  const fullName =
    asText(getClaim(claims, settings.claims.name)) ?? (nameParts.length ? nameParts.join(' ') : null) ?? asText(claims.preferred_username) ?? subject;

  let roles: Role[] | null = null;
  if (settings.claims.roles) {
    const raw = getClaim(claims, settings.claims.roles);
    const values = Array.isArray(raw) ? raw.map(asText) : (asText(raw) ?? '').split(/[\s,]+/);
    roles = values
      .filter((value): value is string => !!value)
      .map((value) => settings.roleMap[value] ?? ((ROLES as readonly string[]).includes(value) ? (value as Role) : null))
      .filter((role): role is Role => !!role);
  }

  return {
    subject,
    iin: normalizeIin(getClaim(claims, settings.claims.iin)),
    fullName,
    email: asText(getClaim(claims, settings.claims.email)),
    position: asText(getClaim(claims, settings.claims.position)),
    departmentCode: asText(getClaim(claims, settings.claims.department)),
    roles,
  };
}

interface UserRow {
  id: string;
  roles: Role[];
  is_active: boolean;
}

/**
 * Находит пользователя по идентификатору SSO (или по ИИН, если его заранее
 * завёл администратор), обновляет ФИО, почту, кафедру и роли. Возвращает id.
 */
export async function syncSsoUser(db: Queryable, profile: SsoProfile, config: Pick<Config, 'adminIins'>): Promise<string> {
  let user = (await db.query<UserRow>('SELECT id, roles, is_active FROM users WHERE sso_subject = $1', [profile.subject])).rows[0];
  if (!user && profile.iin) {
    // ИИН подтверждён SSO: так находим заранее заведённых администратором пользователей,
    // а также тех, у кого в SSO сменился внутренний идентификатор.
    user = (await db.query<UserRow>('SELECT id, roles, is_active FROM users WHERE iin = $1', [profile.iin])).rows[0];
  }
  if (user && !user.is_active) throw forbidden('Учётная запись отключена. Обратитесь к администратору.');

  let department: { id: string; institute_id: string } | undefined;
  if (profile.departmentCode) {
    department = (await db.query<{ id: string; institute_id: string }>('SELECT id, institute_id FROM departments WHERE code = $1', [profile.departmentCode])).rows[0];
  }

  const roles = new Set<Role>(profile.roles ?? user?.roles ?? ['teacher']);
  roles.add('teacher');
  if (profile.iin && config.adminIins.includes(profile.iin)) roles.add('admin');
  const roleList = ROLES.filter((role) => roles.has(role));

  if (user) {
    await db.query(
      `UPDATE users
          SET sso_subject = $2,
              iin = COALESCE((SELECT $3::text WHERE NOT EXISTS (SELECT 1 FROM users other WHERE other.iin = $3 AND other.id <> $1)), iin),
              full_name = COALESCE(teacher_profile->>'fullName', $4),
              email = COALESCE(teacher_profile->>'email', $5, email),
              position = COALESCE(teacher_profile->>'position', $6, position),
              department_id = COALESCE($7, department_id),
              institute_id = COALESCE($8, institute_id),
              roles = $9,
              last_login_at = now()
        WHERE id = $1`,
      [user.id, profile.subject, profile.iin, profile.fullName, profile.email, profile.position, department?.id ?? null, department?.institute_id ?? null, roleList],
    );
  } else {
    user = (
      await db.query<UserRow>(
        `INSERT INTO users (sso_subject, iin, full_name, email, position, department_id, institute_id, roles, last_login_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
         RETURNING id, roles, is_active`,
        [profile.subject, profile.iin, profile.fullName, profile.email, profile.position, department?.id ?? null, department?.institute_id ?? null, roleList],
      )
    ).rows[0];
  }
  await audit(db, user.id, 'auth.login', 'user', user.id, { departmentCode: profile.departmentCode, roles: roleList });
  return user.id;
}
