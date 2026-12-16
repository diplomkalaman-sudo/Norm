import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './control/vendor/jszip.min.js';
import './control/vendor/docx-preview.min.js';
import Syllabus from './syllabus/App';
import { templates, type Language } from './syllabus/config';
import './styles.css';
import { useWorkflowSession } from './workflow/session';
import { navigate, syllabusHash } from './workflow/router';
import SsoLogin, { type DemoPersona } from './workflow/SsoLogin';
import PortalShell from './workflow/PortalShell';
import { api } from './workflow/api';
import { saveSessionToken } from './workflow/authToken';
import CrossOriginLogin from './workflow/CrossOriginLogin';
import ProfileDialog from './workflow/ProfileDialog';

const Control = lazy(() => import('./control/Control'));
// С сервером и базой: вход, силлабусы на сервере и согласование (workflow/). Без них — всё в браузере, как раньше.
const Workflow = lazy(() => import('./workflow/Workflow'));

type Tab = 'syllabus' | 'control';
const labels = {
  ru: { syllabus: 'Силлабус', control: 'Нормоконтроль', language: 'Язык', modules: 'Разделы' },
  kk: { syllabus: 'Силлабус', control: 'Нормобақылау', language: 'Тіл', modules: 'Бөлімдер' },
  en: { syllabus: 'Syllabus', control: 'NormControl', language: 'Language', modules: 'Modules' },
};

function App() {
  const [persona, setPersona] = useState<DemoPersona | null>(() => {
    try { const saved = sessionStorage.getItem('syllabus-demo-persona'); return saved === 'teacher' || saved === 'student' ? saved : null; } catch { return null; }
  });
  const [portalHome, setPortalHome] = useState(() => !location.hash.startsWith('#syllabus/'));
  const [teacherModule, setTeacherModule] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [active, setActive] = useState<Tab>(location.hash === '#control' ? 'control' : 'syllabus');
  const [language, setLanguage] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem('satbayev-language');
      if (saved === 'kk' || saved === 'en') return saved;
    } catch { /* Язык по умолчанию работает без хранилища. */ }
    return 'ru';
  });
  const documentLanguageAction = useRef<((language: Language) => void) | null>(null);
  const changeLanguage = (next: Language) => {
    if (!portalHome && active === 'syllabus' && documentLanguageAction.current) {
      documentLanguageAction.current(next);
    } else {
      setLanguage(next);
    }
  };
  const [controlOpened, setControlOpened] = useState(active === 'control');
  const [syllabusOpened, setSyllabusOpened] = useState(active === 'syllabus');
  const workflow = useWorkflowSession();
  const { session } = workflow;
  const text = labels[language];

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = (!persona ? (language === 'en' ? 'Sign in' : language === 'kk' ? 'Жүйеге кіру' : 'Вход в систему') : text[active]) + ' — Satbayev University';
    try { localStorage.setItem('satbayev-language', language); } catch { /* Не мешаем работе. */ }
  }, [language, active, text, persona]);

  useEffect(() => {
    function restoreTab() {
      setPortalHome(location.hash === '#cabinet');
      openTab(persona === 'student' ? 'control' : 'syllabus', false);
    }
    window.addEventListener('popstate', restoreTab);
    return () => window.removeEventListener('popstate', restoreTab);
  }, [persona]);

  function openTab(tab: Tab, updateHistory = true) {
    if (tab === 'control') setControlOpened(true);
    else setSyllabusOpened(true);
    setActive(tab);
    // Вкладка «Силлабус» возвращается к тому, что в ней было открыто (список или документ).
    const hash = tab === 'syllabus' ? syllabusHash() : '#' + tab;
    if (updateHistory && location.hash !== hash) history.pushState(null, '', hash);
  }

  async function loginPersona(next: DemoPersona, username: string, password: string) {
    if (next === 'teacher') {
      const login = await api.accountLogin(username, password);
      saveSessionToken(login.sessionToken);
      try { sessionStorage.setItem('syllabus-account-name', login.username); } catch { /* Optional label. */ }
      await workflow.refresh();
    } else {
      await workflow.logout();
    }
    try { sessionStorage.setItem('syllabus-demo-persona', next); } catch { /* Works without persistence. */ }
    openTab(next === 'student' ? 'control' : 'syllabus');
    setPortalHome(true);
    setTeacherModule(false);
    history.pushState(null, '', '#cabinet');
    setPersona(next);
  }

  async function logoutPersona() {
    try { sessionStorage.removeItem('syllabus-demo-persona'); } catch { /* No stored persona. */ }
    setPersona(null);
    try { sessionStorage.removeItem('syllabus-account-name'); } catch { /* Optional label. */ }
    await workflow.logout();
  }

  useEffect(() => {
    if (persona) openTab(persona === 'student' ? 'control' : 'syllabus', false);
  }, [persona]);

  if (!persona || (persona === 'teacher' && session.status === 'anonymous')) {
    return <SsoLogin language={language} onLanguage={setLanguage} onLogin={loginPersona} />;
  }

  return <PortalShell persona={persona} userName={session.status === 'ready' ? session.me.user.fullName : undefined} language={language} onLanguage={changeLanguage} home={portalHome}
    userPosition={session.status === 'ready' ? session.me.user.position ?? undefined : undefined}
    teacherModule={teacherModule}
    onHome={() => { setPortalHome(true); setTeacherModule(false); if (location.hash !== '#cabinet') history.pushState(null, '', '#cabinet'); }}
    onOpenTeacherModule={() => setTeacherModule(true)}
    onEditProfile={() => setProfileOpen(true)}
    overlay={profileOpen && session.status === 'ready' ? <ProfileDialog me={session.me} language={language} onClose={() => setProfileOpen(false)} onSaved={workflow.refresh} onExpired={workflow.expired} /> : null}
    onOpen={() => { if (persona === 'teacher') navigate('#syllabus'); openTab(persona === 'student' ? 'control' : 'syllabus'); setPortalHome(false); }}
    onLogout={() => void logoutPersona()}>

    <CrossOriginLogin language={language} />
    <div id="syllabus-panel" className="module-view" role="region" aria-label={text.syllabus} hidden={active !== 'syllabus'}>
      {syllabusOpened && (session.status === 'local'
        ? <Syllabus language={language} active={active === 'syllabus' && !portalHome} />
        : <Suspense fallback={null}><Workflow language={language} onDocumentLanguage={setLanguage} documentLanguageAction={documentLanguageAction} active={active === 'syllabus' && !portalHome} workflow={workflow} /></Suspense>)}
    </div>
    <div id="control-panel" className="module-view control-view" role="region" aria-label={text.control} hidden={active !== 'control'}>
      {controlOpened && <Suspense fallback={null}><Control language={language} active={active === 'control' && !portalHome} /></Suspense>}
    </div>
  </PortalShell>;
}

createRoot(document.getElementById('root')!).render(<App />);
