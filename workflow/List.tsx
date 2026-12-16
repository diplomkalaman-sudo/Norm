// Список силлабусов: мои, ждут моего решения, все доступные.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { MeResponse, SyllabusSummary } from '../shared/api';
import { STATUS_LABELS, SYLLABUS_STATUSES, type SyllabusStatus } from '../shared/domain';
import type { Language } from '../syllabus/config';
import { api, ApiError } from './api';
import CreateDialog from './CreateDialog';
import { academicYear, errorText, formatDate, LANGUAGE_NAMES, workflowLabels } from './labels';
import { navigate } from './router';
import { isReviewer } from './session';
import { StatusChip } from './ui';

type Tab = 'mine' | 'review' | 'all';
const PAGE = 20;
// Вкладка, которую пользователь выбрал сам (на время работы страницы).
let chosenTab: Tab | null = null;

export default function List({ me, language, onExpired }: { me: MeResponse; language: Language; onExpired: () => void }) {
  const text = workflowLabels[language];
  const reviewer = isReviewer(me);
  const [tab, setTab] = useState<Tab>(chosenTab ?? 'mine');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<SyllabusStatus | ''>('');
  const [items, setItems] = useState<SyllabusSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [queue, setQueue] = useState(0);
  const [creating, setCreating] = useState(false);
  const [debounced, setDebounced] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const fail = useCallback((cause: unknown) => {
    if (cause instanceof ApiError && cause.status === 401) onExpired();
    else setError(cause);
  }, [onExpired]);

  useEffect(() => {
    if (!reviewer) return;
    api.summary().then(result => {
      setQueue(result.reviewQueue);
      // Согласующего сразу встречает очередь, если в ней что-то есть.
      if (chosenTab === null && result.reviewQueue > 0) setTab('review');
    }).catch(() => {});
  }, [reviewer]);

  const params = useMemo(() => ({ scope: tab, q: debounced || undefined, status: tab === 'review' ? undefined : status || undefined, limit: PAGE }), [tab, debounced, status]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    api.list({ ...params, offset: 0 }, controller.signal)
      .then(result => { setItems(result.items); setTotal(result.total); })
      .catch(cause => { if (!controller.signal.aborted) fail(cause); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [params, fail]);

  function more() {
    setLoading(true);
    api.list({ ...params, offset: items.length })
      .then(result => { setItems(current => [...current, ...result.items]); setTotal(result.total); })
      .catch(fail)
      .finally(() => setLoading(false));
  }

  const tabs: Tab[] = reviewer ? ['mine', 'review', 'all'] : ['mine'];
  const empty = tab === 'mine' ? text.emptyMine : tab === 'review' ? text.emptyReview : text.emptyAll;

  return <div className="wf-page">
    <div className="wf-list card">
      <div className="wf-list-head">
        <h1>{text.title}</h1>
        <button className="button primary" type="button" onClick={() => setCreating(true)}>{text.create}</button>
      </div>
      {tabs.length > 1 && <div className="wf-tabs" role="tablist" aria-label={text.title}>
        {tabs.map(item => <button key={item} type="button" role="tab" aria-selected={tab === item} onClick={() => { chosenTab = item; setTab(item); }}>
          {text.tabs[item]}{item === 'review' && queue > 0 && <span className="wf-badge">{queue}</span>}
        </button>)}
      </div>}
      <div className="wf-filters">
        <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={text.search} aria-label={text.search} maxLength={200} />
        {tab !== 'review' && <select value={status} onChange={event => setStatus(event.target.value as SyllabusStatus | '')} aria-label={text.columns.status}>
          <option value="">{text.allStatuses}</option>
          {SYLLABUS_STATUSES.map(item => <option key={item} value={item}>{STATUS_LABELS[language][item]}</option>)}
        </select>}
      </div>
      {error ? <div className="wf-error" role="alert">{errorText(error, language)}</div> : null}
      <ul className="wf-rows" aria-busy={loading}>
        {items.map(item => <li key={item.id}>
          <a className="wf-row" href={`#syllabus/${item.id}`} onClick={event => { event.preventDefault(); navigate(`#syllabus/${item.id}`); }}>
            <span className="wf-row-title">
              <b>{item.disciplineCode}</b> {item.disciplineName || text.untitled}
              {item.format === 'form' && <small> · {text.formFormat}</small>}
            </span>
            <span className="wf-row-meta">
              <span className="wf-lang">{LANGUAGE_NAMES[item.language]}</span>
              {item.academicYearStart ? <span>{academicYear(item.academicYearStart)}</span> : null}
              {tab !== 'mine' && <span>{item.owner.fullName}</span>}
              <span>{formatDate(item.updatedAt, language)}</span>
            </span>
            <StatusChip status={item.status} stage={item.stage} language={language} />
          </a>
        </li>)}
      </ul>
      {!loading && !error && !items.length && <p className="wf-empty">{empty}</p>}
      {loading && <p className="wf-empty" role="status">{text.loading}</p>}
      {!loading && items.length < total && <button className="button wf-more" type="button" onClick={more}>{text.loadMore}</button>}
    </div>
    {creating && <CreateDialog me={me} language={language} onClose={() => setCreating(false)} onExpired={onExpired} />}
  </div>;
}
