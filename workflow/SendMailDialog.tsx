import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { SyllabusDetail } from '../shared/api';
import { SYLLABUS_RECIPIENTS } from '../shared/mail';
import type { SyllabusControl } from '../syllabus/App';
import type { Language } from '../syllabus/config';
import { api, toBase64 } from './api';
import { errorText } from './labels';
import type { ServerDocument } from './serverStore';
import { Modal } from './ui';

type SendRequest = { requestId: string; confirmed: true; docx?: string };

const copy = {
  ru: { title: 'Вы уверены?', yes: 'Да', no: 'Нет', busy: 'Отправляем…', loading: 'Проверяем отправку…', format: 'Силлабус будет отправлен в PDF без текста письма.', from: 'Отправитель', to: 'Получатели', unavailable: 'Отправка почты ещё не подключена. Сообщите администратору.', sent: 'Силлабус отправлен в PDF обоим получателям.' },
  kk: { title: 'Сіз сенімдісіз бе?', yes: 'Иә', no: 'Жоқ', busy: 'Жіберілуде…', loading: 'Жіберуді тексеру…', format: 'Силлабус PDF форматында, хат мәтінінсіз жіберіледі.', from: 'Жіберуші', to: 'Алушылар', unavailable: 'Пошта жіберу әлі қосылмаған. Әкімшіге хабарласыңыз.', sent: 'Силлабус екі алушыға PDF форматында жіберілді.' },
  en: { title: 'Are you sure?', yes: 'Yes', no: 'No', busy: 'Sending…', loading: 'Checking mail…', format: 'The syllabus will be sent as a PDF attachment with no message text.', from: 'From', to: 'Recipients', unavailable: 'Email sending is not connected yet. Contact the administrator.', sent: 'The syllabus PDF was sent to both recipients.' },
};

export default function SendMailDialog({ detail, language, control, store, onClose, onSent }: {
  detail: SyllabusDetail; language: Language; control: MutableRefObject<SyllabusControl | null>;
  store: ServerDocument | null; onClose(): void; onSent(message: string): void;
}) {
  const text = copy[language];
  const [status, setStatus] = useState<Awaited<ReturnType<typeof api.mailStatus>> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const requestId = useRef(crypto.randomUUID());
  // Freeze the exact document and reuse the same ID on a network retry.
  const payload = useRef<SendRequest | null>(null);
  useEffect(() => {
    let active = true;
    api.mailStatus().then(value => { if (active) setStatus(value); }).catch(cause => { if (active) setError(errorText(cause, language)); });
    return () => { active = false; };
  }, [language]);

  async function send() {
    if (lock.current || !status?.enabled) return;
    lock.current = true; setBusy(true); setError('');
    try {
      if (!payload.current) {
        const next: SendRequest = { requestId: requestId.current, confirmed: true };
        if (detail.format === 'editor' && detail.allowedActions.includes('edit')) {
          if (!control.current || !store) throw new Error('Редактор ещё не готов.');
          control.current.save();
          await store.flush();
          next.docx = await toBase64(await control.current.exportWord());
        }
        payload.current = next;
      }
      await api.emailSyllabus(detail.id, payload.current);
      onSent(text.sent);
    } catch (cause) { setError(errorText(cause, language)); }
    finally { lock.current = false; setBusy(false); }
  }

  return <Modal title={text.title} onClose={() => { if (!lock.current) onClose(); }} actions={<>
    <button className="button" type="button" disabled={busy} onClick={onClose}>{text.no}</button>
    <button className="button primary" type="button" disabled={busy || !status?.enabled} onClick={() => void send()}>{busy ? text.busy : text.yes}</button>
  </>}>
    <p>{text.format}</p>
    <p>{text.to}:<br />{SYLLABUS_RECIPIENTS.map(address => <span key={address}>{address}<br /></span>)}</p>
    {status?.sender && <p>{text.from}: {status.sender}</p>}
    {!status && !error && <p role="status">{text.loading}</p>}
    {status && !status.enabled && <p role="status">{text.unavailable}</p>}
    {error && <p className="wf-error" role="alert">{error}</p>}
  </Modal>;
}
