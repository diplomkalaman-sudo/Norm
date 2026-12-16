import { WEEKS, type GenerateResult, type Source, type SyllabusForm, type WeekPlan } from '../../../syllabus/ai';
import { catalogRecordLink, MAX_BIBLIOGRAPHY_BOOKS, parseReadingReferences } from '../../../shared/library-links';
import { findBooks, verifyRecordLinks, type Book, type BookLocation } from './library';
import { databaseBooks, historyBooks, kazakhBooks, mathematicsBooks } from './repository-books';
import { repositoryReadingPlan } from './reading-plan';

// ИИ выбирает издания из проверенного списка. Страницы определяет сервер.
export interface Candidate extends Book { key: string }

const recentYear = () => new Date().getFullYear() - 10;
const MAX_CANDIDATES = 40;

const queryPrompt = (form: SyllabusForm) => `Подбери 4 короткие поисковые фразы (по 1–3 слова) для каталога вузовской библиотеки по дисциплине «${form.discipline}»${form.program ? ` (программа: ${form.program})` : ''}. Две фразы на русском, одну на английском, одну на казахском. По одной фразе в строке, без нумерации и пояснений.`;

function parseQueries(text: string, form: SyllabusForm) {
  const lines = text.split('\n').map(line => line.replace(/^[\s\-–—*\d.)]+/, '').replace(/["«»]/g, '').trim()).filter(line => line && line.length <= 60);
  const specific = databaseCourse(form.discipline) ? databaseQueries : history.test(form.discipline) ? historyQueries : languageQueries(form.discipline);
  const simplified=form.discipline.replace(/[()«»]/g,' ').replace(/\s+/g,' ').trim();
  return [...new Set([...specific, simplified, ...lines, ...terms(simplified).slice(0,2)])].slice(0, 5);
}

const databasePattern = /баз[\p{L}]*\s+данн|\b(?:sql|database|databases)\b|(?<!\p{L})(?:бд|субд)(?!\p{L})|дерек[\p{L}]*\s*қор/iu;
const databaseCourse = (discipline: string) => databasePattern.test(discipline);
const mathematicsI = (form: SyllabusForm) => /^(?:математика|mathematics)\s*[-–]?\s*(?:i|1)$/iu.test(form.discipline.trim());
const databaseQueries = ['базы данных', 'проектирование баз данных', 'защита баз данных', 'database'];
const history = /истори\p{L}*\s+казахстан|қазақстан\s+тарих|history of kazakhstan/iu;
const historyQueries = ['Қазақстан тарихы', 'история Казахстана', 'қазақ хандығы'];
const terms=(value:string)=>(value.toLocaleLowerCase().match(/\p{L}{5,}/gu)||[])
  .filter(word=>!/^(?:основ|введен|қазақст|учеб|технолог|систем|дисциплин)$/.test(word))
  .map(word=>word.slice(0,6));
const kazakh = /қазақ\s+(?:\(орыс\)\s+)?(?:тіл|сөз)|казахск[\p{L}\s()]* язык|kazakh\s+(?:\([^)]+\)\s+)?language/iu;
const russian = /русск[\p{L}\s()]* язык|орыс тіл|russian language/iu;
function languageQueries(discipline:string) {
  if(kazakh.test(discipline))return ['кәсіби қазақ тілі','қазақ тілі','деловой казахский','казахский язык'];
  if(russian.test(discipline))return ['русский язык','деловой русский язык','инженерная коммуникация'];
  return [];
}
const narrowField = (description:string) => /(?:факультеті|университет|students|студент)[^/.]*(?:биологи|геолог|эконом|медицин)|тілі\s*:\s*экономика|словарь терминов (?:разведочной|нефтяной)/iu.test(description);

/** Для курса по БД общий учебник по ИБ не заменяет профильную литературу. */
export function relevantLibraryBook(book: Book, form: Pick<SyllabusForm, 'discipline'>) {
  if(kazakh.test(form.discipline))return !narrowField(book.description) &&
    (kazakh.test(book.description)||/қазақша үйрен/iu.test(book.description));
  if(russian.test(form.discipline))return !narrowField(book.description) && russian.test(book.description);
  if(history.test(form.discipline))return history.test(book.description.split(' / ')[0]+' '+book.discipline)||
    /қазақ хандығ|казахское ханство|истори\p{L}* казахского народа/iu.test(book.description.split(' / ')[0]);
  if (!databaseCourse(form.discipline)) return true;
  if (/правов|интеллектуальн.*собственност|юридич/i.test(book.description) && !/правов|юридич/i.test(form.discipline)) return false;
  return databasePattern.test(book.description + ' ' + book.discipline);
}

export function broaderLibraryQueries(form: Pick<SyllabusForm, 'discipline' | 'program'>) {
  if (databaseCourse(form.discipline)) return [...databaseQueries];
  if (history.test(form.discipline)) return historyQueries;
  if(languageQueries(form.discipline).length)return languageQueries(form.discipline);
  const program = form.program.replace(/^\s*\d[A-ZА-Я]?\d*\s*[-–—]?\s*/i, '').trim();
  const security = /пентест|хакинг|кибер|безопасност|pentest|penetration|cyber|security/i.test(form.discipline);
  return [...(security ? ['информационная безопасность', 'кибербезопасность', 'хакинг'] : []), ...(!security && !/безопасност|security|қауіпсіз/i.test(program) ? [program] : [])]
    .filter(value => value && value.length <= 100)
    .filter((value, index, all) => all.findIndex(other => other.toLowerCase() === value.toLowerCase()) === index);
}

/** Кандидаты из каталога или null, если каталог недоступен. suggest — вызов модели для подбора поисковых фраз. */
export async function libraryCandidates(form: SyllabusForm, suggest: (prompt: string) => Promise<string>): Promise<Candidate[] | null> {
  const fallback=history.test(form.discipline)?historyBooks:kazakh.test(form.discipline)?kazakhBooks:databaseCourse(form.discipline)?databaseBooks:mathematicsI(form)?mathematicsBooks:[];
  const candidates=(books:Book[])=>books.map((book,index)=>({...book,key:'L'+(index+1)}));
  const timeout=fallback.length?7000:undefined;
  let text = '';
  try { text = await suggest(queryPrompt(form)); } catch (error) { console.error('Не удалось получить поисковые фразы для каталога', error); }
  try {
    const queries=parseQueries(text, form);
    let books = (await findBooks(queries,timeout)).filter(book => relevantLibraryBook(book, form));
    // A specialised course name may not occur in a catalogue title. Broaden to
    // its academic field while still accepting descriptions only from the library.
    const broader = broaderLibraryQueries(form).filter(query=>!queries.includes(query));
    if (books.length < 2 && broader.length) {
      try {
        const extra = (await findBooks(broader,timeout)).filter(book => relevantLibraryBook(book, form));
        books = [...new Map([...books, ...extra].map(book => [book.id, book])).values()];
      } catch (error) { if (!books.length) throw error; }
    }
    // Свежие издания идут первыми: основная литература должна быть не старше 10 лет.
    const recent = recentYear();
    const isLanguage=languageQueries(form.discipline).length>0;
    const rank=(book:Book)=>Number(book.year>=recent)*4+(isLanguage?Number(/ақпараттық-телекоммуникац|инженерн|научно-техническ/iu.test(book.description))*3+Number(/іскер[іи]|делов|^кәсіби/iu.test(book.description))*2+Number(!!book.discipline):0);
    const ordered = books.sort((a,b)=>rank(b)-rank(a));
    const linked=await verifyRecordLinks(ordered.slice(0, MAX_CANDIDATES));
    const isbn=(book:Book)=>/ISBN\s*([\d-]+[\dX])/i.exec(book.description)?.[1].replaceAll('-','');
    const indexed=new Set(fallback.map(isbn).filter(Boolean));
    return candidates([...linked.filter(book=>!indexed.has(isbn(book))).slice(0,MAX_CANDIDATES-fallback.length),...fallback]);
  } catch (error) {
    console.error('Каталог библиотеки недоступен', error);
    return fallback.length?candidates(fallback):null;
  }
}

/** Блок <library> для запроса к модели. */
export function libraryBlock(candidates: Candidate[] | null) {
  if (!candidates?.length) return '';
  const lines = candidates.map(book => {
    const topics=book.locations?.flatMap(location=>location.topics.slice(0,3))??book.topics;
    return [book.key, book.year, book.kind, book.electronic ? 'электронная версия' : `экз. ${book.copies}`,
      book.discipline&&`дисциплина библиотеки: ${book.discipline}`,book.description.slice(0,230),
      topics&&`подтверждённые темы: ${topics.join(', ')}`].filter(Boolean).join(' | ');
  });
  return `\n\n<library>\n${lines.join('\n')}\n</library>`;
}

/** Заменяет идентификаторы, выбранные моделью, готовыми описаниями из каталога и нумерует их сквозно. */
export function resolveLiterature(literature: { main: string[]; additional: string[] }, candidates: Candidate[] | null, form?:Pick<SyllabusForm,'discipline'>, language: SyllabusForm['language']='ru', additionalLimit=2) {
  const byKey = new Map((candidates ?? []).map(book => [book.key, book]));
  const used = new Set<string>();
  const usedUrls = new Set<string>();
  const sources: Source[] = [];
  const numbers = new Map<string, number>();
  let number = 0;
  const pick = (items: string[], max: number, recentOnly: boolean) => items.flatMap(item => {
    if (typeof item !== 'string') return [];
    const book = byKey.get(item.match(/\bL\d+\b/i)?.[0].toUpperCase() ?? '');
    const url=book&&catalogRecordLink(book.url);
    if (!book || !url || used.has(book.key) || usedUrls.has(url) || used.size >= MAX_BIBLIOGRAPHY_BOOKS || (recentOnly && book.year < recentYear())) return [];
    if ((recentOnly ? mainCount : additionalCount) >= max) return [];
    used.add(book.key);
    usedUrls.add(url);
    if (recentOnly) mainCount++; else additionalCount++;
    const pdfPages=book.locations&&Object.fromEntries(book.locations.map(location=>[parseInt(location.pages,10),location.pdfPage]));
    sources.push({ title: book.description.slice(0, 140), url, ...(pdfPages?{pdfPages}:{}) });
    numbers.set(book.key, ++number);
    return [`${number}. ${book.description}`];
  });
  let mainCount = 0, additionalCount = 0;
  const isLanguage=form&&languageQueries(form.discipline).length>0;
  const confirmed=(candidates??[]).filter(book=>!form||relevantLibraryBook(book,form));
  const main = pick(literature.main, 4, true);
  const useConfirmedDefaults=isLanguage||confirmed.some(book=>book.id.startsWith('repository:'));
  if(!main.length&&useConfirmedDefaults)main.push(...pick(confirmed.filter(book=>book.year>=recentYear()).slice(0,3).map(book=>book.key),4,true));
  const additional = pick(literature.additional, additionalLimit, false);
  if(useConfirmedDefaults&&additional.length<additionalLimit){
    const indexed=confirmed.filter(book=>book.locations);
    const defaults=additional.length?indexed:confirmed;
    additional.push(...pick(defaults.filter(book=>!used.has(book.key)).map(book=>book.key),additionalLimit,false));
  }
  const booksByNumber=new Map([...numbers].map(([key,no])=>[no,byKey.get(key)!]));
  const references = (value: string, topic?:string) => {
    const cited = new Set(value.split(/;|,(?=\s*\[?L?\d)/i).flatMap(part => {
      const match = /^\s*(?:\[(L?\d+)\]|(L\d+))([^\[\]]*)$/i.exec(part);
      if (!match) return [];
      const key = (match[1] || match[2]).toUpperCase();
      const index = key.startsWith('L') ? numbers.get(key) : [...numbers.values()].find(n => n === Number(key));
      const book=index?booksByNumber.get(index):undefined;
      return index && book && (topic===undefined || bookCoversTopic(book,topic)) ? [index] : [];
    }));
    if(topic)for(const [index,book] of booksByNumber){
      if(book.locations?.some(location=>matchesTopic(location.topics,topic)))cited.add(index);
    }
    return [...cited].flatMap(index=>{
      const locations=topic?booksByNumber.get(index)?.locations?.filter(location=>matchesTopic(location.topics,topic)).slice(0,2):[];
      return locations?.length?locations.map(location=>readingReference(index,location,language)):[`[${index}]`];
    }).join('; ');
  };
  return { literature: { main, additional }, sources, references, selected: (candidates ?? []).filter(book => used.has(book.key)) };
}

function readingReference(index:number,location:BookLocation,language:SyllabusForm['language']){
  const pages={ru:`стр. ${location.pages}`,kk:`${location.pages}-б.`,en:`${location.pages.includes('–')?'pp.':'p.'} ${location.pages}`}[language];
  return `[${index}] ${location.section?`§ ${location.section}, `:''}${pages}`;
}

function matchesTopic(terms:readonly string[],topic:string){
  const normalized=' '+topic.toLocaleLowerCase().normalize('NFKC').replace(/[‐‑‒–—−]/g,'-').replace(/ё/g,'е').replace(/\s+/g,' ').trim()+' ';
  return terms.some(term=>normalized.includes(term));
}

export function bookCoversTopic(book:Book,topic:string){
  return (!book.topics && !book.locations)||matchesTopic(book.topics??[],topic)
    || !!book.locations?.some(location=>matchesTopic(location.topics,topic));
}

export function weekTopics(week:WeekPlan){
  return [week.lecture,week.practice,week.lab,week.selfStudy].join(' ');
}

export async function generateLibraryOnly(form:SyllabusForm,candidates?:Candidate[]|null):Promise<GenerateResult>{
  const plan=repositoryReadingPlan(form);
  const topics=new Map(form.notes.split('\n').flatMap(line=>{
    const match=/^(\d{1,2})\.\s+(.+)/u.exec(line);
    return match?[[Number(match[1]),match[2]] as const]:[];
  }));
  plan?.weeks.forEach((week,index)=>topics.set(index+1,weekTopics(week)));
  const books=candidates===undefined?await libraryCandidates(form,async()=> ''):candidates;
  const special=databaseCourse(form.discipline)||history.test(form.discipline)||languageQueries(form.discipline).length>0;
  const requestedTopics=[...topics.values()];
  const scored=(books||[]).map(book=>({
    ...book,
    score:terms(form.discipline).filter(term=>book.description.toLocaleLowerCase().includes(term)).length,
    covered:requestedTopics.filter(topic=>book.locations?.some(location=>matchesTopic(location.topics,topic))),
  })).filter(book=>special||book.score>0||book.covered.length>0||mathematicsI(form)&&book.id.startsWith('repository:'));
  const take=(pool:typeof scored, count:number)=>{
    const remaining=new Set(requestedTopics);
    const chosen:typeof scored=[];
    while(chosen.length<count&&pool.length){
      const coverage=(book:typeof scored[number])=>book.covered.filter(topic=>remaining.has(topic)).length;
      pool.sort((a,b)=>coverage(b)-coverage(a)||b.covered.length-a.covered.length||b.score-a.score);
      const book=pool.shift()!;
      chosen.push(book);
      book.covered.forEach(topic=>remaining.delete(topic));
    }
    return chosen;
  };
  const historyCourse=history.test(form.discipline);
  const usable=historyCourse&&scored.some(book=>book.covered.length)
    ? scored.filter(book=>!book.locations||book.covered.length>0)
    : scored;
  const recent=take(usable.filter(book=>book.year>=recentYear()),4);
  const additionalLimit=historyCourse?4:2;
  const extra=take(usable.filter(book=>!recent.includes(book)),additionalLimit);
  const resolved=resolveLiterature({main:recent.map(b=>b.key),additional:extra.map(b=>b.key)},usable,undefined,form.language,additionalLimit);
  const weeks=Array.from({length:WEEKS},(_,i)=>{
    const topic=topics.get(i+1);
    const references=topic?parseReadingReferences(resolved.references('',topic)):[];
    const literature=references.filter(ref=>ref.page&&resolved.sources[ref.number-1]?.pdfPages?.[ref.page])
      .map(ref=>`[${ref.number}] ${ref.locator}`).join('; ');
    return {...(plan?.weeks[i]??{lecture:'',practice:'',lab:'',selfStudy:'',deadline:''}),literature};
  });
  return {
    content:{goal:'',objectives:'',description:[],outcomes:{know:[],able:[],skills:[]},prerequisites:[],postrequisites:[],
      examType:plan?.examType??'',weeks,literature:resolved.literature},
    sources:resolved.sources,searches:0,warnings:books===null?['libraryUnavailable']:resolved.sources.length?[]:['noLibrary'],
  };
}
