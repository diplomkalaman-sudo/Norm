// Клиент API сервера (server/). Типы общие с сервером (shared/api.ts), импортируются только как типы —
// zod в сборку сайта не попадает.
import type { z } from 'zod';
import { saveSessionToken, sessionHeaders } from './authToken';
import type {
  approveBodySchema,
  copySyllabusSchema,
  createSyllabusSchema,
  Department,
  Discipline,
  EditorState,
  MeResponse,
  Program,
  saveEditorSchema,
  SyllabusDetail,
  SyllabusEvent,
  syllabusListQuerySchema,
  SyllabusSummary,
} from '../shared/api';

const API = import.meta.env.VITE_API_URL ?? '';
export const externalApi = !!API && new URL(API, location.href).origin !== location.origin;

export type CreateBody = z.input<typeof createSyllabusSchema>;
export type ApproveBody = z.input<typeof approveBodySchema>;
export type CopyBody = z.input<typeof copySyllabusSchema>;
export type SaveEditorBody = z.input<typeof saveEditorSchema>;
export type ListQuery = Partial<z.input<typeof syllabusListQuerySchema>>;

export interface Health {
  ok: boolean;
  database?: boolean;
  authMode?: 'oidc' | 'dev' | null;
  authenticated?: boolean;
  provider?: string;
  keyConfigured?: boolean;
  pdf?: boolean;
}

export interface EditorData { version: number; state: EditorState | null; hasBase: boolean }
export interface VersionInfo { revision: number; reason: string; createdBy: { id: string; fullName: string } | null; createdAt: string; hasDocument: boolean }
export interface Page<T> { items: T[]; total: number; limit: number; offset: number }

// Ошибка API: code — стабильный код с сервера (VERSION_CONFLICT, NOT_EDITABLE…), NETWORK — нет связи.
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: unknown) {
    super(message);
  }
}

// Большие тела (страницы редактора) сжимаются: HTML ужимается примерно в десять раз.
async function encode(body: unknown): Promise<{ body: BodyInit; headers: Record<string, string> }> {
  const text = JSON.stringify(body);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (text.length < 32_768 || typeof CompressionStream === 'undefined') return { body: text, headers };
  try {
    const packed = await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
    return { body: packed, headers: { ...headers, 'Content-Encoding': 'gzip' } };
  } catch {
    return { body: text, headers };
  }
}

