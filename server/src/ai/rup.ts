import { rupDisciplineName, rupPlans } from '../../../shared/rup';
import type { SyllabusForm } from '../../../syllabus/ai';

// Пререквизиты и постреквизиты берутся из РУП (shared/rup.ts): явные из столбца «Пререквизитность» включаются всегда,
// любые дополнительные связи, предложенные моделью, отбрасываются.
// План находится по форме силлабуса (программа, учебный год, код дисциплины), клиент ничего лишнего не передаёт.
export interface RupItem { key: string; code: string; semester: number; name: string; elective?: boolean }
export type Rup = { status: 'none' } | { status: 'ok'; semester: number; before: RupItem[]; after: RupItem[]; mustBefore: string[]; mustAfter: string[] };

type Plan = (typeof rupPlans)[number];

const MAX_PER_LIST = 60;
// Практики и итоговая аттестация не бывают пререквизитами по теме дисциплины.
const SKIPPED = /^(AAP|ECA)/;
// Компонент по выбору («КВ» в русской записи цикла): студент может его не изучать.
const ELECTIVE = /(?:^|,\s*)КВ$/;

const normalize = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const codesOf = (value: string | undefined) => (value ?? '').split(/[\s,;]+/).filter(Boolean);

/** План РУП для программы из силлабуса: по коду программы или по точному названию, и только на тот же учебный год. */
function planOf(form: SyllabusForm): Plan | undefined {
  const program = normalize(form.program);
  if (!program) return undefined;
  const year = Number(form.academicYear.match(/\d{4}/)?.[0]);
  return rupPlans.find(item => (!year || year === item.academicYearStart) &&
    (program.includes(normalize(item.code)) || Object.values(item.name).some(name => normalize(name) === program)));
}

/** Делит дисциплины РУП на «до» и «после» дисциплины силлабуса. Если плана или самой дисциплины в нём нет, ИИ работает как раньше. */
export function rupCandidates(form: SyllabusForm): Rup {
  const plan = planOf(form);
  if (!plan) return { status: 'none' };

  // Дисциплину ищем по коду и семестру (код может повторяться, например иностранный язык), затем по коду и по названию.
  const target = normalize(form.discipline);
  const items = plan.disciplines;
  const own = items.find(item => form.code && item.code === form.code && item.semester === form.semester)
    ?? items.find(item => form.code && item.code === form.code)
    ?? items.find(item => [item.nameRu, item.nameKk, item.nameEn].some(name => normalize(name) === target));
  if (!own) return { status: 'none' };

  const name = (item: (typeof items)[number]) => rupDisciplineName(item, form.language);
  // Одна дисциплина может стоять в плане несколько раз (по семестрам): в списках оставляем её один раз.
  const unique = <T extends { code: string }>(list: T[]) => list.filter((item, index) => list.findIndex(other => other.code === item.code) === index);
  const usable = items.filter(item => item.code !== own.code && !SKIPPED.test(item.code));
  const earlier = unique(usable.filter(item => item.semester < own.semester).sort((a, b) => b.semester - a.semester));
  const later = unique(usable.filter(item => item.semester > own.semester).sort((a, b) => a.semester - b.semester));

  // Явные связи из РУП: что нужно изучить до этой дисциплины и для чего она сама нужна.
  const required = codesOf(own.prerequisites?.ru);
  const mustBefore = earlier.filter(item => required.includes(item.code)).map(name);
  const mustAfter = later.filter(item => codesOf(item.prerequisites?.ru).includes(own.code)).map(name);

  // Идентификаторы сквозные, чтобы список «после» не пересекался со списком «до».
  const entry = (item: (typeof items)[number], key: string): RupItem => ({ key, code: item.code, semester: item.semester, name: name(item), elective: ELECTIVE.test(item.cycle.ru) });
  const before = earlier.filter(item => !mustBefore.includes(name(item))).slice(0, MAX_PER_LIST).map((item, index) => entry(item, 'R' + (index + 1)));
  const after = later.filter(item => !mustAfter.includes(name(item))).slice(0, MAX_PER_LIST).map((item, index) => entry(item, 'R' + (before.length + index + 1)));
  return { status: 'ok', semester: own.semester, before, after, mustBefore, mustAfter };
}

/** Блок <rup> для запроса к модели. */
export function rupBlock(rup: Rup) {
  if (rup.status !== 'ok') return '';
  const list = (items: RupItem[]) => (items.length ? items.map(item => `${item.key} | ${item.semester} сем. | ${item.name}${item.elective ? ' | по выбору' : ''}`).join('\n') : 'нет');
  const must = (title: string, names: string[]) => (names.length ? `${title}: ${names.join('; ')}\n` : '');
  return `\n\n<rup>\nСеместр этой дисциплины: ${rup.semester}\n${must('Обязательные пререквизиты по РУП (уже включены, не повторяй)', rup.mustBefore)}${must('Обязательные постреквизиты по РУП (уже включены, не повторяй)', rup.mustAfter)}ДО неё (отсюда выбирай prerequisites):\n${list(rup.before)}\nПОСЛЕ неё (отсюда выбирай postrequisites):\n${list(rup.after)}\n</rup>`;
}

/** Заменяет идентификаторы из блока <rup> названиями дисциплин и добавляет обязательные связи из РУП. Если РУП нет, списки остаются как есть. */
export function resolveRup(_content: { prerequisites: string[]; postrequisites: string[] }, rup: Rup) {
  if (rup.status !== 'ok') return { prerequisites: [], postrequisites: [] };
  return { prerequisites: [...new Set(rup.mustBefore)], postrequisites: [...new Set(rup.mustAfter)] };
}
