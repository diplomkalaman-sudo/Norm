import { useEffect, useMemo, useRef, useState } from 'react';
import type { MeResponse, SyllabusSummary } from '../shared/api';
import type { Language } from '../syllabus/config';
import { rupDisciplineName, rupPlans } from '../shared/rup';
import { api, ApiError } from './api';
import { errorText } from './labels';
import { navigate } from './router';
import { contentForSubject, subjectTerm, teacherSubjects, type TeacherSubject } from './teacherAssignments';
import { Modal } from './ui';
import InstructionDialog, { instructionLabels } from './InstructionDialog';
import './teacher-subjects.css';

const labels = {
  ru: { semester: 'Семестр:', institute: 'Институт:', department: 'Кафедра:', add: 'Новая дисциплина', choose: 'Выберите дисциплину из РУП', find: 'Код или название', create: 'Открыть редактор', cancel: 'Отмена', all: 'Все дисциплины', filled: 'Заполненные дисциплины', search: 'Поиск дисциплины:', searchHint: '(по наименованию или по коду)', list: 'Список дисциплин:', empty: 'В этом семестре дисциплин нет', open: 'Открываем редактор…', retry: 'Повторить', autumn: 'Осень', spring: 'Весна', summer: 'Лето', noInstitute: 'Нет доступных институтов', noDepartment: 'Нет доступных кафедр' },
  kk: { semester: 'Семестр:', institute: 'Институт:', department: 'Кафедра:', add: 'Жаңа пән', choose: 'Оқу жоспарынан пәнді таңдаңыз', find: 'Код немесе атау', create: 'Редакторды ашу', cancel: 'Бас тарту', all: 'Барлық пәндер', filled: 'Толтырылған пәндер', search: 'Пәнді іздеу:', searchHint: '(атауы немесе коды бойынша)', list: 'Пәндер тізімі:', empty: 'Бұл семестрде пәндер жоқ', open: 'Редактор ашылуда…', retry: 'Қайталау', autumn: 'Күз', spring: 'Көктем', summer: 'Жаз', noInstitute: 'Қолжетімді институт жоқ', noDepartment: 'Қолжетімді кафедра жоқ' },
  en: { semester: 'Semester:', institute: 'Institute:', department: 'Department:', add: 'New discipline', choose: 'Choose a discipline from the curriculum', find: 'Code or name', create: 'Open editor', cancel: 'Cancel', all: 'All disciplines', filled: 'Completed disciplines', search: 'Find a discipline:', searchHint: '(by name or code)', list: 'Disciplines:', empty: 'No disciplines in this semester', open: 'Opening editor…', retry: 'Retry', autumn: 'Autumn', spring: 'Spring', summer: 'Summer', noInstitute: 'No assigned institute', noDepartment: 'No assigned department' },
};

function academicTerm(item: TeacherSubject, language: Language) {
  const t = labels[language];
  const year = item.year;
  return `${t[item.term]} ${year}–${String(year + 1).slice(-2)}`;
}

