// Документ редактора, который хранится на сервере. Редактор (syllabus/) работает с ним как с обычным
// хранилищем, а здесь правки отправляются на сервер: с паузой после набора, по одной за раз, с повтором при обрыве связи.
//
// Пока правки не дошли до сервера, они лежат в этом браузере (localStorage, основа — в IndexedDB):
// если вкладку закрыли или пропала связь, при следующем открытии они подхватятся и отправятся.
import { clearBase, loadBase, saveBase } from '../syllabus/baseStore';
import { fetchTemplate } from '../syllabus/document';
import type { Language } from '../syllabus/config';
import type { DocumentStore, Draft } from '../syllabus/store';
import type { SyllabusContent } from '../shared/syllabus';
import { api, ApiError, toBase64, type SaveEditorBody } from './api';
import { mediaIndex, packDraft, unpackDraft, type MediaIndex } from './media';

export type SyncState =
  | { kind: 'saved'; at: string | null }
  | { kind: 'pending' }
  | { kind: 'saving' }
  | { kind: 'offline' }
  | { kind: 'unauthorized' }
  | { kind: 'conflict'; serverVersion: number | null }
  | { kind: 'locked' }
  | { kind: 'orphaned' }
  | { kind: 'error'; error: ApiError };

const PAUSE = 1500;
const MAX_WAIT = 10_000;
const CACHE = 'syllabus-doc-';

interface Cache { version: number; draft: Draft | null; draftChanged: boolean; baseChanged: boolean; hasBase: boolean }

function readCache(id: string): Cache | null {
  try {
    const value = JSON.parse(localStorage.getItem(CACHE + id) || 'null');
    return value && typeof value.version === 'number' ? value : null;
  } catch {
    return null;
  }
}

function writeCache(id: string, cache: Cache) {
  const text = JSON.stringify(cache);
  try {
    localStorage.setItem(CACHE + id, text);
  } catch {
    // Место кончилось: убираем копии других документов (они уже на сервере или устарели) и пробуем ещё раз.
    try {
      for (const key of Object.keys(localStorage)) if (key.startsWith(CACHE) && key !== CACHE + id) localStorage.removeItem(key);
      localStorage.setItem(CACHE + id, text);
    } catch { /* Без локальной копии правки всё равно уходят на сервер. */ }
  }
}

function dropCache(id: string) {
  try { localStorage.removeItem(CACHE + id); } catch { /* Нечего удалять. */ }
}

const baseKey = (id: string) => 'doc:' + id;

export interface OpenedDocument {
  store: ServerDocument;
  // Правки из этого браузера, которые не успели дойти до сервера, и они будут отправлены.
  restored: boolean;
}

// Загружает документ с сервера и, если есть, неотправленные правки из этого браузера.
export async function openServerDocument(id: string, language: Language, editable: boolean, content: SyllabusContent, signal?: AbortSignal): Promise<OpenedDocument> {
  const editor = await api.editor(id, signal);
  let base = editor.hasBase ? await api.base(id, signal) : null;
  let draft: Draft | null = editor.state;
  let restored = false;
  const cache = editable ? readCache(id) : null;
  let draftChanged = false;
  let baseChanged = false;
  if (cache && cache.version === editor.version && (cache.draftChanged || cache.baseChanged)) {
    // Правки сделаны поверх текущей версии сервера и не отправлены — продолжаем с них.
    if (cache.baseChanged) {
      const stashed = cache.hasBase ? await loadBase(baseKey(id)) : null;
      if (!cache.hasBase || stashed) {
        base = stashed;
        baseChanged = true;
      }
    }
    if (cache.draftChanged && (!cache.baseChanged || baseChanged)) {
      draft = cache.draft;
      draftChanged = true;
    }
    restored = draftChanged || baseChanged;
  } else if (cache) {
    // Сервер ушёл вперёд (правки сохранились или документ изменили в другом месте) — копия больше не нужна.
    dropCache(id);
    void clearBase(baseKey(id));
  }
  // Картинки основы хранятся ссылками — подставляем их обратно.
  const index = await mediaIndex(base);
  draft = unpackDraft(draft, index);
  const store = new ServerDocument(id, language, { version: editor.version, base, draft, readOnly: !editable, index }, content);
  if (restored) store.resume(draftChanged, baseChanged);
  return { store, restored };
}

// Документ на согласовании или утверждённый: показываем сам Word с сервера — ровно то, что согласуют,
// вместе с уже поставленными подписями. Только просмотр.
export async function openSubmittedDocument(id: string, language: Language, signal?: AbortSignal): Promise<OpenedDocument> {
  const docx = await api.document(id, signal);
  return { store: new ServerDocument(id, language, { version: 0, base: docx, draft: null, readOnly: true, index: null }), restored: false };
}

export class ServerDocument implements DocumentStore {
  readonly readOnly: boolean;
  readonly pinnedBase = true;
  // Подпись черновика, с которым документ открыли с сервера (для проверки, что правки легли на основу).
  readonly initialSignature: string | null;
  state: SyncState = { kind: 'saved', at: null };
  downloadWord?: () => Promise<void>;

