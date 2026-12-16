// Пользователь в шапке: имя, роли и выход.
import './styles.css';
import { useEffect, useRef, useState } from 'react';
import type { MeResponse } from '../shared/api';
import { ROLE_LABELS } from '../shared/domain';
import type { Language } from '../syllabus/config';
import { userDisplayName, workflowLabels } from './labels';

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase();

export default function UserMenu({ me, language, onLogout }: { me: MeResponse; language: Language; onLogout: () => void }) {
  const text = workflowLabels[language];
  const displayName = userDisplayName(me.user.fullName, language);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const roles = me.user.roles.map(role => ROLE_LABELS[language][role]).join(', ');

  useEffect(() => {
    if (!open) return;
    function close(event: Event) {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !ref.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  return <div className="wf-user" ref={ref}>
    <button type="button" className="wf-user-button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(value => !value)} title={displayName}>
      <span className="wf-avatar" aria-hidden="true">{initials(displayName)}</span>
      <span className="wf-user-name">{displayName}</span>
    </button>
    {open && <div className="wf-user-menu" role="menu">
      <div className="wf-user-info">
        <b>{displayName}</b>
        <span>{roles}</span>
        {me.user.email && <span>{me.user.email}</span>}
      </div>
      <button type="button" role="menuitem" className="button" onClick={() => { setOpen(false); onLogout(); }}>{text.signOut}</button>
    </div>}
  </div>;
}
