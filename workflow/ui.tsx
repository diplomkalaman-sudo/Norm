// Общие элементы интерфейса согласования: окно, статус, поле поиска по справочнику.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { STAGE_LABELS, STATUS_LABELS, type Stage, type SyllabusStatus } from '../shared/domain';
import type { Language } from '../syllabus/config';
import { workflowLabels } from './labels';

export function Modal({ title, onClose, children, actions, wide }: { title: string; onClose: () => void; children: ReactNode; actions?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className={'wf-modal' + (wide ? ' is-wide' : '')} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === ref.current) onClose(); }}>
    <div className="wf-modal-body">
      <h2 id={titleId}>{title}</h2>
      {children}
      {actions && <div className="wf-modal-actions">{actions}</div>}
    </div>
  </dialog>;
}

export function StatusChip({ status, stage, language }: { status: SyllabusStatus; stage: Stage | null; language: Language }) {
  return <span className={'wf-status is-' + status}>
    {STATUS_LABELS[language][status]}{status === 'in_review' && stage ? ': ' + STAGE_LABELS[language][stage] : ''}
  </span>;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="wf-field">
    <span>{label}{hint && <small> — {hint}</small>}</span>
    {children}
  </label>;
}

export interface PickerItem { id: string; code: string; nameRu: string; nameKk: string; nameEn: string }

export const itemName = (item: PickerItem, language: Language) =>
  (language === 'kk' ? item.nameKk : language === 'en' ? item.nameEn : item.nameRu) || item.nameRu;

// Поиск по справочнику (дисциплины, программы, кафедры): ввод с подсказками, выбранное — отдельной строкой.
export function ReferencePicker<T extends PickerItem>({ label, hint, language, value, onChange, search, autoFocus }: {
  label: string;
  hint?: string;
  language: Language;
  value: T | null;
  onChange: (item: T | null) => void;
  search: (query: string, signal: AbortSignal) => Promise<{ items: T[] }>;
  autoFocus?: boolean;
}) {
  const text = workflowLabels[language];
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(!!autoFocus);
  const listId = useId();

  useEffect(() => {
    if (value || !open) return;
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(() => {
      search(query.trim(), controller.signal)
        .then(result => { setItems(result.items); setActive(0); })
        .catch(() => { if (!controller.signal.aborted) setItems([]); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, value, search, open]);

  if (value) {
    return <div className="wf-field">
      <span>{label}</span>
      <div className="wf-picked">
        <span><b>{value.code}</b> {itemName(value, language)}</span>
        <button type="button" className="wf-link" onClick={() => onChange(null)} aria-label={text.cancel}>×</button>
      </div>
    </div>;
  }

  function key(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive(index => Math.min(items.length - 1, index + 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(index => Math.max(0, index - 1)); }
    else if (event.key === 'Enter' && items[active]) { event.preventDefault(); onChange(items[active]); }
    else if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); }
  }
  const shown = open && (loading || items.length > 0 || query.trim() !== '');

  return <div className="wf-field">
    <label htmlFor={listId + '-input'}>{label}{hint && <small> — {hint}</small>}</label>
    <input id={listId + '-input'} type="search" role="combobox" aria-expanded={shown} aria-controls={listId} aria-autocomplete="list"
      aria-activedescendant={shown && items[active] ? `${listId}-${items[active].id}` : undefined}
      autoFocus={autoFocus} value={query} placeholder={text.disciplineHint} maxLength={200}
      onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
      onChange={event => { setQuery(event.target.value); setOpen(true); }} onKeyDown={key} />
    <ul className="wf-options" id={listId} role="listbox" aria-label={label} aria-busy={loading} hidden={!shown}>
      {items.map((item, index) => <li key={item.id} id={`${listId}-${item.id}`} role="option" aria-selected={index === active}
        onMouseDown={event => event.preventDefault()} onClick={() => onChange(item)} onMouseMove={() => setActive(index)}>
        <b>{item.code}</b> {itemName(item, language)}
      </li>)}
      {!loading && !items.length && <li className="wf-options-empty" aria-disabled="true">{text.nothingFound}</li>}
    </ul>
  </div>;
}
