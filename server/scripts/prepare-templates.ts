/**
 * Размечает оригинальные шаблоны Ф КазНИТУ 703-08 (public/templates/*.docx)
 * метками docxtemplater ({institute}, {#lecturers}…{/lecturers} и т. д.)
 * и сохраняет результат в server/templates/.
 *
 * Запуск: npm run templates -w server
 *
 * Оригинальный текст каждого заменённого поля (подчёркивания, «Ф.И.О.» и т. п.)
 * сохраняется в syllabus-<язык>.fields.json: если поле не заполнено,
 * в документ подставляется этот исходный текст, и бланк выглядит как оригинал.
 *
 * Если университет обновит шаблон, достаточно заменить файл в public/templates
 * и перезапустить скрипт; при несовпадении разметки он сообщит, что не нашёл.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PizZip from 'pizzip';
import {
  cellsWithGrid,
  characterSizes,
  createParagraphLike,
  createRun,
  descendants,
  elementChildren,
  insertAfter,
  paragraphRuns,
  paragraphSizedRPr,
  paragraphText,
  parseXml,
  remove,
  replaceTextRange,
  rowCells,
  runProperties,
  runSize,
  serializeXml,
  setCellText,
  setRunFormatting,
  setTableColumnWidths,
  tableRows,
} from '../src/documents/ooxml';
import { ASSESSMENT_ROWS, CRITERIA, CRITERION_LEVELS, type Language } from '../../shared/syllabus';

const here = path.dirname(fileURLToPath(import.meta.url));
const SOURCE_DIR = path.resolve(here, '../../syllabus/templates');
const TARGET_DIR = path.resolve(here, '../templates');

const SCHEDULE_FIELDS = ['lecture', 'practice', 'lab', 'independentWork', 'literature', 'deadline'] as const;
const UNDERSCORES_ONLY = /^[\s_]*_[\s_]*$/;

interface LanguageSpec {
  institute: RegExp;
  department: RegExp;
  approvalDate: RegExp;
  syllabusHeading: RegExp;
  cycle: RegExp;
  course: RegExp;
  years: RegExp;
  city: RegExp;
  lecturerHeading: RegExp;
  instructorHeading: RegExp;
  goal: RegExp;
  objectives: RegExp;
  /** Абзац с названием программы в кавычках и (необязательно) продолжением. */
  program: { paragraph: RegExp; pattern: RegExp; tags: string[] };
  /** Абзац с хвостом после программы, если он отдельный (казахский шаблон). */
  programTail?: { paragraph: RegExp; pattern: RegExp };
  outcomesHeading: RegExp;
  outcomes: [RegExp, RegExp, RegExp];
  finalExam: RegExp;
  meeting: { paragraph: RegExp; pattern: RegExp; tags: string[] }[];
  head: { paragraph: RegExp; pattern: RegExp; next?: boolean };
  compiler: { paragraph: RegExp; pattern: RegExp; next?: boolean };
  coordinatedHeading: RegExp;
  coordinatorLine: RegExp;
}

