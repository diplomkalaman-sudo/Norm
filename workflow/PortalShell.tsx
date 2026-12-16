import { useState, type ReactNode } from 'react';
import type { Language } from '../syllabus/config';
import type { DemoPersona } from './SsoLogin';
import tile from './assets/portal-document-tile.png';
import teacherTile from './assets/teacher-module-reference.png';
import './portal.css';
import AuthorCredit from './AuthorCredit';

const labels = {
  ru: { teacher: 'Преподаватель', student: 'Студент', teacherInfo: 'Личный кабинет', studentInfo: 'Бакалавриат', syllabus: 'Силлабус', control: 'Нормоконтроль', home: 'Главная', signOut: 'Выход', accessible: 'Версия для слабовидящих', modules: 'Разделы', languages: 'Язык' },
  kk: { teacher: 'Оқытушы', student: 'Студент', teacherInfo: 'Жеке кабинет', studentInfo: 'Бакалавриат', syllabus: 'Силлабус', control: 'Нормобақылау', home: 'Басты бет', signOut: 'Шығу', accessible: 'Нашар көретіндерге арналған нұсқа', modules: 'Бөлімдер', languages: 'Тіл' },
  en: { teacher: 'Teacher', student: 'Student', teacherInfo: 'Personal account', studentInfo: 'Undergraduate', syllabus: 'Syllabus', control: 'NormControl', home: 'Home', signOut: 'Sign out', accessible: 'Visually impaired version', modules: 'Modules', languages: 'Language' },
};

function shortName(fullName?: string) {
  const [surname, ...names] = (fullName || '').trim().split(/\s+/);
  return surname ? [surname, names.slice(0, 2).map(name => name[0] + '.').join('')].filter(Boolean).join(' ') : '';
}

export default function PortalShell({ persona, userName, userPosition, language, onLanguage, home, teacherModule, onHome, onOpenTeacherModule, onOpen, onEditProfile, onLogout, children, overlay }: {
  persona: DemoPersona; language: Language; onLanguage(language: Language): void;
  userName?: string;
  userPosition?: string;
  onEditProfile(): void;
  overlay?: ReactNode;
  home: boolean; teacherModule: boolean; onHome(): void; onOpenTeacherModule(): void; onOpen(): void; onLogout(): void; children: ReactNode;
}) {
  const [accessible, setAccessible] = useState(false);
  const t = labels[language];
  const title = persona === 'teacher' ? t.syllabus : t.control;
  return <div className={'portal-shell' + (accessible ? ' portal-accessible' : '')}>
    <header className="portal-header">
      <div className="portal-header-inner">
        <button type="button" className="portal-home" onClick={onHome} aria-label={t.home} title={t.home}><span className="portal-icon" aria-hidden="true">&#xe950;</span></button>
        {(!home || teacherModule) && <button type="button" className="portal-current" onClick={onHome}>{home ? t.teacher : title}</button>}
        <div className="portal-account">
          <button type="button" className="portal-accessibility" onClick={() => setAccessible(!accessible)} aria-pressed={accessible}><span className="portal-icon" aria-hidden="true">&#xe944;</span>{t.accessible}</button>
          <div className="portal-user"><span>{persona === 'teacher' ? shortName(userName) || t.teacher : t.student}</span><span>{persona === 'teacher' ? userPosition || '' : t.studentInfo}</span></div>
          <div className="portal-avatar" aria-hidden="true"><svg viewBox="0 0 60 60"><circle cx="30" cy="22" r="10"/><path d="M11 55v-7a19 19 0 0 1 38 0v7"/></svg></div>
          <button type="button" className="portal-logout" onClick={onLogout}><span className="portal-icon" aria-hidden="true">&#xe940;</span><span>{t.signOut}</span></button>
          <div className="portal-languages" role="group" aria-label={t.languages}>
            {([['kk','Қаз'],['ru','Рус'],['en','Eng']] as const).map(([id,title]) => <button type="button" key={id} aria-pressed={id === language} onClick={() => onLanguage(id)}>{title}</button>)}
          </div>
        </div>
      </div>
    </header>
    {home ? teacherModule && persona === 'teacher' ? <main className="portal-inner-modules" aria-label={t.modules}>
      <button type="button" className="portal-syllabus-tile" onClick={onOpen} aria-label={t.syllabus}>
        <svg viewBox="0 0 40 40" aria-hidden="true"><path d="M10 4h20v32H10zM14 4v32M24 4v10l3-2 3 2V4" fill="none" stroke="currentColor" strokeWidth="1.7"/></svg>
        <span>{t.syllabus}</span>
      </button>
      <button type="button" className="portal-syllabus-tile" onClick={onEditProfile}>
        <svg viewBox="0 0 40 40" aria-hidden="true"><path d="m9 27-1 6 6-1L32 14l-5-5L9 27ZM23 13l5 5M8 36h26" fill="none" stroke="currentColor" strokeWidth="1.7"/></svg>
        <span>{language === 'ru' ? 'Редактировать данные' : language === 'kk' ? 'Деректерді өзгерту' : 'Edit teacher details'}</span>
      </button>
    </main> : <main className="portal-dashboard" aria-label={t.modules}>
      <button type="button" className={'portal-tile' + (persona === 'teacher' ? ' portal-teacher-tile' : '')} style={persona === 'teacher' ? { backgroundImage: `url(${teacherTile})` } : undefined} onClick={persona === 'teacher' ? onOpenTeacherModule : onOpen} aria-label={persona === 'teacher' ? t.teacher : title}>
        {persona === 'student' && <img src={tile} alt="" />}
        <span>{persona === 'teacher' ? t.teacher : title}</span>
      </button>
    </main> : null}
    <div className="portal-workspace" hidden={home}>{children}</div>
    {home && <AuthorCredit />}
    {overlay}
  </div>;
}
