import { useState, type FormEvent } from 'react';
import type { MeResponse } from '../shared/api';
import type { Language } from '../syllabus/config';
import { api, ApiError } from './api';
import { errorText } from './labels';
import { Field, Modal } from './ui';
import './styles.css';
import { flushProfileEditors } from './profileSync';

const labels = {
  ru: { title: 'Данные преподавателя', name: 'ФИО', position: 'Должность', email: 'Email', save: 'Сохранить', cancel: 'Отмена', saving: 'Сохраняем…', hint: 'Данные преподавателя и составителя обновятся в новых силлабусах и ваших редактируемых черновиках. Документы на согласовании и утверждённые версии сохранят прежние данные.' },
  kk: { title: 'Оқытушы деректері', name: 'Аты-жөні', position: 'Лауазымы', email: 'Email', save: 'Сақтау', cancel: 'Бас тарту', saving: 'Сақталуда…', hint: 'Оқытушы мен құрастырушы деректері жаңа силлабустарда және өңделетін құжаттарыңызда жаңартылады. Келісуге жіберілген және бекітілген құжаттар өзгермейді.' },
  en: { title: 'Teacher details', name: 'Full name', position: 'Position', email: 'Email', save: 'Save', cancel: 'Cancel', saving: 'Saving…', hint: 'Teacher and compiler details will update in new syllabi and your editable drafts. Documents under review and approved versions keep their existing details.' },
};

export default function ProfileDialog({ me, language, onClose, onSaved, onExpired }: {
  me: MeResponse; language: Language; onClose(): void; onSaved(): Promise<void>; onExpired(): void;
}) {
  const t = labels[language];
  const [fullName, setName] = useState(me.user.fullName);
  const [position, setPosition] = useState(me.user.position || '');
  const [email, setEmail] = useState(me.user.email || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      await flushProfileEditors();
      await api.saveProfile({ fullName: fullName.trim(), position: position.trim(), email: email.trim() });
      await onSaved();
      onClose();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onExpired();
      setError(errorText(cause, language));
    } finally { setBusy(false); }
  }
  return <Modal title={t.title} onClose={() => { if (!busy) onClose(); }} actions={<>
    <button type="button" className="button" disabled={busy} onClick={onClose}>{t.cancel}</button>
    <button type="submit" form="teacher-profile" className="button primary" disabled={busy}>{busy ? t.saving : t.save}</button>
  </>}>
    <form id="teacher-profile" className="wf-form" onSubmit={submit}>
      <p className="wf-note">{t.hint}</p>
      <Field label={t.name}><input autoFocus required maxLength={200} value={fullName} onChange={e => setName(e.target.value)} /></Field>
      <Field label={t.position}><input maxLength={200} value={position} onChange={e => setPosition(e.target.value)} /></Field>
      <Field label={t.email}><input type="email" maxLength={200} value={email} onChange={e => setEmail(e.target.value)} /></Field>
      {error && <p className="wf-error" role="alert">{error}</p>}
    </form>
  </Modal>;
}
