// Вкладка «Силлабус» в режиме с сервером: вход, список силлабусов, документ в редакторе.
import './styles.css';
import type { RefObject } from 'react';
import type { Language } from '../syllabus/config';
import DocumentView from './DocumentView';
import { workflowLabels } from './labels';
import TeacherSubjects from './TeacherSubjects';
import { useRoute } from './router';
import { signIn, type WorkflowSession } from './session';

export default function Workflow({ language, documentLanguageAction, onDocumentLanguage, active, workflow }: { language: Language; documentLanguageAction: RefObject<((language: Language) => void) | null>; onDocumentLanguage(language: Language): void; active: boolean; workflow: WorkflowSession }) {
  const text = workflowLabels[language];
  const route = useRoute();
  const { session } = workflow;

  if (session.status === 'checking' || session.status === 'local') {
    return <div className="wf-page"><p className="wf-empty" role="status">{text.checking}</p></div>;
  }
  if (session.status === 'anonymous') {
    return <div className="wf-page">
      <div className="wf-signin card">
        <h1>{text.signInTitle}</h1>
        {session.expired && <p className="wf-banner is-warning">{text.sessionExpired}</p>}
        <p>{text.signInText}</p>
        {session.health.authMode === 'dev' && <p className="wf-note">{text.signInDev}</p>}
        <button className="button primary" type="button" onClick={signIn}>{text.signIn}</button>
      </div>
    </div>;
  }
  if (route.view === 'document') {
    return <DocumentView key={route.id} id={route.id} me={session.me} health={session.health} language={language} onDocumentLanguage={onDocumentLanguage} documentLanguageAction={documentLanguageAction} active={active} onExpired={workflow.expired} />;
  }
  return <TeacherSubjects me={session.me} language={language} documentLanguage={language} active={active} onExpired={workflow.expired} />;
}
