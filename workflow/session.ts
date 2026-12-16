// Есть ли сервер с базой и кто вошёл. Без базы (или без сервера) сайт работает как раньше — всё в браузере.
import { useCallback, useEffect, useState } from 'react';
import type { MeResponse } from '../shared/api';
import { api, externalApi, type Health } from './api';

export type Session =
  | { status: 'checking' }
  | { status: 'local' }
  | { status: 'anonymous'; health: Health; expired?: boolean }
  | { status: 'ready'; health: Health; me: MeResponse };

export interface WorkflowSession {
  session: Session;
  refresh(): Promise<void>;
  logout(): Promise<void>;
  // Сервер ответил 401: сессия закончилась (правки остаются в браузере до повторного входа).
  expired(): void;
}

export function useWorkflowSession(): WorkflowSession {
  const [session, setSession] = useState<Session>({ status: 'checking' });

  const refresh = useCallback(async () => {
    let health: Health;
    try {
      health = await api.health();
    } catch {
      // Сервер недоступен (например, сайт открыт без него): прежний режим без входа.
      setSession({ status: 'local' });
      return;
    }
    if (!health.database) {
      setSession({ status: 'local' });
      return;
    }
    if (health.authenticated === false) {
      setSession({ status: 'anonymous', health });
      return;
    }
    try {
      setSession({ status: 'ready', health, me: await api.me() });
    } catch {
      // 401 — не вошёл; другая ошибка — тоже показываем вход, оттуда можно повторить.
      setSession({ status: 'anonymous', health });
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const update = () => { void refresh(); };
    window.addEventListener('syllabus:session', update);
    return () => window.removeEventListener('syllabus:session', update);
  }, [refresh]);

  const logout = useCallback(async () => {
    const result = await api.logout().catch(() => ({ redirectUrl: null }));
    if (result.redirectUrl) location.href = result.redirectUrl;
    else await refresh();
  }, [refresh]);

  const expired = useCallback(() => {
    setSession(current => (current.status === 'ready' ? { status: 'anonymous', health: current.health, expired: true } : current));
  }, []);

  return { session, refresh, logout, expired };
}

export function signIn() {
  if (externalApi) {
    window.dispatchEvent(new Event('syllabus:login'));
    return;
  }
  location.href = api.loginUrl(location.pathname + location.search + location.hash);
}

export const isReviewer = (me: MeResponse) => me.user.roles.some(role => role !== 'teacher');
