import { useState, type FormEvent } from 'react';
import type { Language } from '../syllabus/config';
import logo from './assets/sso-logo.png';
import './sso-login.css';
import { ApiError } from './api';
import AuthorCredit from './AuthorCredit';

export type DemoPersona = 'teacher' | 'student';
const labels = {
  ru: { title: 'Учебная система', login: 'Логин', password: 'Пароль', enter: 'ВОЙТИ', change: 'Изменить пароль', show: 'Показать пароль', hide: 'Скрыть пароль', invalid: 'Неверный логин или пароль. Доступны teacher1–teacher5 и student.', demo: 'Аккаунты преподавателей: teacher1–teacher5 · Студент: student', busy: 'ВХОД…', network: 'Не удалось войти. Проверьте подключение к серверу.' },
  kk: { title: 'Оқу жүйесі', login: 'Логин', password: 'Құпия сөз', enter: 'КІРУ', change: 'Құпия сөзді өзгерту', show: 'Құпия сөзді көрсету', hide: 'Құпия сөзді жасыру', invalid: 'Логин немесе құпия сөз қате. teacher1–teacher5 немесе student қолданыңыз.', demo: 'Оқытушы аккаунттары: teacher1–teacher5 · Студент: student', busy: 'КІРУ…', network: 'Кіру мүмкін болмады. Сервер байланысын тексеріңіз.' },
  en: { title: 'Educational system', login: 'Login', password: 'Password', enter: 'SIGN IN', change: 'Change password', show: 'Show password', hide: 'Hide password', invalid: 'Incorrect login or password. Use teacher1–teacher5 or student.', demo: 'Teacher accounts: teacher1–teacher5 · Student: student', busy: 'SIGNING IN…', network: 'Could not sign in. Check the server connection.' },
};

export default function SsoLogin({ language, onLanguage, onLogin }: { language: Language; onLanguage(language: Language): void; onLogin(persona: DemoPersona, username: string, password: string): Promise<void> }) {
  const t = labels[language];
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [help, setHelp] = useState(false);
  const [networkError, setNetworkError] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    const account = login.trim().toLowerCase().replace(/@satbayev\.university$/, '');
    if (!/^teacher[1-5]$/.test(account) && account !== 'student') { setError(true); return; }
    if (account === 'student' && password !== 'Demo2026!') { setError(true); return; }
    setBusy(true); setError(false); setNetworkError(false);
    try { await onLogin(account === 'student' ? 'student' : 'teacher', account, password); }
    catch (cause) { if (cause instanceof ApiError && cause.status === 401) setError(true); else setNetworkError(true); }
    finally { setBusy(false); }
  }
  return <main className="sso-entry">
    <img className="sso-entry-logo" src={logo} alt="Satbayev University" />
    <section className="sso-entry-card" aria-label={t.title}>
      <div className="sso-entry-languages" role="group" aria-label="Language">
        {([['kk', 'Қаз'], ['ru', 'Рус'], ['en', 'Eng']] as const).map(([id, title]) => <button key={id} type="button" aria-pressed={id === language} onClick={() => onLanguage(id)}>{title}</button>)}
      </div>
      <div className="sso-entry-content">
        <h1>{t.title}</h1>
        <form onSubmit={event => void submit(event)} autoComplete="off">
          <div className="sso-entry-fields">
            <div className="sso-entry-account">
              <input name="demo-account" aria-label={t.login} placeholder={t.login} value={login} onChange={e => setLogin(e.target.value)} required autoCapitalize="none" spellCheck={false} autoComplete="off" />
              <input aria-label="Email domain" value="@satbayev.university" disabled />
            </div>
            <div className="sso-entry-password">
              <input name="demo-secret" aria-label={t.password} placeholder={t.password} type={visible ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} required autoComplete="new-password" />
              <button type="button" aria-label={visible ? t.hide : t.show} aria-pressed={visible} onClick={() => setVisible(!visible)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>{visible && <path d="m3 3 18 18"/>}</svg></button>
            </div>
          </div>
          <button className="sso-entry-submit" type="submit" disabled={busy}>{busy ? t.busy : t.enter}</button>
          {(error || networkError) && <p className="sso-entry-error" role="alert">{networkError ? t.network : t.invalid}</p>}
        </form>
        <button className="sso-entry-recovery" type="button" onClick={() => setHelp(!help)} aria-expanded={help}>{t.change}</button>
        {help && <p className="sso-entry-help" role="status">{t.demo}</p>}
      </div>
    </section>
    <AuthorCredit />
  </main>;
}
