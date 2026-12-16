// Силлабус с сервера: редактирование, автосохранение и отправка PDF.
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { MeResponse, SyllabusDetail } from '../shared/api';
import Syllabus, { type SyllabusControl } from '../syllabus/App';
import type { Language } from '../syllabus/config';
import { api, ApiError, download, type Health } from './api';
import { errorText, formatDate, workflowLabels } from './labels';
import { navigate } from './router';
import { openServerDocument, openSubmittedDocument, type OpenedDocument, type SyncState } from './serverStore';
import { signIn } from './session';
import { openDraft } from './DirectEditor';
import { withTeacherProfile } from '../shared/teacher-profile';
import { registerProfileEditor } from './profileSync';
import SendMailDialog from './SendMailDialog';


const fileName = (detail: SyllabusDetail) => `syllabus-${detail.disciplineCode || 'document'}-${detail.language}.docx`;

export default function DocumentView({ id, me, health, language, onDocumentLanguage, documentLanguageAction, active, onExpired }: {
  id: string;
  me: MeResponse;
  health: Health;
  language: Language;
  onDocumentLanguage(language: Language): void;
  documentLanguageAction: RefObject<((language: Language) => void) | null>;
  active: boolean;
  onExpired: () => void;
}) {
  const text = workflowLabels[language];
  const [detail, setDetail] = useState<SyllabusDetail | null>(null);
  const [opened, setOpened] = useState<OpenedDocument | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [reload, setReload] = useState(0);
  const [sync, setSync] = useState<SyncState>({ kind: 'saved', at: null });
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; message: string } | null>(null);
  const [mailOpen, setMailOpen] = useState(false);
  const [mismatch, setMismatch] = useState(false);
  const control = useRef<SyllabusControl | null>(null);
  const checked = useRef(false);
  const leaving = useRef(false);
  const switching = useRef(false);
  const switchAction = useRef<(language: Language) => void>(() => {});
  useEffect(() => {
    if (!active) return;
    documentLanguageAction.current = next => switchAction.current(next);
    return () => { documentLanguageAction.current = null; };
  }, [active, documentLanguageAction]);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError(null);
    setNotice(null);
    setMailOpen(false);
    (async () => {
      const next = await api.get(id, controller.signal);
      const editable = next.allowedActions.includes('edit');
      const author = editable && next.owner.id === me.user.id ? (await api.me()).user : me.user;
      const content = editable && next.owner.id === me.user.id ? withTeacherProfile(next.content, {
        fullName: author.fullName, position: author.position || '', email: author.email || '',
      }) : next.content;
      // Пока автор может править — открываем его черновик; на согласовании и после — сам отправленный Word с подписями.
      const result = next.format !== 'editor' ? null
        : !editable && (next.hasReviewDocument || next.hasApprovedDocument) ? await openSubmittedDocument(id, next.language, controller.signal)
        : await openServerDocument(id, next.language, editable, {
          ...content,
        }, controller.signal);
      if (controller.signal.aborted) return;
      // Согласующий и автор документа на согласовании скачивают Word с сервера — с подписями на этот момент.
      if (result?.store.readOnly && (next.hasReviewDocument || next.hasApprovedDocument)) {
        result.store.downloadWord = () => download(api.documentUrl(id), fileName(next));
      }
      checked.current = false;
      setMismatch(false);
      setDetail(next);
      onDocumentLanguage(next.language);
      setOpened(result);
    })().catch(cause => {
      if (controller.signal.aborted) return;
      if (cause instanceof ApiError && cause.status === 401) onExpired();
      else setLoadError(cause);
    });
    return () => controller.abort();
  }, [id, reload, onExpired, me.user.fullName, me.user.position, me.user.email]);

  useEffect(() => {
    if (!opened || opened.store.readOnly) return;
    return registerProfileEditor(id, async () => { control.current?.save(); await opened.store.flush(); });
  }, [id, opened]);

  useEffect(() => {
    if (!opened) return;
    const store = opened.store;
    const unsubscribe = store.subscribe(setSync);
    // Правки ещё не дошли до сервера — браузер переспросит перед закрытием вкладки.
    function warn(event: BeforeUnloadEvent) {
      if (leaving.current || !store.dirty) return;
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', warn);
    return () => {
      unsubscribe();
      window.removeEventListener('beforeunload', warn);
      store.close();
    };
  }, [opened]);


  // Первое открытие: сохранённые правки должны лечь на основу. Если нет — их сделала другая версия редактора.
  const onOpened = useCallback(() => {
    if (checked.current || !opened) return;
    checked.current = true;
    const expected = opened.store.initialSignature;
    const actual = control.current?.signature();
    if (!expected || !actual || expected === actual) {
      opened.store.adopt(control.current?.snapshot() ?? null);
      return;
    }
    if (opened.store.readOnly) setMismatch(true);
    else opened.store.hold();
  }, [opened]);


  if (loadError) {
    return <div className="wf-page"><div className="wf-message card" role="alert">
      <p>{loadError instanceof ApiError && loadError.status === 404 ? text.notFound : errorText(loadError, language)}</p>
      <div className="wf-actions">
        <button className="button" type="button" onClick={() => navigate('#syllabus')}>{text.back}</button>
        <button className="button" type="button" onClick={() => setReload(value => value + 1)}>{text.retry}</button>
      </div>
    </div></div>;
  }
  if (!detail) return <div className="wf-page"><p className="wf-empty" role="status">{text.loading}</p></div>;

  const store = opened?.store ?? null;
  const can = (action: string) => detail.allowedActions.includes(action as never);
  const owner = detail.owner.id === me.user.id;
  const serverDocument = detail.hasApprovedDocument || detail.hasReviewDocument;

  async function action(run: () => Promise<unknown>) {
    setNotice(null);
    try {
      await run();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onExpired();
      setNotice({ kind: 'error', message: errorText(cause, language) });
    }
  }

  switchAction.current = next => {
    if (next === detail.language || switching.current) return;
    switching.current = true;
    void action(async () => {
      if (store && !store.readOnly) {
        control.current?.save();
        await store.flush();
      }
      const target = await openDraft(me.user.id, next, detail);
      navigate(`#syllabus/${target}`);
    }).finally(() => { switching.current = false; });
  };

  // В редакторе уже открыта основа без старых правок: с этого состояния и продолжаем.
  const startOver = () => {
    if (store && window.confirm(text.startOverConfirm)) store.release();
  };

  function syncLine() {
    if (!store || store.readOnly) return null;
    switch (sync.kind) {
      case 'saved': return <span className="wf-sync is-ok" role="status">{text.saved}{sync.at ? ' · ' + formatDate(sync.at, language, true) : ''}</span>;
      case 'pending': return <span className="wf-sync" role="status">{text.pending}</span>;
      case 'saving': return <span className="wf-sync" role="status">{text.saving}</span>;
      default: return null;
    }
  }

  function syncBanner() {
    if (!store) return null;
    switch (sync.kind) {
      case 'offline':
        return <div className="wf-banner is-warning" role="status">{text.offline}<button className="button" type="button" onClick={() => store.retry()}>{text.retry}</button></div>;
      case 'unauthorized':
        return <div className="wf-banner is-warning" role="alert">{text.sessionExpired}
          <button className="button" type="button" onClick={() => { leaving.current = true; signIn(); }}>{text.signIn}</button></div>;
      case 'conflict':
        return <div className="wf-banner is-error" role="alert">{text.conflict}
          <span className="wf-banner-actions">
            <button className="button" type="button" onClick={() => { leaving.current = true; location.reload(); }}>{text.reload}</button>
            {sync.serverVersion !== null && <button className="button" type="button" onClick={() => { if (window.confirm(text.overwriteConfirm)) store.overwrite(); }}>{text.overwrite}</button>}
          </span></div>;
      case 'locked':
        return <div className="wf-banner is-error" role="alert">{text.locked}
          <button className="button" type="button" onClick={() => { leaving.current = true; location.reload(); }}>{text.reload}</button></div>;
      case 'orphaned':
        return <div className="wf-banner is-error" role="alert">{text.orphaned}
          <button className="button" type="button" onClick={startOver}>{text.startOver}</button></div>;
      case 'error':
        return <div className="wf-banner is-error" role="alert">{text.saveFailed}: {errorText(sync.error, language)}</div>;
      default:
        return null;
    }
  }

  const downloadServer = (format: 'docx' | 'pdf') => action(() => download(api.documentUrl(detail.id, format), fileName(detail).replace(/\.docx$/, '.' + format)));

  return <div className="wf-document">
    <div className="wf-bar">
      <div className="wf-bar-title">
        <div className="wf-bar-meta">
          <span>{{ru:'Документ',kk:'Құжат',en:'Document'}[language]}</span>
          {sync.kind !== 'saved' && syncLine()}
        </div>
      </div>
      <div className="wf-bar-actions">
        {can('edit') && store && <div id="syllabus-ai-actions" className="wf-ai-action" />}
        <button className="button" type="button" onClick={() => navigate('#syllabus')}>{language === 'en' ? 'Back' : language === 'kk' ? 'Артқа' : 'Назад'}</button>
        {serverDocument && <button className="button" type="button" onClick={() => downloadServer('docx')}>{text.download}</button>}
      </div>
    </div>

    {notice && <div className={`wf-banner is-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>{notice.message}<button className="button" type="button" onClick={() => setNotice(null)}>{text.close}</button></div>}
    {syncBanner()}
    {mismatch && <div className="wf-banner is-warning" role="alert">{text.orphaned}</div>}

    {detail.format === 'editor' && store
      ? <Syllabus key={detail.id} language={detail.language} interfaceLanguage={language} active={active} store={store} control={control} onOpened={onOpened} onSend={owner ? () => setMailOpen(true) : undefined} />
      : <div className="wf-page"><div className="wf-message card">
        <p>{text.formNote}</p>
        <div className="wf-actions">
          <button className="button primary" type="button" onClick={() => downloadServer('docx')}>{text.download}</button>
          {health.pdf && <button className="button" type="button" onClick={() => downloadServer('pdf')}>{text.downloadPdf}</button>}
          {owner && <button className="button" type="button" onClick={() => setMailOpen(true)}>{{ ru: 'Отправить', kk: 'Жіберу', en: 'Send' }[language]}</button>}
        </div>
      </div></div>}

    {mailOpen && <SendMailDialog key={`mail:${detail.id}`} detail={detail} language={language} store={store} control={control} onClose={() => setMailOpen(false)} onSent={message => { setMailOpen(false); setNotice({ kind: 'ok', message }); }} />}
  </div>;
}
