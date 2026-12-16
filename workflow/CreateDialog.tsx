// Новый силлабус: язык, дисциплина (из справочника или вручную), учебный год. Документ сразу открывается в редакторе.
import { useCallback, useState, type FormEvent } from 'react';
import type { Department, Discipline, MeResponse, Program } from '../shared/api';
import { rupDisciplineName, rupPlans, type RupDiscipline } from '../shared/rup';
import { type Language } from '../syllabus/config';
import { api, ApiError } from './api';
import { academicYear, errorText, workflowLabels } from './labels';
import { navigate } from './router';
import { Field, Modal, ReferencePicker } from './ui';

// Учебный год по умолчанию: с мая готовят силлабусы на год, который начнётся в сентябре.
export function defaultYear(now = new Date()) {
  return now.getMonth() >= 4 ? now.getFullYear() : now.getFullYear() - 1;
}
export const yearOptions = (around: number) => [around - 1, around, around + 1, around + 2];

const rupLabels = {
  ru: { plan: 'Рабочий учебный план (РУП)', none: 'Без РУП — выбрать из справочника или вручную', semester: 'семестр' },
  kk: { plan: 'Оқу жұмыс жоспары (ОЖЖ)', none: 'ОЖЖ-сыз — анықтамалықтан немесе қолмен', semester: 'семестр' },
  en: { plan: 'Working curriculum', none: 'No curriculum — use the directory or enter manually', semester: 'semester' },
};

export default function CreateDialog({ me, language, onClose, onExpired }: { me: MeResponse; language: Language; onClose: () => void; onExpired: () => void }) {
  const text = workflowLabels[language];
  const documentLanguage = language;
  const [planId, setPlanId] = useState('');
  const [planned, setPlanned] = useState<RupDiscipline | null>(null);
  const plan = rupPlans.find(item => item.id === planId);
  const rupText = rupLabels[language];
  const [discipline, setDiscipline] = useState<Discipline | null>(null);
  const [manual, setManual] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [year, setYear] = useState(defaultYear());
  const [program, setProgram] = useState<Program | null>(null);
  const [department, setDepartment] = useState<Department | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const needsDepartment = !me.user.departmentId;

  const searchDisciplines = useCallback((query: string, signal: AbortSignal) => api.disciplines(query, signal), []);
  const searchPrograms = useCallback((query: string, signal: AbortSignal) => api.programs(query, signal), []);
  const searchDepartments = useCallback((query: string, signal: AbortSignal) => api.departments(query, signal), []);
  const searchPlan = useCallback(async (query: string) => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const items = (plan?.disciplines ?? []).filter(item => {
      const searchable = [item.code, item.nameRu, item.nameKk, item.nameEn].join(' ').toLowerCase();
      return words.every(word => searchable.includes(word));
    });
    return { items: items.map(item => ({
      ...item,
      nameRu: `${rupDisciplineName(item, 'ru')} · ${item.semester} семестр`,
      nameKk: `${rupDisciplineName(item, 'kk')} · ${item.semester} семестр`,
      nameEn: `${rupDisciplineName(item, 'en')} · semester ${item.semester}`,
    })) };
  }, [plan]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (plan ? !planned : manual ? !name.trim() : !discipline) return setError(text.nameRequired);
    if (needsDepartment && !department) return setError(text.departmentRequired);
    setBusy(true);
    setError('');
    try {
      const created = await api.create({
        format: 'editor',
        language: documentLanguage,
        disciplineId: plan || manual ? undefined : discipline?.id,
        programId: plan ? undefined : program?.id,
        rupSelection: plan && planned ? { planId: plan.id, disciplineId: planned.id } : undefined,
        departmentId: department?.id,
        content: plan ? undefined : { disciplineCode: manual ? code.trim() : '', disciplineName: manual ? name.trim() : '', academicYearStart: year },
      });
      onClose();
      navigate(`#syllabus/${created.id}`);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onExpired();
      setError(errorText(cause, language));
      setBusy(false);
    }
  }

  return <Modal title={text.createTitle} onClose={onClose} actions={<>
    <button className="button" type="button" onClick={onClose}>{text.cancel}</button>
    <button className="button primary" type="submit" form="wf-create" disabled={busy}>{busy ? text.creating : text.createSubmit}</button>
  </>}>
    <form id="wf-create" className="wf-form" onSubmit={submit}>
      <p className="wf-note">{text.createText}</p>
      <Field label={rupText.plan}>
        <select value={planId} onChange={event => { setPlanId(event.target.value); setPlanned(null); setError(''); }}>
          <option value="">{rupText.none}</option>
          {rupPlans.map(item => <option key={item.id} value={item.id}>{item.code} {item.name[documentLanguage]} · {academicYear(item.academicYearStart)}</option>)}
        </select>
      </Field>
      {plan ? <ReferencePicker key={plan.id} label={text.discipline} language={documentLanguage} value={planned} onChange={setPlanned} search={searchPlan} />
      : manual ? <>
        <div className="wf-row2">
          <Field label={text.code}><input value={code} maxLength={50} onChange={event => setCode(event.target.value)} /></Field>
          <Field label={text.name}><input value={name} maxLength={300} onChange={event => setName(event.target.value)} autoFocus /></Field>
        </div>
        <button type="button" className="wf-link" onClick={() => setManual(false)}>{text.disciplineFromList}</button>
      </> : <>
        <ReferencePicker label={text.discipline} language={documentLanguage} value={discipline} onChange={setDiscipline} search={searchDisciplines} autoFocus />
        {!discipline && <button type="button" className="wf-link" onClick={() => setManual(true)}>{text.disciplineManual}</button>}
      </>}
      {!plan && <><Field label={text.year}>
        <select value={year} onChange={event => setYear(Number(event.target.value))}>
          {yearOptions(defaultYear()).map(value => <option key={value} value={value}>{academicYear(value)}</option>)}
        </select>
      </Field>
      <ReferencePicker label={text.program} hint={text.optional} language={documentLanguage} value={program} onChange={setProgram} search={searchPrograms} /></>}
      {needsDepartment && <ReferencePicker label={text.department} hint={text.departmentHint} language={documentLanguage} value={department} onChange={setDepartment} search={searchDepartments} />}
      {error && <div className="wf-error" role="alert">{error}</div>}
    </form>
  </Modal>;
}
