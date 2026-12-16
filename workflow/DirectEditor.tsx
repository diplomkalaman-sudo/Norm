// Temporary entry point while the syllabus catalogue is being redesigned.
// Resume the latest draft, or create a blank server-backed document on first entry.
import { useEffect, useState } from 'react';
import type { MeResponse, SyllabusDetail } from '../shared/api';
import { rupDisciplineName, rupPlans } from '../shared/rup';
import type { Language } from '../syllabus/config';
import { api, ApiError } from './api';
import { errorText, workflowLabels } from './labels';
import { navigate } from './router';

const pending = new Map<string, Promise<string>>();
export function openDraft(userId: string, language: Language, source?: SyllabusDetail) {
  const key = [userId, language, source?.id].join(':');
  const existing = pending.get(key);
  if (existing) return existing;
  const request = (async () => {
    const result = await api.list({ scope: 'mine', status: 'draft', limit: 100 });
    const draft = result.items.find(item => item.format === 'editor' && item.language === language &&
      (!source || item.disciplineCode === source.disciplineCode && item.programCode === source.programCode &&
        item.academicYearStart === source.academicYearStart && item.semester === source.semester));
    if (draft) return draft.id;
    if (source?.disciplineCode) {
      const { content } = source;
      const plan = rupPlans.find(entry => entry.code === content.programCode && entry.academicYearStart === content.academicYearStart);
      const discipline = plan?.disciplines.find(item => item.code === content.disciplineCode && item.semester === content.semester);
      return (await api.create({
        format: 'editor', language,
        content: {
          disciplineCode: content.disciplineCode,
          disciplineName: discipline ? rupDisciplineName(discipline, language) : content.disciplineName,
          programCode: content.programCode,
          programName: plan?.name[language] ?? content.programName,
          institute: plan?.institute?.[language] ?? content.institute,
          department: plan?.department?.[language] ?? content.department,
          academicYearStart: content.academicYearStart,
          semester: content.semester,
          course: content.course,
          credits: content.credits,
          cycle: discipline?.cycle[language] ?? content.cycle,
          sdgIds: content.sdgIds,
        },
      })).id;
    }
    return (await api.create({ format: 'editor', language })).id;
  })();
  pending.set(key, request);
  void request.finally(() => { if (pending.get(key) === request) pending.delete(key); }).catch(() => {});
  return request;
}

export default function DirectEditor({ me, language, active, onExpired }: {
  me: MeResponse; language: Language; active: boolean; onExpired(): void;
}) {
  const text = workflowLabels[language];
  const [error, setError] = useState<unknown>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setError(null);
    openDraft(me.user.id, language).then(id => {
      if (!cancelled) navigate(`#syllabus/${id}`);
    }).catch(cause => {
      if (cancelled) return;
      if (cause instanceof ApiError && cause.status === 401) onExpired();
      else setError(cause);
    });
    return () => { cancelled = true; };
  }, [me.user.id, language, active, retry, onExpired]);
  return <div className="wf-page">
    {error ? <div className="wf-error" role="alert">
      <p>{errorText(error, language)}</p>
      <button type="button" className="button" onClick={() => setRetry(value => value + 1)}>{text.retry}</button>
    </div> : <p className="wf-empty" role="status">{text.loading}</p>}
  </div>;
}
