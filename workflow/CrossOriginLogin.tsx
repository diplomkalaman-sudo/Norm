import { useEffect, useState, type FormEvent } from 'react';
import type { Language } from '../syllabus/config';
import { api } from './api';
import { saveSessionToken } from './authToken';
import { errorText, workflowLabels } from './labels';
import { Field, Modal } from './ui';

export default function CrossOriginLogin({ language }: { language: Language }) {
  const [open, setOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const text = workflowLabels[language];

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener('syllabus:login', show);
    return () => window.removeEventListener('syllabus:login', show);
  }, []);

  async function login(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.accountLogin(username.trim().toLowerCase(), password);
      saveSessionToken(result.sessionToken);
      setOpen(false);
      window.dispatchEvent(new Event('syllabus:session'));
    } catch (cause) { setError(cause); }
    finally { setBusy(false); }
  }

  if (!open) return null;
  return <Modal title={text.signIn} onClose={() => { if (!busy) setOpen(false); }}>
    <form className="wf-form" onSubmit={login}>
      <Field label={language === 'en' ? 'Login' : 'Логин'}><input autoFocus required autoComplete="username" placeholder="teacher1–teacher5" value={username} onChange={e => setUsername(e.target.value)} /></Field>
      <Field label={language === 'en' ? 'Password' : language === 'kk' ? 'Құпия сөз' : 'Пароль'}><input required autoComplete="current-password" type="password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
      <button type="submit" className="button primary" disabled={busy}>{text.signIn}</button>
    </form>
    {error ? <p className="wf-error" role="alert">{errorText(error, language)}</p> : null}
  </Modal>;
}
