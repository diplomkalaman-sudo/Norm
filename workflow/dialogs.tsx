// Окна действий с силлабусом: отправка, согласование, возврат, копия, название, история.
import { useEffect, useState, type FormEvent, type MutableRefObject } from 'react';
import type { SyllabusDetail, SyllabusEvent } from '../shared/api';
import { STAGE_LABELS } from '../shared/domain';
import type { SyllabusControl } from '../syllabus/App';
import type { Language } from '../syllabus/config';
import { api, download, toBase64, type VersionInfo } from './api';
import { defaultYear, yearOptions } from './CreateDialog';
import { academicYear, errorText, formatDate, workflowLabels } from './labels';
import type { ServerDocument } from './serverStore';
import { Field, Modal } from './ui';

interface Base { detail: SyllabusDetail; language: Language; onClose: () => void; onDone: (detail: SyllabusDetail) => void }

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

function useAction(language: Language) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (cause) {
      setError(errorText(cause, language));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

export function SubmitDialog({ detail, language, onClose, onDone, store, control }: Base & { store: ServerDocument; control: MutableRefObject<SyllabusControl | null> }) {
  const text = workflowLabels[language];
  const [comment, setComment] = useState('');
  const { busy, error, run } = useAction(language);
  const issues = control.current?.issues() ?? [];

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      // Сначала сохраняем последние правки, затем собираем Word ровно из того, что в редакторе.
      if (!control.current) throw new Error(text.failed);
      control.current.save();
      await store.flush();
      const docx = await toBase64(await control.current.exportWord());
      const result = await api.submit(detail.id, { comment: comment.trim() || undefined, docx });
      store.seal();
      onDone(result);
    });
  };

  return <Modal title={text.submit} onClose={onClose} actions={<>
    <button className="button" type="button" onClick={onClose}>{text.cancel}</button>
    <button className="button primary" type="submit" form="wf-submit" disabled={busy}>{busy ? text.sending : text.send}</button>
  </>}>
    <form id="wf-submit" className="wf-form" onSubmit={submit}>
      <p className="wf-note">{text.submitText}</p>
      {issues.length > 0 && <div className="wf-warning">
        <p>{text.submitIssues}</p>
        <ul>{issues.map(issue => <li key={issue.code}>{issue.message}</li>)}</ul>
      </div>}
      <Field label={text.comment} hint={text.optional}><textarea rows={3} maxLength={5000} value={comment} onChange={event => setComment(event.target.value)} /></Field>
      {error && <div className="wf-error" role="alert">{error}</div>}
    </form>
  </Modal>;
}

export function ApproveDialog({ detail, language, onClose, onDone }: Base) {
  const text = workflowLabels[language];
  const stage = detail.stage!;
  const final = detail.route[detail.route.length - 1]?.stage === stage;
  const [protocol, setProtocol] = useState('');
  const [date, setDate] = useState(today());
  const [comment, setComment] = useState('');
  const { busy, error, run } = useAction(language);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      onDone(await api.approve(detail.id, {
        comment: comment.trim() || undefined,
        ...(stage === 'department' ? { meetingProtocolNumber: protocol.trim() || undefined, meetingDate: date || undefined } : {}),
      }));
    });
  };

  return <Modal title={`${final ? text.approveFinal : text.approve}: ${STAGE_LABELS[language][stage]}`} onClose={onClose} actions={<>
    <button className="button" type="button" onClick={onClose}>{text.cancel}</button>
    <button className="button primary" type="submit" form="wf-approve" disabled={busy}>{busy ? text.sending : final ? text.approveFinal : text.approve}</button>
  </>}>
    <form id="wf-approve" className="wf-form" onSubmit={submit}>
      <p className="wf-note">{final ? text.approveFinalText : text.approveText}</p>
      {stage === 'department' && <div className="wf-row2">
        <Field label={text.protocolNumber}><input value={protocol} maxLength={30} onChange={event => setProtocol(event.target.value)} autoFocus /></Field>
        <Field label={text.protocolDate}><input type="date" value={date} onChange={event => setDate(event.target.value)} /></Field>
      </div>}
      <Field label={text.comment} hint={text.optional}><textarea rows={3} maxLength={5000} value={comment} onChange={event => setComment(event.target.value)} /></Field>
      {error && <div className="wf-error" role="alert">{error}</div>}
    </form>
  </Modal>;
}