async function call(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  let response: Response;
  try {
    const encoded = body === undefined ? null : await encode(body);
    response = await fetch(API + path, {
      method,
      credentials: 'same-origin',
      headers: { ...encoded?.headers, ...sessionHeaders() },
      body: encoded?.body,
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(0, 'NETWORK', '');
  }
  if (response.ok) return response;
  const data = await response.json().catch(() => null) as { error?: unknown } | null;
  const error = data?.error;
  if (error && typeof error === 'object') {
    const { code, message, details } = error as { code?: string; message?: string; details?: unknown };
    throw new ApiError(response.status, code || `HTTP_${response.status}`, message || '', details);
  }
  throw new ApiError(response.status, `HTTP_${response.status}`, typeof error === 'string' ? error : '');
}

const json = async <T>(method: string, path: string, body?: unknown, signal?: AbortSignal) => (await call(method, path, body, signal)).json() as Promise<T>;

function query(params: Record<string, string | number | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== '') search.set(key, String(value));
  const text = search.toString();
  return text ? '?' + text : '';
}

export const api = {
  mailStatus: () => json<{ enabled: boolean; sender: string | null; recipients: string[] }>('GET', '/api/mail/status'),
  emailSyllabus: (id: string, body: { requestId: string; confirmed: true; docx?: string }) => json<import('../shared/mail').MailReceipt>('POST', `/api/syllabi/${id}/email`, body),
  health: () => json<Health>('GET', '/api/health'),
  me: () => json<MeResponse>('GET', '/api/auth/me'),
  logout: async () => {
    try { return await json<{ redirectUrl: string | null }>('POST', '/api/auth/logout'); }
    finally { saveSessionToken(null); }
  },
  devUsers: (signal?: AbortSignal) => json<MeResponse['user'][]>('GET', '/api/auth/dev-users', undefined, signal),
  devLogin: (userId: string) => json<MeResponse & { sessionToken: string }>('POST', '/api/auth/dev-login', { userId, tokenMode: true }),
  accountLogin: (username: string, password: string) => json<MeResponse & { sessionToken: string; username: string }>('POST', '/api/auth/account-login', { username, password, tokenMode: true }),
  loginUrl: (returnTo: string) => `${API}/api/auth/login${query({ returnTo })}`,

  list: (params: ListQuery, signal?: AbortSignal) => json<Page<SyllabusSummary>>('GET', '/api/syllabi' + query(params as Record<string, string | number | undefined>), undefined, signal),
  summary: () => json<{ mine: Record<'draft' | 'in_review' | 'returned' | 'approved', number>; reviewQueue: number }>('GET', '/api/syllabi/summary'),
  get: (id: string, signal?: AbortSignal) => json<SyllabusDetail>('GET', `/api/syllabi/${id}`, undefined, signal),
  create: (body: CreateBody) => json<SyllabusDetail>('POST', '/api/syllabi', body),
  saveProfile: (body: { fullName: string; position: string; email: string }) => json<MeResponse['user']>('PATCH', '/api/users/me/profile', body),
  update: (id: string, body: { version: number; content: SyllabusDetail['content'] }) => json<SyllabusDetail>('PUT', `/api/syllabi/${id}`, body),
  remove: (id: string) => call('DELETE', `/api/syllabi/${id}`).then(() => undefined),

  editor: (id: string, signal?: AbortSignal) => json<EditorData>('GET', `/api/syllabi/${id}/editor`, undefined, signal),
  async base(id: string, signal?: AbortSignal): Promise<ArrayBuffer | null> {
    try {
      return await (await call('GET', `/api/syllabi/${id}/editor/base.docx`, undefined, signal)).arrayBuffer();
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  },
  // Word на сервере: утверждённый (зафиксированный) или отправленный на согласование, с подписями на этот момент.
  document: async (id: string, signal?: AbortSignal) => (await call('GET', `/api/syllabi/${id}/document.docx`, undefined, signal)).arrayBuffer(),
  saveEditor: (id: string, body: SaveEditorBody) => json<{ version: number; hasBase: boolean; updatedAt: string }>('PUT', `/api/syllabi/${id}/editor`, body),

  submit: (id: string, body: { comment?: string; docx?: string }) => json<SyllabusDetail>('POST', `/api/syllabi/${id}/submit`, body),
  approve: (id: string, body: ApproveBody) => json<SyllabusDetail>('POST', `/api/syllabi/${id}/approve`, body),
  return: (id: string, comment: string) => json<SyllabusDetail>('POST', `/api/syllabi/${id}/return`, { comment }),
  withdraw: (id: string) => json<SyllabusDetail>('POST', `/api/syllabi/${id}/withdraw`, {}),
  copy: (id: string, body: CopyBody) => json<SyllabusDetail>('POST', `/api/syllabi/${id}/copy`, body),
  events: (id: string) => json<SyllabusEvent[]>('GET', `/api/syllabi/${id}/events`),
  versions: (id: string) => json<VersionInfo[]>('GET', `/api/syllabi/${id}/versions`),
  comment: (id: string, text: string) => json<SyllabusEvent>('POST', `/api/syllabi/${id}/comments`, { text }),

  disciplines: (q: string, signal?: AbortSignal) => json<{ items: Discipline[]; total: number }>('GET', '/api/disciplines' + query({ q, limit: 20 }), undefined, signal),
  programs: (q: string, signal?: AbortSignal) => json<{ items: Program[]; total: number }>('GET', '/api/programs' + query({ q, limit: 20 }), undefined, signal),
  departments: (q: string, signal?: AbortSignal) => json<{ items: Department[]; total: number }>('GET', '/api/departments' + query({ q, limit: 50 }), undefined, signal),

  documentUrl: (id: string, format: 'docx' | 'pdf' = 'docx') => `${API}/api/syllabi/${id}/document.${format}`,
  versionDocumentUrl: (id: string, revision: number) => `${API}/api/syllabi/${id}/versions/${revision}/document.docx`,
};

// Скачивание файла с сервера: имя берётся из Content-Disposition, ошибка — ApiError с текстом сервера.
export async function download(url: string, fallbackName: string) {
  const response = await call('GET', url.startsWith(API) ? url.slice(API.length) : url);
  const disposition = response.headers.get('content-disposition') ?? '';
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  const plain = /filename="([^"]+)"/i.exec(disposition)?.[1];
  let name = fallbackName;
  try { name = encoded ? decodeURIComponent(encoded) : plain || fallbackName; } catch { name = plain || fallbackName; }
  const link = URL.createObjectURL(await response.blob());
  Object.assign(document.createElement('a'), { href: link, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(link), 1000);
}

export function toBase64(data: Blob | ArrayBuffer): Promise<string> {
  const blob = data instanceof Blob ? data : new Blob([data]);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