  private version: number;
  private base: ArrayBuffer | null;
  private draft: Draft | null;
  private draftChanged = false;
  private baseChanged = false;
  private timer = 0;
  private firstChange = 0;
  private running: Promise<void> | null = null;
  // stopped — отправка остановлена (конфликт, ошибка); правки ещё запоминаются, например для «Сохранить мою версию».
  // frozen — правки больше не принимаются: документ отправлен, заблокирован или правки не легли на основу.
  private stopped = false;
  private frozen = false;
  private retries = 0;
  private listeners = new Set<(state: SyncState) => void>();
  // Смена основы (ИИ, «чистый шаблон») асинхронна: редактор и отправка ждут её завершения.
  private baseReady: Promise<void> = Promise.resolve();
  // Картинки текущей основы: в сохраняемых страницах они заменяются ссылками (см. media.ts).
  private index: MediaIndex | null;

  constructor(
    readonly id: string,
    private readonly language: Language,
    init: { version: number; base: ArrayBuffer | null; draft: Draft | null; readOnly: boolean; index: MediaIndex | null },
    readonly initialContent?: SyllabusContent,
  ) {
    this.version = init.version;
    this.base = init.base;
    this.draft = init.draft;
    this.readOnly = init.readOnly;
    this.index = init.index;
    this.initialSignature = init.draft?.signature ?? null;
  }

  // ---------- DocumentStore (вызывает редактор) ----------

  loadBase() {
    return this.baseReady.then(() => this.base);
  }

  saveBase(buffer: ArrayBuffer | null) {
    if (this.readOnly || this.frozen) return Promise.resolve();
    if (buffer) this.base = buffer;
    this.baseReady = this.baseReady.then(async () => {
      // «Чистый шаблон» тоже закрепляется за документом: обновление шаблона на сайте его не изменит.
      if (!buffer) this.base = await fetchTemplate(this.language).catch(() => null);
      this.index = await mediaIndex(this.base);
      this.baseChanged = true;
      if (this.base) await saveBase(baseKey(this.id), this.base);
      else await clearBase(baseKey(this.id));
      this.changed();
    });
    return this.baseReady;
  }

  loadDraft() {
    return this.draft;
  }

  saveDraft(draft: Draft) {
    if (this.readOnly || this.frozen) return;
    if (this.draft && this.draft.signature === draft.signature && sameDraft(this.draft, draft)) return;
    this.draft = draft;
    this.draftChanged = true;
    this.changed();
  }

  discardDraft() {
    if (this.readOnly || this.frozen) return;
    this.draft = null;
    this.draftChanged = true;
    this.changed();
  }

  // ---------- Синхронизация ----------

  subscribe(listener: (state: SyncState) => void) {
    this.listeners.add(listener);
    listener(this.state);
    return () => { this.listeners.delete(listener); };
  }

  get currentVersion() {
    return this.version;
  }

  // Версия изменилась из-за другого действия этого же окна (например, переименования).
  setVersion(version: number) {
    this.version = version;
  }

  get dirty() {
    return this.draftChanged || this.baseChanged;
  }

  // Редактор открыл документ: его вид в редакторе (с разметкой полей) — точка отсчёта.
  // Иначе первое же действие без правки (клик, переход по разделам) отправило бы «изменения».
  adopt(draft: Draft | null) {
    if (this.readOnly || this.dirty || !draft || (this.draft && this.draft.signature !== draft.signature)) return;
    this.draft = draft;
  }

  // Неотправленные правки из этого браузера: отправить, как только редактор откроется.
  resume(draftChanged: boolean, baseChanged: boolean) {
    this.draftChanged = draftChanged;
    this.baseChanged = baseChanged;
    this.setState({ kind: 'pending' });
    this.schedule(PAUSE);
  }

  // Правки не легли на основу (документ сохранён другой версией редактора): ничего не отправляем, чтобы не затереть их.
  hold() {
    this.freeze();
    this.setState({ kind: 'orphaned' });
  }

  // «Начать заново»: после подтверждения пользователя сохранённые правки заменяются документом с основы.
  release() {
    this.stopped = false;
    this.frozen = false;
    this.draft = null;
    this.draftChanged = true;
    this.setState({ kind: 'pending' });
    this.changed();
  }