export function ReturnDialog({ detail, language, onClose, onDone }: Base) {
  const text = workflowLabels[language];
  const [comment, setComment] = useState('');
  const [touched, setTouched] = useState(false);
  const { busy, error, run } = useAction(language);
  const short = comment.trim().length < 3;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (short) return;
    void run(async () => onDone(await api.return(detail.id, comment.trim())));
  };

  return <Modal title={text.returnAction} onClose={onClose} actions={<>
    <button className="button" type="button" onClick={onClose}>{text.cancel}</button>
    <button className="button primary" type="submit" form="wf-return" disabled={busy}>{busy ? text.sending : text.returnAction}</button>
  </>}>
    <form id="wf-return" className="wf-form" onSubmit={submit}>
      <p className="wf-note">{text.returnText}</p>
      <Field label={text.returnComment}><textarea rows={5} maxLength={5000} value={comment} onChange={event => setComment(event.target.value)} autoFocus aria-invalid={touched && short} /></Field>
      {touched && short && <div className="wf-error" role="alert">{text.returnMin}</div>}
      {error && <div className="wf-error" role="alert">{error}</div>}
    </form>
  </Modal>;
}

export function CopyDialog({ detail, language, onClose, onDone }: Base) {
  const text = workflowLabels[language];
  const [year, setYear] = useState(detail.academicYearStart ? detail.academicYearStart + 1 : defaultYear());
  const { busy, error, run } = useAction(language);
  const options = [...new Set([...yearOptions(defaultYear()), year])].sort();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => onDone(await api.copy(detail.id, { academicYearStart: year })));
  };

  return <Modal title={text.copy} onClose={onClose} actions={<>
    <button className="button" type="button" onClick={onClose}>{text.cancel}</button>
    <button className="button primary" type="submit" form="wf-copy" disabled={busy}>{busy ? text.creating : text.copySubmit}</button>
  </>}>
    <form id="wf-copy" className="wf-form" onSubmit={submit}>
      <p className="wf-note">{text.copyText}</p>
      <Field label={text.year}>
        <select value={year} onChange={event => setYear(Number(event.target.value))}>
          {options.map(value => <option key={value} value={value}>{academicYear(value)}</option>)}
        </select>
      </Field>
      {error && <div className="wf-error" role="alert">{error}</div>}
    </form>
  </Modal>;
}

export function RenameDialog({ detail, language, onClose, onDone, store }: Base & { store: ServerDocument | null }) {
  const text = workflowLabels[language];
  const [code, setCode] = useState(detail.disciplineCode);
  const [name, setName] = useState(detail.disciplineName);
  const [year, setYear] = useState(detail.academicYearStart ?? defaultYear());
  const { busy, error, run } = useAction(language);
  const options = [...new Set([...yearOptions(defaultYear()), year])].sort();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    void run(async () => {
      // Название меняет версию силлабуса: сначала сохраняем правки редактора, потом берём его версию.
      await store?.flush();
      const updated = await api.update(detail.id, {
        version: store?.currentVersion ?? detail.version,
        content: { ...detail.content, disciplineCode: code.trim(), disciplineName: name.trim(), academicYearStart: year },
      });
      store?.setVersion(updated.version);
      onDone(updated);
    });
  };

  return <Modal title={text.rename} onClose={onClose} actions={<>
    <button className="button" type="button" onClick={onClose}>{text.cancel}</button>
    <button className="button primary" type="submit" form="wf-rename" disabled={busy || !name.trim()}>{text.save}</button>
  </>}>
    <form id="wf-rename" className="wf-form" onSubmit={submit}>
      <div className="wf-row2">
        <Field label={text.code}><input value={code} maxLength={50} onChange={event => setCode(event.target.value)} /></Field>
        <Field label={text.name}><input value={name} maxLength={300} onChange={event => setName(event.target.value)} autoFocus /></Field>
      </div>
      <Field label={text.year}>
        <select value={year} onChange={event => setYear(Number(event.target.value))}>
          {options.map(value => <option key={value} value={value}>{academicYear(value)}</option>)}
        </select>
      </Field>
      {error && <div className="wf-error" role="alert">{error}</div>}
    </form>
  </Modal>;
}