const SPECS: Record<Language, LanguageSpec> = {
  ru: {
    institute: /^\s*(Институт\s*_+)/,
    department: /^\s*(Кафедра\s*_+)/,
    approvalDate: /(«_+»\s*_+20_+г\.)/,
    syllabusHeading: /^\s*СИЛЛАБУС\s*$/,
    cycle: /дисциплины(\s*_+),\s*(_+)\s*\((_\/_\/_\/_)\)/,
    course: /Курс\s*(_+),\s*семестр\s*(_+)/,
    years: /(20_+)\s*-\s*(20_+)\s*учебный год/,
    city: /Алматы\s+(20_+)/,
    lecturerHeading: /Лектор\(ы\)/,
    instructorHeading: /практические\/лабораторные\s+занятия/,
    goal: /^\s*Цель:/,
    objectives: /^\s*Задача:/,
    program: { paragraph: /Курс предназначен/, pattern: /«(_+)»(\s*_+)/, tags: ['programFull', 'programTail'] },
    outcomesHeading: /Результаты обучения/,
    outcomes: [/^\s*Знать:/, /^\s*Уметь:/, /^\s*Владеть навыками:/],
    finalExam: /Итоговый экзамен(\s*_+)/,
    meeting: [
      {
        paragraph: /Рассмотрено и одобрено на заседании кафедры/,
        pattern: /кафедры\s+(_+)\s+протокол\s+№(_+)\s+от\s+(«_+»\s*_+\s*20_+\s*г\.)(\s+\(название кафедры\))/,
        tags: ['meetingDepartment', 'meetingProtocol', 'meetingDate', 'meetingDepartmentHint'],
      },
    ],
    head: { paragraph: /^\s*Заведующий кафедрой/, pattern: /(Ф\.И\.О\.)/ },
    compiler: { paragraph: /^\s*Составитель/, pattern: /(Ф\.И\.О\.)/ },
    coordinatedHeading: /^\s*Согласовано:/,
    coordinatorLine: /^\s*_{5,}\s+(_{5,})\s*$/,
  },
  kk: {
    institute: /^\s*(_+\s*институты)/,
    department: /^\s*(_+\s*кафедрасы)/,
    approvalDate: /(«_+»\s*_+\s*20_+ж\.)/,
    syllabusHeading: /^\s*СИЛЛАБУС\s*$/,
    cycle: /циклы(\s*_+),\s*(_+)\s*\((_\/_\/_\/_)\)/,
    course: /^\s*(_+)\s*курс,\s*(_+)\s*семестр/,
    years: /(20_+)\s*-\s*(20_+)\s*оқу жылы/,
    city: /Алматы\s+(20_+)/,
    lecturerHeading: /Лектор\s*\(-лар\)/,
    instructorHeading: /Практикалық\/зертханалық жұмысты жүргізетін/,
    goal: /^\s*Мақсаты:/,
    objectives: /^\s*Міндеті:/,
    program: { paragraph: /^\s*Курс\s*«_+»/, pattern: /«(_+)»/, tags: ['programFull'] },
    programTail: { paragraph: /арналған\s*_+/, pattern: /арналған(\s*_+)/ },
    outcomesHeading: /Оқу нәтижелері/,
    outcomes: [/^\s*Білуі керек:/, /^\s*Істей алуы керек:/, /^\s*Дағдыларды меңгеру:/],
    finalExam: /Қорытынды емтихан(\s*_+)/,
    meeting: [
      { paragraph: /кафедрасының отырысында/, pattern: /^\s*(_+)\s*кафедрасының/, tags: ['meetingDepartment'] },
      {
        paragraph: /жылғы/,
        pattern: /(20_+\s*жылғы\s*«_+»\s*_+)\s*№ ( {3,}) хаттама/,
        tags: ['meetingDate', 'meetingProtocol'],
      },
    ],
    head: { paragraph: /^\s*Кафедра меңгерушісі/, pattern: /(Т\.А\.Ә)/ },
    compiler: { paragraph: /^\s*Құрастырушы/, pattern: /(Т\.А\.Ә)/ },
    coordinatedHeading: /^\s*Келісілді:/,
    coordinatorLine: /^\s*_{5,}\s+(_{5,})\s*$/,
  },
  en: {
    institute: /^\s*(Institute\s*_+)/,
    department: /^\s*(Department\s*_+)/,
    approvalDate: /(«_+»\s*_+202_+)/,
    syllabusHeading: /^\s*SYLLABUS\s*$/,
    cycle: /cycle(\s*_+),\s*(_+)\s*\((_\/_\/_\/_)\)/,
    course: /Course\s*(_+),\s*semester\s*(_+)/,
    years: /(20_+)\s*-\s*(20_+)\s*academic year/,
    city: /Almaty\s+(20_+)/,
    lecturerHeading: /^\s*Lecturer:/,
    instructorHeading: /Instructor\(s\), conducting/,
    goal: /^\s*Purpose:/,
    objectives: /^\s*Objective:/,
    program: { paragraph: /Course is intended/, pattern: /«(_+)»(\s*_+)/, tags: ['programFull', 'programTail'] },
    outcomesHeading: /Learning outcomes/,
    outcomes: [/^\s*Know:/, /^\s*Be able to:/, /^\s*Have skills:/],
    finalExam: /Final exam(\s*_+)/,
    meeting: [
      { paragraph: /^\s*Considered at the meeting of/, pattern: /of\s+(_+)\s+Department/, tags: ['meetingDepartment'] },
      { paragraph: /^\s*Minutes #/, pattern: /#(_+)\s+dated\s+(«_+»\s*_+,\s*20_+)/, tags: ['meetingProtocol', 'meetingDate'] },
    ],
    head: { paragraph: /^\s*Head of the department/, pattern: /(Full name)/ },
    compiler: { paragraph: /^\s*Syllabus designer/, pattern: /(Full name)/, next: true },
    coordinatedHeading: /^\s*Coordinated:/,
    coordinatorLine: /^\s*\d\.\s+_{5,}\s+(_{5,})\s*$/,
  },
};

/**
 * Исходный текст поля печатается одним прогоном с размером шрифта метки.
 * Если подчёркивания в оригинале были мельче, укорачиваем их, чтобы строка
 * пустого бланка не стала длиннее и не переносилась.
 */
function scaleUnderscores(text: string, sizes: number[], targetSize: number): string {
  let out = '';
  for (let i = 0; i < text.length; ) {
    if (text[i] !== '_') {
      out += text[i++];
      continue;
    }
    let j = i;
    while (j < text.length && text[j] === '_' && sizes[j] === sizes[i]) j++;
    out += '_'.repeat(Math.max(1, Math.round(((j - i) * sizes[i]) / targetSize)));
    i = j;
  }
  return out;
}

class TemplateBuilder {
  readonly fallbacks: Record<string, string> = {};
  private readonly tables: Element[];

  constructor(
    readonly language: Language,
    readonly doc: Document,
  ) {
    this.tables = descendants(doc, 'w:tbl');
    if (this.tables.length !== 9) throw new Error(`[${language}] ожидалось 9 таблиц, найдено ${this.tables.length}`);
  }

  private paragraphs(): Element[] {
    return descendants(this.doc, 'w:p');
  }

  /** Абзац, текст которого подходит под шаблон; поиск начинается после after. */
  find(pattern: RegExp, after?: Element): Element {
    const all = this.paragraphs();
    const from = after ? all.indexOf(after) + 1 : 0;
    const found = all.slice(from).find((p) => pattern.test(paragraphText(p)));
    if (!found) throw new Error(`[${this.language}] не найден абзац ${pattern}`);
    return found;
  }

  /** Заменяет группы совпадения на метки; без групп — всё совпадение. */
  replace(p: Element, pattern: RegExp, tags: string[], fallbackKeys: string[] = tags) {
    const text = paragraphText(p);
    const match = new RegExp(pattern.source, pattern.flags.replace('d', '') + 'd').exec(text);
    if (!match?.indices) throw new Error(`[${this.language}] в абзаце «${text.trim().slice(0, 80)}» не найдено ${pattern}`);
    const ranges = match.length > 1 ? tags.map((_, index) => match.indices![index + 1]) : [match.indices[0]];
    if (ranges.some((range) => !range)) throw new Error(`[${this.language}] не все группы ${pattern} найдены`);
    const sizeFrom = paragraphSizedRPr(p);
    const sizes = characterSizes(p);
    for (let index = ranges.length - 1; index >= 0; index--) {
      const [start, end] = ranges[index]!;
      const run = replaceTextRange(p, start, end, `{${tags[index]}}`);
      setRunFormatting(run, { sizeFrom });
      this.fallbacks[fallbackKeys[index]] = scaleUnderscores(text.slice(start, end), sizes.slice(start, end), runSize(run));
    }
  }

  /** Дописывает метку в конец абзаца обычным (не жирным) шрифтом. */
  append(p: Element, tag: string, prefix = ' ') {
    const runs = paragraphRuns(p);
    const run = createRun(this.doc, `${prefix}{${tag}}`, runProperties(runs[runs.length - 1]));
    setRunFormatting(run, { bold: false, sizeFrom: paragraphSizedRPr(p) });
    insertAfter(run, runs[runs.length - 1]);
    this.fallbacks[tag] = '';
  }

  /** Обычный абзац основного текста: оформление образца, без жирного. */
  bodyParagraph(reference: Element, text: string): Element {
    const p = createParagraphLike(reference, text, paragraphSizedRPr(reference));
    setRunFormatting(paragraphRuns(p)[0], { bold: false, italic: false });
    return p;
  }

  /** Вставляет повторяемый абзац {#loop}{text}{/loop} после anchor. */
  paragraphLoopAfter(anchor: Element, reference: Element, loop: string) {
    const open = this.bodyParagraph(reference, `{#${loop}}`);
    const item = this.bodyParagraph(reference, '{text}');
    const close = this.bodyParagraph(reference, `{/${loop}}`);
    insertAfter(open, anchor);
    insertAfter(item, open);
    insertAfter(close, item);
    this.fallbacks[`${loop}.text`] = '';
    return close;
  }

  /** Оборачивает блок [first … last] в цикл по абзацам. */
  wrapLoop(first: Element, last: Element, loop: string) {
    const open = createParagraphLike(first, `{#${loop}}`);
    const close = createParagraphLike(first, `{/${loop}}`);
    first.parentNode!.insertBefore(open, first);
    insertAfter(close, last);
  }

  cell(table: number, row: number, column: number): Element {
    const tc = rowCells(tableRows(this.tables[table])[row])[column];
    if (!tc) throw new Error(`[${this.language}] нет ячейки ${table}:${row}:${column}`);
    return tc;
  }

  cellParagraph(table: number, row: number, column: number): Element {
    return elementChildren(this.cell(table, row, column), 'w:p')[0];
  }

  setCell(table: number, row: number, column: number, tag: string, align?: 'center') {
    setCellText(this.cell(table, row, column), `{${tag}}`, { plain: true, align });
    this.fallbacks[tag] = '';
  }

  build() {
    const spec = SPECS[this.language];

    // ----- Титульный лист -----
    this.replace(this.find(spec.institute), spec.institute, ['institute']);
    this.replace(this.find(spec.department), spec.department, ['department']);
    const director = this.find(/^\s*_{5,}\s+_{5,}\s*$/);
    this.replace(director, /^\s*_{5,}\s+(_{5,})/, ['directorName']);
    this.replace(this.find(spec.approvalDate), spec.approvalDate, ['approvalDate']);

    const heading = this.find(spec.syllabusHeading);
    const discipline = this.find(UNDERSCORES_ONLY, heading);
    const program = this.find(UNDERSCORES_ONLY, discipline);
    this.replace(discipline, /(_+)/, ['disciplineFull']);
    this.replace(program, /(_+)/, ['programTitle']);
    this.replace(this.find(spec.cycle), spec.cycle, ['cycle', 'credits', 'creditsDistribution']);
    this.replace(this.find(spec.course), spec.course, ['course', 'semester']);
    this.replace(this.find(spec.years), spec.years, ['yearStart', 'yearEnd']);
    this.replace(this.find(spec.city), spec.city, ['cityYear']);

    // ----- 1. Преподаватели: блок повторяется для каждого преподавателя -----
    const teacherBlocks: [RegExp, number, string][] = [
      [spec.lecturerHeading, 0, 'lecturers'],
      [spec.instructorHeading, 1, 'instructors'],
    ];
    for (const [headingPattern, table, loop] of teacherBlocks) {
      const name = this.find(UNDERSCORES_ONLY, this.find(headingPattern));
      this.replace(name, /(_+)/, ['fullNamePosition'], [`${loop}.fullNamePosition`]);
      this.replace(this.cellParagraph(table, 0, 0), /(_{3,})/, ['office'], [`${loop}.office`]);
      this.replace(this.cellParagraph(table, 0, 1), /(_{3,})/, ['officeHours'], [`${loop}.officeHours`]);
      this.append(this.cellParagraph(table, 1, 1), 'email');
      delete this.fallbacks.email;
      this.fallbacks[`${loop}.email`] = '';
      this.wrapLoop(name, this.tables[table], loop);
    }

    // ----- 2. Пре- и постреквизиты -----
    this.setCell(2, 0, 1, 'prerequisites');
    this.setCell(2, 1, 1, 'postrequisites');

    // ----- 3. Цель и задачи -----
    this.append(this.find(spec.goal), 'goal');
    const objectives = this.find(spec.objectives);

    // ----- 4. Описание курса -----
    const programLine = this.find(spec.program.paragraph);
    this.replace(programLine, spec.program.pattern, spec.program.tags);
    let descriptionStart = programLine;
    if (spec.programTail) {
      const tail = this.find(spec.programTail.paragraph, programLine);
      this.replace(tail, spec.programTail.pattern, ['programTail']);
      descriptionStart = tail;
    }
    this.paragraphLoopAfter(objectives, programLine, 'objectives');

    const outcomesHeading = this.find(spec.outcomesHeading, descriptionStart);
    const all = this.paragraphs();
    const blanks = all
      .slice(all.indexOf(descriptionStart) + 1, all.indexOf(outcomesHeading))
      .filter((p) => UNDERSCORES_ONLY.test(paragraphText(p)));
    if (!blanks.length) throw new Error(`[${this.language}] не найдены строки описания курса`);
    this.paragraphLoopAfter(blanks[blanks.length - 1], programLine, 'descriptionParagraphs');
    blanks.forEach(remove);

    // ----- 5. Результаты обучения -----
    const outcomeLoops = ['knowledge', 'skills', 'abilities'];
    spec.outcomes.forEach((pattern, index) => {
      const label = this.find(pattern, outcomesHeading);
      const items: Element[] = [];
      for (let p = this.paragraphs()[this.paragraphs().indexOf(label) + 1]; p && /^\s*[-–—]\s*_+\s*$/.test(paragraphText(p)); ) {
        items.push(p);
        const list = this.paragraphs();
        p = list[list.indexOf(p) + 1];
      }
      if (!items.length) throw new Error(`[${this.language}] нет пунктов после ${pattern}`);
      const [first, ...rest] = items;
      const text = paragraphText(first);
      const dash = /[-–—]/.exec(text)![0];
      const start = text.indexOf(dash);
      this.fallbacks[`${outcomeLoops[index]}.text`] = text.slice(start).replace(/^[-–—]\s*/, '');
      const run = replaceTextRange(first, start, text.length, `${dash} {text}`);
      setRunFormatting(run, { bold: false, sizeFrom: paragraphSizedRPr(first) });
      rest.forEach(remove);
      this.wrapLoop(first, first, outcomeLoops[index]);
    });

    // ----- 6. Календарно-тематический план -----
    const weekRows = [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 16];
    weekRows.forEach((row, week) => {
      SCHEDULE_FIELDS.forEach((field, index) => this.setCell(3, row, index + 1, `w${week + 1}_${field}`));
    });
    // В русском бланке столбец «Тема лекции» вдвое уже, чем в казахском и английском,
    // и темы рвутся по слогам. Выравниваем пропорции по двум другим языкам (общая ширина та же).
    if (this.language === 'ru') setTableColumnWidths(this.tables[3], [506, 1292, 1748, 1733, 1150, 1459, 1456]);
    const exam = descendants(this.tables[3], 'w:p').find((p) => spec.finalExam.test(paragraphText(p)));
    if (!exam) throw new Error(`[${this.language}] не найден итоговый экзамен в плане`);
    this.replace(exam, spec.finalExam, ['finalExamType']);

    // ----- 7. Литература: строка таблицы повторяется -----
    const literatureRows = tableRows(this.tables[4]);
    setCellText(rowCells(literatureRows[1])[0], '{#literature}{main}', { plain: true });
    setCellText(rowCells(literatureRows[1])[1], '{additional}{/literature}', { plain: true });
    literatureRows.slice(2).forEach(remove);

    // ----- 8. Рамка компетенций -----
    for (let row = 0; row < 5; row++) {
      for (let column = 0; column < 5; column++) this.setCell(5, row + 2, column + 1, `c${row + 1}_${column + 1}`);
    }

    // ----- 9. График сдачи работ -----
    ASSESSMENT_ROWS.forEach((key, index) => {
      const row = index + 2;
      this.setCell(6, row, 2, `a_${key}_max`, 'center');
      for (let week = 1; week <= 15; week++) this.setCell(6, row, week + 2, `a_${key}_w${week}`, 'center');
    });
    for (let week = 1; week <= 15; week++) this.setCell(6, 10, week + 2, `t_w${week}`, 'center');

    // ----- 11. Критерии оценивания (в казахском и английском одна ячейка объединена) -----
    CRITERIA.forEach((criterion, index) => {
      const tr = tableRows(this.tables[8])[index + 1];
      for (const { tc, start, span } of cellsWithGrid(tr)) {
        if (start === 0) continue;
        const levels = CRITERION_LEVELS.slice(start - 1, start - 1 + span);
        const tag = `cr_${criterion}_${levels.join('_')}`;
        setCellText(tc, `{${tag}}`, { plain: true });
        this.fallbacks[tag] = '';
      }
    });

    // ----- Подписи -----
    for (const meeting of spec.meeting) this.replace(this.find(meeting.paragraph), meeting.pattern, meeting.tags);
    for (const [signature, tag] of [
      [spec.head, 'headName'],
      [spec.compiler, 'compilerName'],
    ] as const) {
      let p = this.find(signature.paragraph);
      if (signature.next) p = this.find(signature.pattern, p);
      this.replace(p, signature.pattern, [tag]);
    }
    const coordinated = this.find(spec.coordinatedHeading);
    const firstCoordinator = this.find(spec.coordinatorLine, coordinated);
    const secondCoordinator = this.find(spec.coordinatorLine, firstCoordinator);
    this.replace(firstCoordinator, spec.coordinatorLine, ['departmentCoordinatorName']);
    this.replace(secondCoordinator, spec.coordinatorLine, ['umrCoordinatorName']);
  }
}

async function prepare(language: Language) {
  const source = await readFile(path.join(SOURCE_DIR, `syllabus-${language}.docx`));
  const zip = new PizZip(source);
  const doc = parseXml(zip.file('word/document.xml')!.asText());
  const builder = new TemplateBuilder(language, doc);
  builder.build();
  zip.file('word/document.xml', serializeXml(doc));
  await writeFile(path.join(TARGET_DIR, `syllabus-${language}.docx`), zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }));
  const fields = Object.fromEntries(Object.entries(builder.fallbacks).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(path.join(TARGET_DIR, `syllabus-${language}.fields.json`), JSON.stringify(fields, null, 2) + '\n');
  console.log(`✓ ${language}: ${Object.keys(fields).length} полей`);
}

await mkdir(TARGET_DIR, { recursive: true });
for (const language of ['ru', 'kk', 'en'] as const) await prepare(language);