  // Дождаться, пока все правки окажутся на сервере. Ошибка — если сохранить не удалось.
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    for (let attempt = 0; attempt < 3; attempt++) {
      if (this.running) await this.running;
      if (!this.dirty) return;
      if (this.stopped) break;
      await this.run();
    }
    if (this.state.kind === 'error') throw this.state.error;
    if (this.dirty || this.stopped) {
      const codes: Partial<Record<SyncState['kind'], string>> = { offline: 'NETWORK', unauthorized: 'UNAUTHORIZED', conflict: 'VERSION_CONFLICT', locked: 'NOT_EDITABLE' };
      throw new ApiError(0, codes[this.state.kind] ?? 'SAVE_FAILED', '');
    }
  }

  // Документ отправлен на согласование: этот экземпляр больше ничего не сохраняет (дальше — только просмотр).
  seal() {
    this.freeze();
  }

  private freeze() {
    this.stopped = true;
    this.frozen = true;
    clearTimeout(this.timer);
    this.draftChanged = false;
    this.baseChanged = false;
    dropCache(this.id);
  }

  // Конфликт версий: пользователь решил оставить документ из этого окна. Отправляем его целиком
  // (вместе с основой, чтобы правки и основа на сервере снова совпадали).
  overwrite() {
    if (this.state.kind !== 'conflict' || this.state.serverVersion === null) return;
    this.version = this.state.serverVersion;
    this.stopped = false;
    this.draftChanged = true;
    this.baseChanged = !!this.base;
    this.retries = 0;
    this.setState({ kind: 'pending' });
    this.schedule(0);
  }

  // Повторить после входа в систему или по кнопке.
  retry() {
    if (this.stopped) return;
    this.retries = 0;
    this.schedule(0);
  }

  // Копия неотправленного в этом браузере (картинки основы — ссылками, чтобы уместиться в localStorage).
  private keepLocally() {
    writeCache(this.id, { version: this.version, draft: packDraft(this.draft, this.index), draftChanged: this.draftChanged, baseChanged: this.baseChanged, hasBase: !!this.base });
  }

  private changed() {
    if (!this.firstChange) this.firstChange = Date.now();
    this.keepLocally();
    if (this.state.kind === 'saved') this.setState({ kind: 'pending' });
    // Пауза после последней правки, но не дольше MAX_WAIT при непрерывном наборе.
    this.schedule(Math.max(0, Math.min(PAUSE, this.firstChange + MAX_WAIT - Date.now())));
  }

  private schedule(delay: number) {
    if (this.stopped) return;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => { void this.run(); }, delay);
  }

  private run(): Promise<void> {
    if (this.running) return this.running;
    if (!this.dirty || this.stopped) return Promise.resolve();
    this.running = this.send().finally(() => {
      this.running = null;
      if (this.dirty && this.state.kind === 'pending') this.schedule(PAUSE);
    });
    return this.running;
  }

  private async send() {
    await this.baseReady;
    // Флаги снимаются до первого ожидания: правки, сделанные во время отправки, уйдут следующим запросом.
    const sentDraft = this.draftChanged;
    const sentBase = this.baseChanged;
    const draft = this.draft;
    const base = this.base;
    this.draftChanged = false;
    this.baseChanged = false;
    this.firstChange = 0;
    const body: SaveEditorBody = { version: this.version };
    if (sentDraft) body.state = packDraft(draft, this.index);
    this.setState({ kind: 'saving' });
    try {
      if (sentBase) body.base = base ? await toBase64(base) : null;
      const result = await api.saveEditor(this.id, body);
      this.version = result.version;
      this.retries = 0;
      if (this.dirty) {
        // Пока шло сохранение, появились новые правки — они уйдут следующим запросом.
        this.keepLocally();
        this.setState({ kind: 'pending' });
      } else {
        dropCache(this.id);
        if (sentBase) void clearBase(baseKey(this.id));
        this.setState({ kind: 'saved', at: result.updatedAt });
      }
    } catch (error) {
      this.draftChanged ||= sentDraft;
      this.baseChanged ||= sentBase;
      const failure = error instanceof ApiError ? error : new ApiError(0, 'NETWORK', '');
      if (failure.code === 'VERSION_CONFLICT') {
        const current = (failure.details as { currentVersion?: unknown } | undefined)?.currentVersion;
        this.stop({ kind: 'conflict', serverVersion: typeof current === 'number' ? current : null });
      }
      else if (failure.code === 'NOT_EDITABLE' || failure.code === 'FORBIDDEN') {
        // Документ отправили или утвердили в другом окне: здесь его больше не меняем.
        this.freeze();
        this.setState({ kind: 'locked' });
      }
      else if (failure.status === 401) this.setState({ kind: 'unauthorized' });
      else if (failure.status === 0 || failure.status >= 500 || failure.status === 429) {
        // Связь или сервер: повторяем с нарастающей паузой (до минуты).
        this.setState({ kind: 'offline' });
        this.schedule(Math.min(60_000, 2000 * 2 ** this.retries++));
      } else this.stop({ kind: 'error', error: failure });
    }
  }

  private stop(state: SyncState) {
    this.stopped = true;
    clearTimeout(this.timer);
    this.setState(state);
  }

  private setState(state: SyncState) {
    this.state = state;
    for (const listener of this.listeners) listener(state);
  }

  // Документ закрыт: дослать правки в фоне (если вкладку закроют, они останутся в этом браузере).
  close() {
    if (this.dirty && !this.stopped) void this.run();
  }
}

function sameDraft(a: Draft, b: Draft) {
  if (a.pages.length !== b.pages.length) return false;
  for (let index = 0; index < a.pages.length; index++) if (a.pages[index] !== b.pages[index]) return false;
  return true;
}