export function eventTitle(event: SyllabusEvent, language: Language) {
  const text = workflowLabels[language];
  const base = text.events[event.action] ?? event.action;
  return event.stage && (event.action === 'approve' || event.action === 'return' || event.action === 'stamp_missing')
    ? `${base}: ${STAGE_LABELS[language][event.stage]}`
    : base;
}

export function HistoryDialog({ detail, language, onClose, events, onComment }: {
  detail: SyllabusDetail;
  language: Language;
  onClose: () => void;
  events: SyllabusEvent[];
  onComment: (event: SyllabusEvent) => void;
}) {
  const text = workflowLabels[language];
  const [versions, setVersions] = useState<VersionInfo[]>([]);
  const [comment, setComment] = useState('');
  const { busy, error, run } = useAction(language);
  const [downloadError, setDownloadError] = useState('');

  useEffect(() => { api.versions(detail.id).then(setVersions).catch(() => setVersions([])); }, [detail.id]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!comment.trim()) return;
    void run(async () => {
      onComment(await api.comment(detail.id, comment.trim()));
      setComment('');
    });
  };

  return <Modal title={text.historyTitle} onClose={onClose} wide actions={<button className="button" type="button" onClick={onClose}>{text.close}</button>}>
    <div className="wf-history">
      <ol className="wf-events">
        {[...events].reverse().map(event => <li key={event.id} className={'is-' + event.action}>
          <div className="wf-event-head"><b>{eventTitle(event, language)}</b><span>{event.actor?.fullName}</span><time dateTime={event.createdAt}>{formatDate(event.createdAt, language, true)}</time></div>
          {event.comment && <p>{event.comment}</p>}
        </li>)}
        {!events.length && <li>{text.noEvents}</li>}
      </ol>
      {detail.allowedActions.includes('comment') && <CommentForm busy={busy} error={error} comment={comment} setComment={setComment} submit={submit} language={language} />}
      {versions.length > 0 && <>
        <h3>{text.versionsTitle}</h3>
        <ul className="wf-versions">
          {versions.map(version => <li key={version.revision}>
            <span>{version.revision}. {text.versionReason[version.reason] ?? version.reason} · {formatDate(version.createdAt, language, true)}{version.createdBy ? ' · ' + version.createdBy.fullName : ''}</span>
            {version.hasDocument && <button className="wf-link" type="button"
              onClick={() => download(api.versionDocumentUrl(detail.id, version.revision), `syllabus-v${version.revision}.docx`).catch(cause => setDownloadError(errorText(cause, language)))}>Word</button>}
          </li>)}
        </ul>
        {downloadError && <div className="wf-error" role="alert">{downloadError}</div>}
      </>}
    </div>
  </Modal>;
}

function CommentForm({ busy, error, comment, setComment, submit, language }: { busy: boolean; error: string; comment: string; setComment: (value: string) => void; submit: (event: FormEvent) => void; language: Language }) {
  const text = workflowLabels[language];
  return <form className="wf-comment" onSubmit={submit}>
    <textarea rows={2} maxLength={5000} value={comment} placeholder={text.addComment} aria-label={text.addComment} onChange={event => setComment(event.target.value)} />
    <button className="button" type="submit" disabled={busy || !comment.trim()}>{text.post}</button>
    {error && <div className="wf-error" role="alert">{error}</div>}
  </form>;
}