export default function TeacherSubjects({ me, language, documentLanguage, active, onExpired }: {
  me: MeResponse; language: Language; documentLanguage: Language; active: boolean; onExpired(): void;
}) {
  const t = labels[language];
  const filterKey = `teacher-subject-filters:${me.user.id}`;
  const remembered = (() => {
    try { return JSON.parse(sessionStorage.getItem(filterKey) || '{}') as Record<string, string>; }
    catch { return {} as Record<string, string>; }
  })();
  const [syllabi, setSyllabi] = useState<SyllabusSummary[]>([]);
  const [departmentCodes, setDepartmentCodes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [retry, setRetry] = useState(0);
  const [term, setTerm] = useState(remembered.term || `${new Date().getMonth() >= 8 ? 'autumn' : 'spring'}:${new Date().getMonth() >= 8 ? new Date().getFullYear() : new Date().getFullYear() - 1}`);
  const [institute, setInstitute] = useState(remembered.institute || '');
  const [department, setDepartment] = useState(remembered.department || '');
  const [tab, setTab] = useState<'all' | 'filled'>(remembered.tab === 'filled' ? 'filled' : 'all');
  const [query, setQuery] = useState(remembered.query || '');
  const [opening, setOpening] = useState('');
  const [adding, setAdding] = useState(false);
  const [instructionOpen, setInstructionOpen] = useState(false);
  const instructionButton = useRef<HTMLButtonElement>(null);
  const [newQuery, setNewQuery] = useState('');
  const [newId, setNewId] = useState('');
  const [newYear, setNewYear] = useState(new Date().getMonth() >= 8 ? new Date().getFullYear() : new Date().getFullYear() - 1);
  const [newSemester, setNewSemester] = useState(1);

  useEffect(() => {
    try { sessionStorage.setItem(filterKey, JSON.stringify({ term, institute, department, tab, query })); } catch { /* Optional preferences. */ }
  }, [filterKey, term, institute, department, tab, query]);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    setLoading(true); setError(null);
    (async () => {
      const found: SyllabusSummary[] = [];
      for (let offset = 0; ; offset += 100) {
        const page = await api.list({ scope: 'mine', limit: 100, offset }, controller.signal);
        found.push(...page.items.filter(item => item.format === 'editor' && item.owner.id === me.user.id));
        if (offset + page.items.length >= page.total || page.items.length < 100) break;
      }
      if (!controller.signal.aborted) setSyllabi(found);
      try {
        const departments = await Promise.all(['CYB', 'SE', 'GPH'].map(code => api.departments(code, controller.signal)));
        if (!controller.signal.aborted) setDepartmentCodes(Object.fromEntries(departments.flatMap(page => page.items).map(item => [item.id, item.code])));
      } catch { /* The syllabus list remains usable if the reference directory is offline. */ }
    })().catch(cause => {
      if (controller.signal.aborted) return;
      if (cause instanceof ApiError && cause.status === 401) onExpired();
      else setError(cause);
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [active, me.user.id, onExpired, retry]);

  const subjects = useMemo(() => teacherSubjects(me.user.fullName, language, syllabi, departmentCodes), [me.user.fullName, language, syllabi, departmentCodes]);
  const availableTerms = useMemo(() => {
    const values = new Set(subjects.map(item => `${item.term}:${item.year}`));
    for (let year = 2025; year <= Math.max(2026, new Date().getFullYear()) + 2; year++) {
      for (const season of ['spring', 'summer', 'autumn']) values.add(`${season}:${year}`);
    }
    return [...values].sort((a, b) => Number(a.split(':')[1]) - Number(b.split(':')[1]) || ['spring', 'summer', 'autumn'].indexOf(a.split(':')[0]) - ['spring', 'summer', 'autumn'].indexOf(b.split(':')[0]));
  }, [subjects]);
  const selectedTerm = availableTerms.includes(term) ? term : availableTerms[0] || term;
  const byTerm = subjects.filter(item => `${item.term}:${item.year}` === selectedTerm);
  const institutes = [...new Set(byTerm.map(item => item.institute))];
  const selectedInstitute = institutes.includes(institute) ? institute : institutes[0] || '';
  const byInstitute = byTerm.filter(item => item.institute === selectedInstitute);
  const departments = [...new Set(byInstitute.map(item => item.department))];
  const selectedDepartment = departments.includes(department) ? department : departments[0] || '';
  const visible = byInstitute.filter(item => item.department === selectedDepartment && (tab === 'all' || !!item.syllabus) && `${item.code} ${item.name}`.toLocaleLowerCase(language).includes(query.trim().toLocaleLowerCase(language)));
  const [season, yearText] = selectedTerm.split(':');
  const year = Number(yearText);
  const plansForYear = rupPlans.filter(plan => plan.academicYearStart === newYear ||
    !rupPlans.some(other => other.code === plan.code && other.academicYearStart === newYear) &&
    plan.academicYearStart === Math.max(...rupPlans.filter(other => other.code === plan.code).map(other => other.academicYearStart)));
  const choices = plansForYear.flatMap(plan => plan.institute && plan.department ? plan.disciplines.filter(item => item.semester === newSemester)
    .map(item => ({ plan, item, label: `${item.code} ${rupDisciplineName(item, language)} · ${plan.code}` })) : []);
  const found = choices.filter(entry => entry.label.toLocaleLowerCase(language).includes(newQuery.trim().toLocaleLowerCase(language)));
  const chosen = choices.find(entry => entry.item.id === newId);

  async function open(item: TeacherSubject) {
    if (opening) return;
    setOpening(item.key); setError(null);
    try {
      let id = item.syllabus?.id;
      if (!id) {
        const departments = await api.departments(item.departmentCode);
        const departmentId = departments.items.find(entry => entry.code === item.departmentCode)?.id ?? me.user.departmentId ?? undefined;
        const content = contentForSubject(item, documentLanguage);
        const created = await api.create({ format: 'editor', language: documentLanguage, departmentId, content });
        id = created.id;
        setSyllabi(previous => [...previous, created]);
      }
      navigate(`#syllabus/${id}`);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onExpired();
      else setError(cause);
    } finally { setOpening(''); }
  }

  function addDiscipline() {
    if (!chosen) return;
    const { plan, item } = chosen;
    const targetTerm = subjectTerm(item.code, item.semester);
    const existing = subjects.find(subject => subject.code === item.code && subject.year === newYear && subject.semester === item.semester && subject.syllabus?.language === documentLanguage && subject.planId === plan.id);
    const subject: TeacherSubject = existing ?? {
      key: `rup:${item.id}:${targetTerm}:${newYear}`, code: item.code, name: rupDisciplineName(item, language), year: newYear,
      term: targetTerm, institute: plan.institute![language], department: plan.department![language],
      departmentCode: plan.code === '6B05208' ? 'GPH' : 'CYB', semester: item.semester,
      planId: plan.id, disciplineId: item.id,
    };
    setAdding(false); setNewId(''); setNewQuery('');
    setTerm(`${targetTerm}:${newYear}`);
    setInstitute(subject.institute); setDepartment(subject.department); setTab('all'); setQuery('');
    void open(subject);
  }

  return <div className="teacher-subjects">
    <div className="teacher-subject-filters">
      <label>{t.semester}<select value={selectedTerm} onChange={event => { setTerm(event.target.value); setInstitute(''); setDepartment(''); }}>
        {availableTerms.map(value => { const [season, year] = value.split(':'); return <option key={value} value={value}>{academicTerm({ term: season as TeacherSubject['term'], year: Number(year) } as TeacherSubject, language)}</option>; })}
      </select></label>
      <label>{t.institute}<select value={selectedInstitute} onChange={event => { setInstitute(event.target.value); setDepartment(''); }}>
        {institutes.length ? institutes.map(value => <option key={value}>{value}</option>) : <option value="">{t.noInstitute}</option>}
      </select></label>
      <label>{t.department}<select value={selectedDepartment} onChange={event => setDepartment(event.target.value)}>
        {departments.length ? departments.map(value => <option key={value}>{value}</option>) : <option value="">{t.noDepartment}</option>}
      </select></label>
      <button type="button" className="teacher-add-button" onClick={() => { setNewYear(year); setNewSemester(season === 'autumn' ? 1 : 2); setNewId(''); setNewQuery(''); setAdding(true); }}>{t.add}</button>
      <button ref={instructionButton} type="button" className="teacher-add-button" onClick={() => setInstructionOpen(true)}>{instructionLabels[language].title}</button>
    </div>
    {instructionOpen && <InstructionDialog userId={me.user.id} language={language} onClose={() => {
      setInstructionOpen(false);
      requestAnimationFrame(() => instructionButton.current?.focus());
    }} />}
    {adding && <Modal title={t.add} onClose={() => setAdding(false)}>
      <div className="teacher-add-dialog">
        <p>{t.choose}</p>
        <label>{language === 'en' ? 'Academic year' : language === 'kk' ? 'Оқу жылы' : 'Учебный год'}<select value={newYear} onChange={e => { setNewYear(Number(e.target.value)); setNewId(''); }}>
          {[...new Set([2025, 2026, newYear, new Date().getFullYear(), new Date().getFullYear() + 1, new Date().getFullYear() + 2])].sort().map(value => <option key={value} value={value}>{value}–{value + 1}</option>)}
        </select></label>
        <label>{language === 'en' ? 'Year of study and semester' : language === 'kk' ? 'Курс және семестр' : 'Курс и семестр'}<select value={newSemester} onChange={e => { setNewSemester(Number(e.target.value)); setNewId(''); }}>
          {Array.from({ length: 8 }, (_, i) => i + 1).map(value => <option key={value} value={value}>{language === 'en' ? `Year ${Math.ceil(value / 2)}` : `${Math.ceil(value / 2)} курс`} · {value % 2 ? t.autumn : t.spring} · {language === 'en' ? `Semester ${value}` : language === 'kk' ? `${value}-семестр` : `${value}-й семестр`}</option>)}
        </select></label>
        <p>{language === 'en' ? 'Semesters are numbered across all four years of study. Autumn is in the first calendar year of the academic year; spring is in the next.' : language === 'kk' ? 'Семестрлер барлық төрт оқу жылы бойынша нөмірленген. Күз — оқу жылының бірінші күнтізбелік жылында, көктем — келесі жылы.' : 'Нумерация семестров — за все 4 года обучения. Осень — в первом году выбранного учебного года, весна — в следующем.'}</p>
        <label>{t.find}<input autoFocus value={newQuery} onChange={event => { setNewQuery(event.target.value); setNewId(''); }} /></label>
        <select size={Math.min(7, Math.max(2, found.length))} value={newId} onChange={event => setNewId(event.target.value)} aria-label={t.choose}>
          <option value="" disabled>{t.choose}</option>
          {found.map(({ item, label }) => <option key={item.id} value={item.id}>{label}</option>)}
        </select>
        {chosen && <div className="teacher-add-details"><strong>{chosen.plan.institute![language]}</strong><span>{chosen.plan.department![language]}</span><span>{chosen.plan.code} {chosen.plan.name[language]} · {chosen.item.credits} кр. · {chosen.item.semester} сем.</span><span>{language === 'en' ? 'Source curriculum' : language === 'kk' ? 'Дереккөз ОЖЖ' : 'Источник: РУП'} {chosen.plan.academicYearStart}–{chosen.plan.academicYearStart + 1}</span></div>}
        <div className="teacher-add-actions"><button type="button" onClick={() => setAdding(false)}>{t.cancel}</button><button type="button" disabled={!chosen || !!opening} onClick={addDiscipline}>{t.create}</button></div>
      </div>
    </Modal>}
    <div className="teacher-subject-body">
      <aside className="teacher-subject-sidebar">
        <div className="teacher-subject-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'all'} onClick={() => setTab('all')}>{t.all}</button>
          <button type="button" role="tab" aria-selected={tab === 'filled'} onClick={() => setTab('filled')}>{t.filled}</button>
        </div>
        <div className="teacher-subject-search"><label htmlFor="subject-search">{t.search}<small>{t.searchHint}</small></label><input id="subject-search" value={query} onChange={event => setQuery(event.target.value)} /></div>
        <p className="teacher-subject-list-title">{t.list}</p>
        {loading ? <p className="teacher-subject-empty" role="status">…</p> : visible.length ? <div className="teacher-subject-list">
          {visible.map(item => <button type="button" key={item.key} onClick={() => void open(item)} disabled={!!opening}>
            <strong>{item.code}</strong> {item.name}{item.syllabus && <span aria-label="Силлабус сохранён">●</span>}
            <small>{item.semester} {language === 'en' ? 'semester' : 'семестр'}{item.syllabus ? ` · ${item.syllabus.language.toUpperCase()}` : ''}</small>
          </button>)}
        </div> : <p className="teacher-subject-empty">{t.empty}</p>}
        {opening && <p className="teacher-subject-empty" role="status">{t.open}</p>}
        {error != null && <div className="wf-error" role="alert">{errorText(error, language)} <button type="button" onClick={() => setRetry(value => value + 1)}>{t.retry}</button></div>}
      </aside>
      <div className="teacher-subject-blank">
        <h2>{language === 'en' ? 'Your syllabus workspace' : language === 'kk' ? 'Силлабуспен жұмыс' : 'Работа с силлабусами'}</h2>
        <p>{language === 'en' ? 'Open a discipline to continue a saved document or start from its curriculum data.' : language === 'kk' ? 'Сақталған құжатты жалғастыру немесе оқу жоспарының деректерімен бастау үшін пәнді таңдаңыз.' : 'Выберите дисциплину, чтобы продолжить сохранённый документ или начать с данных учебного плана.'}</p>
        <p>{language === 'en' ? 'Use “New discipline” to choose the academic year and semester, including the next semester. Changes are saved automatically; the document can be downloaded as Word.' : language === 'kk' ? '«Жаңа пән» арқылы оқу жылы мен семестрді, оның ішінде келесі семестрді таңдаңыз. Өзгерістер автоматты түрде сақталады. Құжатты Word форматында жүктеуге болады.' : 'В «Новой дисциплине» можно выбрать учебный год и семестр, в том числе следующий. Изменения сохраняются автоматически, готовый документ можно скачать в Word.'}</p>
        <p>{language === 'en' ? 'Edit your name, position and email next to the Syllabus button in your account.' : language === 'kk' ? 'Аты-жөніңізді, лауазымыңыз бен email мекенжайын жеке кабинетте «Силлабус» батырмасының жанында өзгертіңіз.' : 'ФИО, должность и email меняются в личном кабинете рядом с кнопкой «Силлабус».'}</p>
      </div>
    </div>
  </div>;
}
