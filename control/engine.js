import { diplomaTitleXml } from './diploma';
import { normalizeFigureParagraphs, formatFigureCaptions, formattingSnapshot, formattingChanges, pairPreviewFigures } from './figures';
import { paginatePages } from '../syllabus/document';
import { markBuffer, tagParagraphs, stripMarkers } from '../syllabus/export';
import { alignDocxPages } from '../shared/docx-pages';
import { TITLE_DATA } from './titles';
export function mountControl(root, language) {
    const listeners = new AbortController();
    const listen = (target, event, handler, options = {}) => target.addEventListener(event, handler, { ...options, signal: listeners.signal });
    const JSZip = window.JSZip;
    const docx = window.docx;
    const preview = root.querySelector('#docx-preview-box');
    const resizeObserver = new ResizeObserver(fitPreview);
    function getElement(id) { return root.querySelector('#' + id); }
    for (const id of ['process-btn', 'download-word-btn', 'download-pdf-btn']) getElement(id).disabled = true;

function parseXml(text, name) {
    const xml = new DOMParser().parseFromString(text, 'application/xml');
    if (xml.getElementsByTagName('parsererror').length) throw new Error('Некорректный XML: ' + name);
    return xml;
}

async function openDocx(file) {
    if (!/\.docx$/i.test(file.name)) throw new Error('Поддерживается только DOCX.');
    if (!file.size || file.size > 25 * 1024 * 1024) throw new Error('Размер DOCX должен быть от 1 байта до 25 МБ.');
    if (typeof JSZip === 'undefined') throw new Error('Не загрузилась библиотека JSZip.');
    const buffer = await file.arrayBuffer();
    checkZipLimits(buffer);
    const zip = await JSZip.loadAsync(buffer);
    const documentFile = zip.file('word/document.xml');
    if (!documentFile || !zip.file('[Content_Types].xml') || !zip.file('_rels/.rels')) throw new Error('В файле отсутствуют обязательные части DOCX.');
    const xmlDoc = parseXml(await documentFile.async('string'), 'document.xml');
    if (!xmlDoc.getElementsByTagNameNS(W, 'body')[0]) throw new Error('Основная часть документа отсутствует.');
    return { file: file, zip: zip, xmlDoc: xmlDoc, analysis: analyzeDocument(xmlDoc) };
}

function checkZipLimits(buffer) {
    const view = new DataView(buffer);
    let end = -1;
    for (let position = view.byteLength - 22; position >= Math.max(0, view.byteLength - 65557); position--) {
        if (view.getUint32(position, true) === 0x06054b50 && position + 22 + view.getUint16(position + 20, true) === view.byteLength) { end = position; break; }
    }
    if (end < 0) throw new Error('Файл не является корректным ZIP/DOCX.');
    const count = view.getUint16(end + 10, true);
    let offset = view.getUint32(end + 16, true);
    let total = 0;
    if (count > 3000 || view.getUint16(end + 4, true) || view.getUint16(end + 6, true)) throw new Error('Слишком сложный или неподдерживаемый ZIP/DOCX.');
    for (let index = 0; index < count; index++) {
        if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50) throw new Error('Повреждён каталог ZIP.');
        const size = view.getUint32(offset + 24, true);
        total += size;
        if (size > 32 * 1024 * 1024 || total > 100 * 1024 * 1024) throw new Error('Распакованный DOCX превышает допустимый размер.');
        offset += 46 + view.getUint16(offset + 28, true) + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
    }
}

function cleanText(text) {
    return text.normalize('NFKC').replace(/[\u00ac\u00ad\u200b-\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim();
}

function paragraphText(element) {
    const textNodes = element.querySelectorAll('*');
    let text = '';
    for (let index = 0; index < textNodes.length; index++) {
        if (textNodes[index].namespaceURI === W && textNodes[index].localName === 't') text += textNodes[index].textContent;
    }
    return cleanText(text);
}

function getParagraphs(nodes) {
    const paragraphs = [];
    for (let index = 0; index < nodes.length; index++) {
        if (nodes[index].localName === 'p') paragraphs.push(nodes[index]);
        else {
            const nested = nodes[index].getElementsByTagNameNS(W, 'p');
            for (let position = 0; position < nested.length; position++) paragraphs.push(nested[position]);
        }
    }
    return paragraphs;
}

function titleLines(nodes) {
    const paragraphs = getParagraphs(nodes);
    const lines = [];
    for (let index = 0; index < paragraphs.length; index++) {
        const elements = paragraphs[index].getElementsByTagName('*');
        let text = '';
        for (let position = 0; position < elements.length; position++) {
            const element = elements[position];
            if (element.namespaceURI !== W) continue;
            if (element.localName === 't') text += element.textContent;
            if (element.localName === 'tab' || element.localName === 'br' || element.localName === 'cr') {
                if (cleanText(text)) lines.push(cleanText(text));
                text = '';
            }
        }
        if (cleanText(text)) lines.push(cleanText(text));
    }
    return lines;
}

const METADATA_FIELDS = [
    ['title_topic', ['название работы', 'на тему', 'тема работы', 'тема', 'тематика', 'тему', 'тақырыбы', 'тақырып', 'subject matter', 'subject', 'topic', 'title']],
    ['title_author', ['выполнил студент', 'выполнила студентка', 'выполнила', 'выполнил', 'подготовил', 'подготовила', 'автор', 'студент', 'магистрант', 'орындаған', 'білім алушының аты-жөні', 'білім алушы', 'written by', 'witten by', 'submitted by', 'prepared by', 'author', 'student']],
    ['title_teacher', ['принял преподаватель', 'приняла преподаватель', 'научный руководитель', 'проверила', 'проверил', 'приняла', 'принял', 'преподаватель', 'руководитель', 'тексерген', 'оқытушының аты-жөні', 'оқытушы', 'checked by', 'supervisor', 'instructor', 'teacher']],
    ['title_group', ['учебная группа', 'группа', 'тобы', 'топ', 'group']],
    ['title_code', ['образовательная программа', 'специальность', 'шифр', 'оп', 'мамандық шифрі', 'мамандығы', 'мамандық', 'specialty', 'programme', 'program']],
    ['title_institute', ['институт', 'факультет', 'institute', 'faculty']],
    ['title_department', ['кафедра', 'department']]
];

function metadataLabel(text) {
    let result = null;
    let longest = 0;
    for (let index = 0; index < METADATA_FIELDS.length; index++) {
        const field = METADATA_FIELDS[index][0];
        const aliases = METADATA_FIELDS[index][1];
        for (let position = 0; position < aliases.length; position++) {
            const alias = aliases[position];
            const label = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
            const pattern = new RegExp('^' + label + '(?=$|[\\s:：=–—_\\-(]|\\d)(?:\\s*(?:\\(Ф\\.?\\s*И\\.?\\s*О\\.?\\)|[(:：=–—-])\\s*)?(.*)$', 'iu');
            const match = text.match(pattern);
            if (match && alias.length > longest) {
                result = { field: field, value: match[1].replace(/^[:：\s_]+|[_\s]+$/g, '').trim() };
                longest = alias.length;
            }
        }
    }
    return result;
}

function titleDate(text) {
    const match = text.match(/^(?:[\p{L} .–,-]{1,40}?\s*)?((?:19|20)\d{2})(?:\s*(?:год[а]?|г\.?|ж\.?|жыл|year))?$/iu);
    if (match) return match[1];
    return null;
}

function isFormCodeLine(text) {
    return /^(?:ф|форма|form)\s+/i.test(text) && /\d+(?:[-/]\d+)+/.test(text);
}

function isBodyHeading(text) {
    return /^(?:\d+(?:\.\d+)*[.)]?\s*)?(?:введение|кіріспе|introduction|содержание|мазмұны|contents|основная часть|негізгі бөлім|цель работы|мақсаты)(?:\s*[:.]|$)/i.test(text);
}

function workType(text) {
    const type = originalWorkType(text);
    return TYPE_ALIASES[type] || type;
}

function originalWorkType(text) {
    let normalized = text;
    if (/[а-яё]/i.test(normalized)) normalized = normalized.replace(/[Aa]/g, 'а');
    normalized = cleanText(normalized).replace(/[’‘]/g, "'").replace(/\s*(?:№|#|no\.?|number)?\s*\d+(?:[.-]\d+)*\s*$/i, '').trim();
    if (/^(?:лабораторн[а-я]*\s+работ[а-я]*|лабораториялық жұмыс|laboratory work)$/i.test(normalized)) return 'lab';
    if (/^(?:курсовая работа|курстық жұмыс)$/i.test(normalized)) return 'course';
    if (/^(?:практическая работа|практикалық жұмыс)$/i.test(normalized)) return 'practical';
    if (/^реферат$/i.test(normalized)) return 'referat';
    if (/^(?:эссе|essay)$/i.test(normalized)) return 'essay';
    if (/^(?:отч[её]т(?: о .+)?|есеп беру|report)$/i.test(normalized)) return 'otchet';
    if (/^(?:срс|сро|сөж)$/i.test(normalized)) return 'srs';
    if (/^(?:срсп|сроп|соөж)$/i.test(normalized)) return 'srsp';
    if (/^siw$/i.test(normalized)) return 'en_siw';
    if (/^тәжірбиелік жұмыс$/i.test(normalized)) return 'tazh';
    normalized = normalized.toLowerCase().replace(/\s*\([^)]*\)\s*/g, '').trim();
    for (let index = 0; index < ENTRIES.length; index++) {
        const entry = ENTRIES[index];
        const russian = entry.ru.toLowerCase().replace(/\s*\([^)]*\)\s*/g, '').trim();
        const kazakh = entry.kk.toLowerCase().replace(/\s*\([^)]*\)\s*/g, '').trim();
        if (normalized === russian || normalized === kazakh) return entry.id;
    }
    return null;
}

function isGeneratedTitle(element) {
    if (!element || element.localName !== 'sdt') return false;
    const tags = element.getElementsByTagNameNS(W, 'tag');
    for (let index = 0; index < tags.length; index++) {
        if (tags[index].getAttributeNS(W, 'val') === 'norm-title-v1') return true;
    }
    return false;
}

function inspectTitle(xmlDoc, startIndex) {
    const body = xmlDoc.getElementsByTagNameNS(W, 'body')[0];
    if (!body) return { state: 'absent', range: null };
    const children = Array.from(body.children);
    const start = startIndex || 0;
    if (isGeneratedTitle(children[start])) return { state: 'existing', range: [children[start]], endIndex: start };
    let end = -1;
    let dateEnd = -1;
    let seenText = false;
    let mixedBreak = false;
    for (let index = start; index < Math.min(children.length, start + 80); index++) {
        const element = children[index];
        const text = paragraphText(element);
        if (dateEnd >= 0 && text && !isFormCodeLine(text)) { end = dateEnd; break; }
        if (isBodyHeading(text)) {
            if (index === start) return { state: 'absent', range: null };
            end = index - 1;
            break;
        }
        if (text) seenText = true;
        const properties = child(element, 'pPr');
        const breakBefore = properties && child(properties, 'pageBreakBefore');
        if (index > start && breakBefore && breakBefore.getAttributeNS(W, 'val') !== '0') { end = index - 1; break; }
        const breaks = element.getElementsByTagNameNS(W, 'br');
        let pageBreak = null;
        for (let position = 0; position < breaks.length; position++) {
            if (breaks[position].getAttributeNS(W, 'type') === 'page') { pageBreak = breaks[position]; break; }
        }
        if (seenText && element.localName === 'p' && (pageBreak || (properties && child(properties, 'sectPr')))) {
            if (pageBreak) {
                const textNodes = element.getElementsByTagNameNS(W, 't');
                let before = false;
                let after = false;
                for (let position = 0; position < textNodes.length; position++) {
                    if (!textNodes[position].textContent.trim()) continue;
                    if (textNodes[position].compareDocumentPosition(pageBreak) & Node.DOCUMENT_POSITION_FOLLOWING) before = true;
                    if (pageBreak.compareDocumentPosition(textNodes[position]) & Node.DOCUMENT_POSITION_FOLLOWING) after = true;
                }
                if (after && !before) { end = index - 1; break; }
                if (before && after) mixedBreak = true;
            }
            end = index;
            break;
        }
        const lines = titleLines([element]);
        if (titleDate(text) || (lines.length && titleDate(lines[lines.length - 1]))) dateEnd = index;
        if (element.localName === 'sectPr') break;
    }
    if (end < start && dateEnd >= start) end = dateEnd;
    const range = [];
    let limit = Math.min(children.length, start + 40);
    if (end >= start) limit = end + 1;
    for (let index = start; index < limit; index++) {
        if (children[index].localName !== 'sectPr') range.push(children[index]);
    }
    const lines = titleLines(range);
    const university = /университет|university|академи|колледж/i.test(lines.join(' '));
    let hasType = false;
    const labels = [];
    for (let index = 0; index < lines.length; index++) {
        if (workType(lines[index]) || /^(?:дипломн[а-я]+\s+(?:работа|проект)|диссертация|доклад|семестровая работа|bachelor.?s thesis|master.?s thesis|диссертациялық жұмыс)$/i.test(lines[index])) hasType = true;
        const label = metadataLabel(lines[index]);
        if (label && labels.indexOf(label.field) < 0) labels.push(label.field);
    }
    if (hasType && (university || labels.length >= 2) && end >= start && !mixedBreak) return { state: 'existing', range: range, endIndex: end };
    if (hasType || (university && labels.length >= 1)) return { state: 'uncertain', range: null };
    return { state: 'absent', range: null };
}

function titleRange(xmlDoc) {
    return inspectTitle(xmlDoc).range;
}

function addMetadataValue(values, field, value) {
    if (!values[field]) values[field] = [];
    if (values[field].indexOf(value) < 0) values[field].push(value);
}

function metadataLines(nodes) {
    const paragraphs = getParagraphs(nodes);
    const lines = [];
    for (let index = 0; index < paragraphs.length; index++) {
        let table = paragraphs[index].parentNode;
        while (table && table.localName !== 'tbl') table = table.parentNode;
        if (table && /качество выполнения|диапазон оцен|requirements for|assessment criteria|баға диапазоны|жұмысты орындау сапасы/i.test(paragraphText(table))) continue;
        const paragraphLines = titleLines([paragraphs[index]]);
        let parent = paragraphs[index].parentNode;
        let student = false;
        while (parent) {
            if (parent.localName === 'sdt') {
                const tag = parent.getElementsByTagNameNS(W, 'tag')[0];
                if (tag && tag.getAttributeNS(W, 'val') === 'norm-student-v1') student = true;
            }
            parent = parent.parentNode;
        }
        if (student && paragraphLines.length) paragraphLines[0] = 'Студент: ' + paragraphLines[0];
        for (let position = 0; position < paragraphLines.length; position++) lines.push(paragraphLines[position]);
    }
    return lines;
}

function extractMetadata(xmlDoc, titleInfo) {
    const body = xmlDoc.getElementsByTagNameNS(W, 'body')[0];
    const info = titleInfo || inspectTitle(xmlDoc);
    let nodes = info.range;
    if (!nodes) nodes = Array.from(body.children).slice(0, 80);
    const lines = metadataLines(nodes);
    const metadata = {};
    const values = {};
    for (let index = 0; index < lines.length; index++) {
        const line = lines[index];
        if (isBodyHeading(line)) break;
        if (!metadata.docTypeId) {
            metadata.docTypeId = workType(line);
            if (metadata.docTypeId) {
                const number = line.match(/(?:№|#|no\.?)\s*(\d+(?:[.-]\d+)*)\s*$/i);
                if (number) metadata.title_number = number[1];
            }
        }
        for (let institutionIndex = 0; institutionIndex < UNIVERSITY.length; institutionIndex++) {
            const institution = UNIVERSITY[institutionIndex];
            for (const lang in institution.name) {
                if (institution.name[lang] === line) addMetadataValue(values, 'title_institute', line);
            }
            for (let departmentIndex = 0; departmentIndex < institution.departments.length; departmentIndex++) {
                const department = institution.departments[departmentIndex];
                for (const lang in department.name) {
                    if (department.name[lang] === line) addMetadataValue(values, 'title_department', line);
                }
            }
        }
        const date = titleDate(line);
        if (date) metadata.title_year = date;
        const label = metadataLabel(line);
        if (label) {
            let value = label.value;
            const next = lines[index + 1] || '';
            if (!value && next && !isBodyHeading(next) && !workType(next) && !metadataLabel(next) && !titleDate(next) && !/^№/.test(next)) value = next;
            if (value && (label.field === 'title_institute' || label.field === 'title_department')) value = label.value ? line : cleanText(line + ' ' + value);
            if (value && value.length < 500 && !/^[_\s%]+$/.test(value)) addMetadataValue(values, label.field, value);
        }
        const suffix = line.match(/^(.+?)\s+(институты|кафедрасы)$/i);
        if (suffix && !/_{3}/.test(suffix[1])) {
            let field = 'title_department';
            if (/институт/i.test(suffix[2])) field = 'title_institute';
            addMetadataValue(values, field, line);
        }
    }
    for (const field in values) {
        if (values[field].length === 1) metadata[field] = values[field][0];
    }
    if (values.title_author && values.title_author.length) {
        metadata.students = values.title_author;
        metadata.title_author = values.title_author[0];
    }
    if (!metadata.title_topic && !values.title_topic && info.range) {
        const paragraphs = getParagraphs(info.range);
        let typeIndex = -1;
        for (let index = 0; index < paragraphs.length; index++) {
            if (workType(paragraphText(paragraphs[index]))) { typeIndex = index; break; }
        }
        for (let index = typeIndex + 1; typeIndex >= 0 && index < paragraphs.length; index++) {
            const paragraph = paragraphs[index];
            const text = paragraphText(paragraph);
            if (!text) continue;
            if (inTable(paragraph) || metadataLabel(text) || titleDate(text) || isBodyHeading(text)) break;
            const properties = child(paragraph, 'pPr');
            const alignment = properties && child(properties, 'jc');
            const centred = alignment && alignment.getAttributeNS(W, 'val') === 'center';
            if (text.length >= 8 && text.length <= 500 && !/^[\d_\s%№]+$/.test(text) && (centred || /^[«"“].+[»"”]$/.test(text))) metadata.title_topic = text;
            break;
        }
    }
    const text = lines.join(' ');
    metadata.language = 'en';
    if (/[а-яё]/i.test(text)) metadata.language = 'ru';
    if (/[әғқңөұүһі]/i.test(text)) metadata.language = 'kk';
    if (metadata.language === 'en' && metadata.docTypeId === 'lab') metadata.docTypeId = 'en_lab';
    if (metadata.language === 'en' && metadata.docTypeId === 'otchet') metadata.docTypeId = 'en_report';
    // A generated diploma repeats the same fields on its cover, title and
    // assignment. Read the cover and final signature row as one consistent set.
    if (metadata.docTypeId === 'diploma' && info.range?.some(isGeneratedTitle)) {
        const heading = lines.findIndex(line => workType(line) === 'diploma');
        const cleanField = value => (value || '').replace(/^[_\s]+|[_\s]+$/g, '');
        if (heading >= 2) {
            metadata.title_author = cleanField(lines[heading - 2]);
            metadata.students = metadata.title_author.split(',').map(name => name.trim()).filter(Boolean);
            metadata.title_topic = cleanField(lines[heading - 1]);
            metadata.title_code = cleanField(lines[heading + 1]);
        }
        const supervisor = lines.findLast(line => /^Научный руководитель\s+_{3}/.test(line));
        if (supervisor) metadata.title_teacher = cleanField(supervisor.replace(/^Научный руководитель\s+/, ''));
        for (const row of xmlDoc.getElementsByTagNameNS(W, 'tr')) {
            const cells = Array.from(row.children).filter(cell => cell.localName === 'tc');
            if (cells.length === 3 && paragraphText(cells[0]) === 'Научный руководитель') {
                metadata.title_teacher = cleanField(paragraphText(cells[2]));
            }
        }
    }
    return metadata;
}

function analyzeDocument(xmlDoc) {
    const firstTitle = inspectTitle(xmlDoc);
    const analysis = { state: firstTitle.state, boundary: null, metadata: extractMetadata(xmlDoc, firstTitle) };
    if (firstTitle.state !== 'existing') return analysis;
    let nextIndex = firstTitle.endIndex + 1;
    analysis.boundary = { blockIndex: firstTitle.endIndex, breakIndex: null };
    for (let count = 0; count < 20; count++) {
        const nextTitle = inspectTitle(xmlDoc, nextIndex);
        if (nextTitle.state === 'absent') return analysis;
        if (nextTitle.state === 'uncertain') {
            analysis.state = 'uncertain';
            analysis.boundary = null;
            return analysis;
        }
        const extra = extractMetadata(xmlDoc, nextTitle);
        for (const field in extra) {
            if (!analysis.metadata[field]) analysis.metadata[field] = extra[field];
        }
        analysis.boundary.blockIndex = nextTitle.endIndex;
        nextIndex = nextTitle.endIndex + 1;
    }
    analysis.state = 'uncertain';
    analysis.boundary = null;
    return analysis;
}

function getBoundaryOptions(xmlDoc) {
    const body = xmlDoc.getElementsByTagNameNS(W, 'body')[0];
    const options = [];
    for (let blockIndex = 0; blockIndex < Math.min(body.children.length, 120); blockIndex++) {
        const element = body.children[blockIndex];
        if (element.localName === 'sectPr') continue;
        if (element.localName === 'p') {
            const breaks = element.getElementsByTagNameNS(W, 'br');
            for (let breakIndex = 0; breakIndex < breaks.length; breakIndex++) {
                const range = xmlDoc.createRange();
                range.selectNodeContents(element);
                range.setEndBefore(breaks[breakIndex]);
                const text = paragraphText(range.cloneContents());
                if (text) options.push({ blockIndex: blockIndex, breakIndex: breakIndex, text: text + ' ↵' });
            }
        }
        let text = paragraphText(element);
        if (!text && element.getElementsByTagNameNS(W, 'drawing').length) text = 'Логотип / сурет';
        if (!text) text = 'Пустая строка / бос жол';
        options.push({ blockIndex: blockIndex, breakIndex: null, text: text });
    }
    return options;
}

function removeTitlePrefix(xmlDoc, boundary) {
    const body = xmlDoc.getElementsByTagNameNS(W, 'body')[0];
    const children = Array.from(body.children);
    const element = children[boundary.blockIndex];
    if (!element || element.localName === 'sectPr') throw new Error('Неверная граница титула.');
    if (boundary.breakIndex !== null) {
        const pageBreak = element.getElementsByTagNameNS(W, 'br')[boundary.breakIndex];
        if (element.localName !== 'p' || !pageBreak) throw new Error('Неверная граница титула.');
        const range = xmlDoc.createRange();
        const properties = child(element, 'pPr');
        if (properties) range.setStartAfter(properties);
        else range.setStart(element, 0);
        range.setEndAfter(pageBreak);
        range.deleteContents();
    }
    for (let index = 0; index < boundary.blockIndex; index++) body.removeChild(children[index]);
    if (boundary.breakIndex === null) body.removeChild(element);
    // The old title may be followed by an empty section-break paragraph.
    // Its page is replaced by our generated title section.
    while (body.firstElementChild?.localName === 'p' &&
        !paragraphText(body.firstElementChild) &&
        !body.firstElementChild.getElementsByTagNameNS(W, 'drawing').length &&
        !body.firstElementChild.getElementsByTagNameNS(W, 'pict').length &&
        !body.firstElementChild.getElementsByTagNameNS(W, 'object').length &&
        !body.firstElementChild.getElementsByTagNameNS('http://schemas.openxmlformats.org/officeDocument/2006/math', 'oMath').length) {
        body.firstElementChild.remove();
    }
}

function metadataFromBoundary(xmlDoc, boundary) {
    const copy = xmlDoc.cloneNode(true);
    const body = copy.getElementsByTagNameNS(W, 'body')[0];
    const element = body.children[boundary.blockIndex];
    if (boundary.breakIndex !== null) {
        const pageBreak = element.getElementsByTagNameNS(W, 'br')[boundary.breakIndex];
        const range = copy.createRange();
        range.selectNodeContents(element);
        range.setStartBefore(pageBreak);
        range.deleteContents();
    }
    while (body.children.length > boundary.blockIndex + 1) body.removeChild(body.lastElementChild);
    return extractMetadata(copy, { range: Array.from(body.children) });
}

async function preparePackage(zip) {
    const relationshipNamespace = 'http://schemas.openxmlformats.org/package/2006/relationships';
    const typeNamespace = 'http://schemas.openxmlformats.org/package/2006/content-types';
    const relationshipFile = zip.file('word/_rels/document.xml.rels');
    let relationshipText = '<Relationships xmlns="' + relationshipNamespace + '"/>';
    if (relationshipFile) relationshipText = await relationshipFile.async('string');
    const relDoc = parseXml(relationshipText, 'relationships');
    const ctDoc = parseXml(await zip.file('[Content_Types].xml').async('string'), 'content types');
    const ids = [];
    for (let index = 0; index < relDoc.documentElement.children.length; index++) {
        const id = relDoc.documentElement.children[index].getAttribute('Id');
        if (ids.indexOf(id) >= 0) throw new Error('В исходном DOCX обнаружены повторяющиеся ID связей.');
        ids.push(id);
    }
    function addRel(type, target) {
        const relationships = relDoc.documentElement.children;
        for (let index = 0; index < relationships.length; index++) {
            const relationship = relationships[index];
            if (relationship.getAttribute('Type') === type && relationship.getAttribute('Target') === target && relationship.getAttribute('TargetMode') !== 'External') return relationship.getAttribute('Id');
        }
        let number = 1;
        while (ids.indexOf('rIdNorm' + number) >= 0) number++;
        const id = 'rIdNorm' + number;
        ids.push(id);
        const relationship = relDoc.createElementNS(relationshipNamespace, 'Relationship');
        relationship.setAttribute('Id', id);
        relationship.setAttribute('Type', type);
        relationship.setAttribute('Target', target);
        relDoc.documentElement.appendChild(relationship);
        return id;
    }
    function contentType(kind, key, type) {
        let attribute = 'PartName';
        if (kind === 'Default') attribute = 'Extension';
        const types = ctDoc.documentElement.children;
        for (let index = 0; index < types.length; index++) {
            if (types[index].localName === kind && types[index].getAttribute(attribute) === key) return;
        }
        const element = ctDoc.createElementNS(typeNamespace, kind);
        element.setAttribute(attribute, key);
        element.setAttribute('ContentType', type);
        ctDoc.documentElement.appendChild(element);
    }
    function uniquePart(base) {
        let name = base;
        let number = 1;
        while (zip.file('word/' + name)) {
            name = base.replace(/(\.[^.]+)$/, '_' + number + '$1');
            number++;
        }
        return name;
    }
    const footerName = uniquePart('norm_footer.xml');
    const footerId = addRel(R + '/footer', footerName);
    contentType('Override', '/word/' + footerName, 'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml');
    contentType('Default', 'rels', 'application/vnd.openxmlformats-package.relationships+xml');
    return { relDoc: relDoc, ctDoc: ctDoc, addRel: addRel, contentType: contentType, uniquePart: uniquePart, footerId: footerId, footerName: footerName };
}

    // Названия с satbayev.university, проверены 21.10.2026.
    const UNIVERSITY = [
    {
        "id": "architecture-construction",
        "name": {
            "ru": "Институт архитектуры и строительства имени Т. Басенова",
            "kk": "Т. Бәсенов атындағы сәулет және құрылыс институты",
            "en": "T.K. Bassenov Institute of Architecture and Civil engineering"
        },
        "departments": [
            {
                "name": {
                    "ru": "Кафедра Архитектуры",
                    "kk": "Сәулет кафедрасы",
                    "en": "Architecture Department"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Инженерных систем и сетей",
                    "kk": "Инженерлік жүйелер мен желілер кафедрасы",
                    "en": "Department of Engineering Systems and Networks"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Строительства и строительных материалов",
                    "kk": "Құрылыс және құрылыс материалдары кафедрасы",
                    "en": "Department of civil engineering and building materials"
                }
            }
        ]
    },
    {
        "id": "distance-education",
        "name": {
            "ru": "Академия цифровых технологий и искусственного интеллекта",
            "kk": "Цифрлық технологиялар және жасанды интеллект академиясы",
            "en": "Academy of Digital Technologies and Artificial Intelligence"
        },
        "departments": []
    },
    {
        "id": "geology-oil-gas-business",
        "name": {
            "ru": "Институт геологии и нефтегазового дела им. К. Турысова",
            "kk": "Қ. Тұрысов атындағы Геология және мұнай-газ ісі институты",
            "en": "Geology and Oil-gas Business Institute named after K. Turyssov"
        },
        "departments": [
            {
                "name": {
                    "ru": "Кафедра Геологической съемки, поиска и разведки месторождений полезных ископаемых",
                    "kk": "Пайдалы қазбалар кенорындарын геологиялық түсіру, іздеу және барлау кафедрасы",
                    "en": "Department of \"Geological survey, search and exploration of mineral deposits\""
                }
            },
            {
                "name": {
                    "ru": "Кафедра Геофизика и сейсмология",
                    "kk": "Геофизика және сейсмология кафедрасы",
                    "en": "Department of Geophysics and Seismology"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Гидрогеология, инженерная и нефтегазовая геология",
                    "kk": "«Гидрогеология, инженерлік және мұнай-газ геологиясы» кафедрасы",
                    "en": "Department of \"Hydrogeology, Engineering and Oil and Gas Geology\""
                }
            },
            {
                "name": {
                    "ru": "Кафедра Химической и биохимической инженерии",
                    "kk": "Химиялық және биохимиялық инженерия кафедрасы",
                    "en": "Department of Chemical and Biochemical Engineering"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Нефтяной инженерии",
                    "kk": "Мұнай инженериясы кафедрасы",
                    "en": "Department of Petroleum Engineering"
                }
            }
        ]
    },
    {
        "id": "industrial-engineering",
        "name": {
            "ru": "Институт энергетики и машиностроения им. А. Буркитбаева",
            "kk": "Ә. Бүркітбаев атындағы Энергетика және машина жасау институты",
            "en": "Institute of Energy and Mechanical Engineering named after A. Burkitbayev"
        },
        "departments": [
            {
                "name": {
                    "ru": "Кафедра Машиностроение",
                    "kk": "Машина жасау кафедрасы",
                    "en": "Department of Mechanical Engineering"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Стандартизация, сертификация и метрология",
                    "kk": "«Стандарттау, сертификаттау және метрология» кафедрасы",
                    "en": "Department of Standardization, Certification and Metrology"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Технологические машины и газотурбинные установки",
                    "kk": "Технологиялық машиналар және газтурбиналық қондырғылар кафедрасы",
                    "en": "Department of Technological machines and gas turbine installations"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Энергетики",
                    "kk": "Энергетика кафедрасы",
                    "en": "Department of Power Engineering"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Общей физики",
                    "kk": "«Жалпы физика» кафедрасы",
                    "en": "Department of \"General Physics\""
                }
            },
            {
                "name": {
                    "ru": "Кафедра Робототехники и мехатроники в машиностроении",
                    "kk": "Машина жасаудағы робототехника және мехатроника кафедрасы",
                    "en": "Department of Robotics and mechatronics in mechanical engineering"
                }
            }
        ]
    },
    {
        "id": "information-telecommunication-technologies",
        "name": {
            "ru": "Институт автоматики и информационных технологий",
            "kk": "Автоматика және ақпараттық технологиялар институты",
            "en": "Institute of Automation and Information Technologies"
        },
        "departments": [
            {
                "name": {
                    "ru": "Кафедра Электроники, телекоммуникации и космических технологий",
                    "kk": "Электроника, телекоммуникациялар және ғарыштық технологиялар кафедрасы",
                    "en": "Department of Electronics, Telecommunications and Space Technologies"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Программной инженерии",
                    "kk": "Программалық инженерия кафедрасы",
                    "en": "Department of Software Engineering"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Автоматизации и управления",
                    "kk": "Автоматтандыру және басқару кафедрасы",
                    "en": "Department of Automation and сontrol"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Робототехники и технических средств автоматики",
                    "kk": "Роботты техника және автоматиканың техникалық құралдары кафедрасы",
                    "en": "Department of Robotics and technical means of automation"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Высшей математики и моделирования",
                    "kk": "«Жоғары математика және модельдеу» кафедрасы",
                    "en": "Department of \"Higher Mathematics and Modeling\""
                }
            },
            {
                "name": {
                    "ru": "Кафедра Инженерной механики",
                    "kk": "«Инженерлік механика» кафедрасы",
                    "en": "Department of Mechanical Engineering"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Кибербезопасности",
                    "kk": "Киберқауіпсіздік кафедрасы",
                    "en": "Department of Cybersecurity"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Информационных систем",
                    "kk": "Ақпараттық жүйелер кафедрасы",
                    "en": "Department of Information Systems"
                }
            }
        ]
    },
    {
        "id": "military",
        "name": {
            "ru": "Институт военного дела",
            "kk": "Әскери институт",
            "en": "Military Intstitute"
        },
        "departments": []
    },
    {
        "id": "mining-metallurgy",
        "name": {
            "ru": "Горно-металлургический институт имени О.А. Байконурова",
            "kk": "Ө.А. Байқоңыров атындағы Тау-кен металлургия институты",
            "en": "Mining and Metallurgical Institute named after O.A. Baikonurov"
        },
        "departments": [
            {
                "name": {
                    "ru": "Кафедра Горного дела",
                    "kk": "Тау - кен ісі кафедрасы",
                    "en": "Department of Mining"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Металлургии и обогащения полезных ископаемых",
                    "kk": "Металлургия және пайдалы қазбаларды байыту кафедрасы",
                    "en": "Department of Metallurgy and Mineral Processing"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Маркшейдерского дела и геодезии",
                    "kk": "Маркшейдерлік іс және геодезия кафедрасы",
                    "en": "Department of Surveying and Geodesy"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Материаловедение, нанотехнологии и инженерная физика",
                    "kk": "Материалтану, нанотехнология және инженерлік физика кафедрасы",
                    "en": "Department of Materials Science, Nanotechnology and Engineering Physics"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Химических процессов и промышленной экологии",
                    "kk": "«Химиялық Процестер және Өнеркәсіптік Экология» Кафедрасы",
                    "en": "\"Chemical Processes and Industrial Ecology\" Department"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Горной робототехники и автоматизации добычи",
                    "kk": "Тау-кен робототехникасы және өндіруді автоматтандыру кафедрасы",
                    "en": "Department of Department of Mining Robotics and Mining Automation"
                }
            }
        ]
    },
    {
        "id": "project-management",
        "name": {
            "ru": "Институт управления проектами имени Э. Туркебаева",
            "kk": "Е. Түркебаев атындағы жобаларды басқару институты",
            "en": "E. Turkebayev Institute for Project Management"
        },
        "departments": [
            {
                "name": {
                    "ru": "Кафедра Общественных дисциплин",
                    "kk": "Қоғамдық пәндер кафедрасы",
                    "en": "Department of Social Disciplines"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Иностранных языков",
                    "kk": "Шет тілдер кафедрасы",
                    "en": "Department of Foreign Languages"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Казахского и русского языков",
                    "kk": "Қазақ және орыс тілдері кафедрасы",
                    "en": "Department of Kazakh and Russian languages"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Физической культуры",
                    "kk": "Дене шынықтыру кафедрасы",
                    "en": "Physical Education"
                }
            },
            {
                "name": {
                    "ru": "Кафедра Менеджмент и математическая экономика",
                    "kk": "«Менеджмент және математикалық экономика» кафедрасы",
                    "en": "Department of Management and Mathematical Economics"
                }
            }
        ]
    }
];

    const TEXTS = {
        "en": {
            "page_title": "Format your work",
            "title_settings": "Work details",
            "document_type": "Work type",
            "topic": "Topic",
            "author": "Students",
            "code": "Specialty",
            "upload_button": "Upload",
            "process_button": "Apply formatting",
            "clear_button": "Clear",
            "download_word": "Download Word",
            "download_pdf": "Print / PDF",
            "preview_title": "Document view",
            "preview_empty": "DOCX",
            "processing": "Processing...",
            "error_docx": "Unable to process this file. Only DOCX is supported.",
            "institute": "Institute",
            "department": "Department",
            "teacher": "Instructor",
            "group": "Group"
},
        "kk": {
            "page_title": "Құжат сапасын бақылау",
            "title_settings": "Титулка деректері",
            "document_type": "Құжат түрі",
            "topic": "Тақырыбы",
            "author": "Орындаған",
            "code": "Мамандық",
            "year": "Жыл",
            "upload_button": "Жүктеу",
            "process_button": "Рәсімдеуді қолдану",
            "clear_button": "Тазалау",
            "download_word": "📝 Word жүктеп алу",
            "download_pdf": "🖨️ Басып шығару / PDF",
            "preview_title": "Құжатты қарау",
            "preview_empty": "DOCX",
            "processing": "Өңделуде...",
            "error_docx": "Файлды өңдеу мүмкін болмады. Тек .docx форматы қолдау көрсетіледі.",
            "institute": "Институт", "department": "Кафедра", "teacher": "Оқытушы", "group": "Топ"
        },
        "ru": {
            "page_title": "Нормоконтроль документов",
            "title_settings": "Данные титульного листа",
            "document_type": "Тип документа",
            "topic": "Тема",
            "author": "Выполнил(а)",
            "code": "Специальность",
            "year": "Год",
            "upload_button": "Загрузить",
            "process_button": "Применить оформление",
            "clear_button": "Очистить",
            "download_word": "📝 Скачать Word",
            "download_pdf": "🖨️ Печать / PDF",
            "preview_title": "Просмотр документа",
            "preview_empty": "DOCX",
            "processing": "Обработка...",
            "error_docx": "Не удалось обработать файл. Поддерживается только формат .docx.",
            "institute": "Институт", "department": "Кафедра", "teacher": "Преподаватель", "group": "Группа"
        }
    };

    const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const MM = 56.693; // twips in 1 mm
    const FONT = 'Times New Roman';
    const FIELD_IDS = ['title_topic', 'title_author', 'title_code', 'title_institute', 'title_department', 'title_teacher', 'title_group', 'title_number'];

    // Типы документов = титульные листы из файла «SATBAYEV UNIVERSITY Титулки.docx».
    // t: номер блока в titles.js для каждого языка шаблона.
    const TYPE_ALIASES = { lab: 'zerth', practical: 'tazh', en_lab: 'zerth', en_report: 'otchet', en_siw: 'srs', en_sis: 'srs', en_tsis: 'srsp' };
    const ENTRIES = [
        { id: 'diploma', ru: 'Дипломная работа', kk: 'Дипломдық жұмыс', t: {} },
        { id: 'lab', ru: 'Лабораторная работа', kk: 'Лабораториялық жұмыс', t: { ru: 299, kk: 328 } },
        { id: 'zerth', ru: 'Лабораторная работа', kk: 'Зертханалық жұмыс', t: { ru: 299, kk: 490, en: 909 } },
        { id: 'practical', ru: 'Практическая работа', kk: 'Практикалық жұмыс', t: { ru: 434, kk: 462 } },
        { id: 'tazh', ru: 'Практическая работа', kk: 'Тәжірибелік жұмыс', t: { ru: 434, kk: 353 } },
        { id: 'course', ru: 'Курсовая работа', kk: 'Курстық жұмыс', t: { ru: 108, kk: 136 } },
        { id: 'semestr', ru: 'Семестровая работа', kk: 'Семестрлік жұмыс', t: { ru: 523, kk: 551 } },
        { id: 'referat', ru: 'Реферат', kk: 'Реферат', t: { ru: 0, kk: 28 } },
        { id: 'essay', ru: 'Эссе', kk: 'Эссе', t: { ru: 245, kk: 192 } },
        { id: 'doklad', ru: 'Доклад', kk: 'Баяндама', t: { ru: 664, kk: 692 } },
        { id: 'otchet', ru: 'Отчет', kk: 'Есеп беру', t: { ru: 830, kk: 803, en: 607 } },
        { id: 'srs', ru: 'СРС', kk: 'СӨЖ', t: { ru: 54, kk: 80, en: 635 } },
        { id: 'srsp', ru: 'СРСП', kk: 'СОӨЖ', t: { ru: 165, kk: 272, en: 857 } },
        { id: 'srm', ru: 'СРМ', kk: 'СРМ', t: { ru: 218 } },
        { id: 'srmp', ru: 'СРМП', kk: 'МӨОЖ', t: { ru: 381, kk: 408 } },
        { id: 'sr', ru: 'Самостоятельная работа', kk: 'Самостоятельная работа', t: { ru: 775 } },
        { id: 'seminar', ru: 'Семинар', kk: 'Семинар', t: { ru: 579 } },
        { id: 'idz', ru: 'ИДЗ', kk: 'ИДЗ', t: { ru: 747 } },
        { id: 'rgr', ru: 'РГР', kk: 'РГР', t: { ru: 936 } },
        { id: 'comm', ru: 'Коммерческий проект', kk: 'Коммерческий проект', t: { ru: 963 } },
        { id: 'rub', ru: 'Рубежный контроль', kk: 'Рубежный контроль', t: { ru: 991 } },
        { id: 'zhut', ru: 'ЖҰТ', kk: 'ЖҰТ', t: { kk: 720 } },
        { id: 'en_lab', ru: 'Laboratory work (English)', kk: 'Laboratory work (English)', t: { en: 909 } },
        { id: 'en_report', ru: 'Report (English)', kk: 'Report (English)', t: { en: 607 } },
        { id: 'en_siw', ru: "Student's independent work (English)", kk: "Student's independent work (English)", t: { en: 635 } },
        { id: 'en_tsis', ru: 'TSIS (English)', kk: 'TSIS (English)', t: { en: 857 } },
        { id: 'en_sis', ru: 'SIS (English)', kk: 'SIS (English)', t: { en: 883 } }
    ];
    const ENGLISH_TYPES = {
        diploma: 'Diploma thesis', lab: 'Laboratory work', zerth: 'Laboratory work', practical: 'Practical work', tazh: 'Practical work',
        course: 'Coursework', semestr: 'Semester work', referat: 'Research paper', essay: 'Essay', doklad: 'Presentation paper', otchet: 'Report',
        srs: 'Independent student work (SRS)', srsp: 'Supervised independent work (SRSP)', srm: 'Independent master’s work', srmp: 'Supervised master’s work',
        sr: 'Independent work', seminar: 'Seminar', idz: 'Individual homework', rgr: 'Calculation and graphic work', comm: 'Commercial project',
        rub: 'Midterm assessment', zhut: 'Individual assignment (Kazakh form)', en_lab: 'Laboratory work (English)', en_report: 'Report (English)',
        en_siw: 'Student’s independent work (English)', en_tsis: 'TSIS (English)', en_sis: 'SIS (English)'
    };
    let currentLang = language;
    let selectedFile = null;
    let resultBlob = null;
    let jobId = 0;
    let editTimer = null;
    let resultName = null;
    let sourceLang = null;
    let isReading = false;
    let importSummary = '';
    let sourceDoc = null;
    let changedFields = {};
    let boundaryOptions = [];
    let boundaryTargets = [];
    let boundaryIndex = 0;
    let boundaryLine = null;
    let boundaryRenderId = 0;
    let draggingBoundary = false;

    function store(key, val) { try { localStorage.setItem('norm_' + key, val); } catch (e) {} }

    function uiText(ru, kk, en) {
        if (currentLang === 'kk') return kk;
        if (currentLang === 'en') return en;
        return ru;
    }

    function instituteByName(value) {
        if (!value) return null;
        for (let index = 0; index < UNIVERSITY.length; index++) {
            const institute = UNIVERSITY[index];
            for (const lang in institute.name) {
                if (institute.name[lang] === value) return institute;
            }
        }
        return null;
    }

    function refreshUniversityFields(instituteValue, departmentValue) {
        const instituteSelect = getElement('title_institute');
        const departmentSelect = getElement('title_department');
        const selected = instituteByName(instituteValue);
        instituteSelect.innerHTML = '';
        instituteSelect.add(new Option(uiText('Выберите институт', 'Институтты таңдаңыз', 'Select an institute'), ''));
        for (let index = 0; index < UNIVERSITY.length; index++) {
            const institute = UNIVERSITY[index];
            const name = institute.name[currentLang];
            instituteSelect.add(new Option(name, name));
        }
        if (selected) instituteValue = selected.name[currentLang];
        else if (instituteValue) instituteSelect.add(new Option(instituteValue, instituteValue));
        instituteSelect.value = instituteValue;

        departmentSelect.innerHTML = '';
        let placeholder = uiText('Выберите институт', 'Институтты таңдаңыз', 'Select an institute');
        if (selected) placeholder = selected.departments.length
            ? uiText('Выберите кафедру', 'Кафедраны таңдаңыз', 'Select a department')
            : uiText('Не найдено', 'Табылмады', 'Not found');
        if (!selected && instituteValue) placeholder = uiText('Кафедра из документа', 'Құжаттағы кафедра', 'Department from the document');
        departmentSelect.add(new Option(placeholder, ''));
        if (selected) {
            for (let index = 0; index < selected.departments.length; index++) {
                const department = selected.departments[index];
                for (const lang in department.name) {
                    if (department.name[lang] === departmentValue) departmentValue = department.name[currentLang];
                }
                const name = department.name[currentLang];
                departmentSelect.add(new Option(name, name));
            }
        }
        let found = !departmentValue;
        for (let index = 0; index < departmentSelect.options.length; index++) {
            if (departmentSelect.options[index].value === departmentValue) found = true;
        }
        if (!found) departmentSelect.add(new Option(departmentValue, departmentValue));
        departmentSelect.value = departmentValue;
        departmentSelect.disabled = !departmentValue && (!selected || !selected.departments.length);
        updateWorkNumberField();
    }

    function usesWorkNumber(type, instituteName) {
        if (type === 'diploma' || type === 'otchet' || type === 'en_report') return false;
        const institute = instituteByName(instituteName);
        return !institute || institute.id !== 'military';
    }

    function updateWorkNumberField() {
        const input = getElement('title_number');
        const visible = usesWorkNumber(getElement('document_type').value, getElement('title_institute').value);
        input.parentNode.hidden = !visible;
        input.disabled = !visible;
    }

    function updateUI() {
        const t = TEXTS[currentLang];
        const typeVal = getElement('document_type').value;

        const map = {
            'lbl-doc-type': t.document_type, 'lbl-topic': t.topic,
            'lbl-author': t.author, 'lbl-code': t.code,
            'lbl-institute': t.institute, 'lbl-department': t.department,
            'lbl-teacher': t.teacher, 'lbl-group': t.group,
            'process-btn': t.process_button, 'clear-btn': t.clear_button,
            'download-word-btn': t.download_word, 'download-pdf-btn': t.download_pdf
        };
        for (const id in map) getElement(id).innerText = map[id];
        updateCompactLabels();
        getElement('lbl-number').innerText = uiText("Номер работы", "Жұмыс нөмірі", "Work number");

        refreshUniversityFields(getElement('title_institute').value, getElement('title_department').value);
        if (!selectedFile) {
            getElement('upload-label').innerText = '';
            getElement('docx-preview-box').innerText = t.preview_empty;
        }

        const sel = getElement('document_type');
        sel.innerHTML = "";
        for (let index = 0; index < ENTRIES.length; index++) {
            const en = ENTRIES[index];
            if (['lab', 'practical', 'srm', 'srmp', 'sr', 'idz', 'rgr', 'comm', 'rub', 'zhut'].includes(en.id) || en.id.startsWith('en_')) continue;
            const o = document.createElement('option');
            o.value = en.id; o.innerText = currentLang === 'en' ? ENGLISH_TYPES[en.id] : en[currentLang] || en.ru;
            sel.appendChild(o);
        }
        if (typeVal && [...sel.options].some(option => option.value === typeVal)) sel.value = typeVal;
        updateWorkNumberField();
        if (sourceDoc && (sourceDoc.analysis.state === 'uncertain' || sourceDoc.analysis.awaitingChoice)) showTitleBoundary();
    }

    function switchLanguage(lang) {
        if (!TEXTS[lang]) return;
        currentLang = lang;
        store('lang', lang);
        updateUI();
        scheduleProcess();
    }

    function showError(msg) {
        const e = getElement('error-message');
        if (msg) { e.innerText = msg; e.style.display = 'block'; } else { e.style.display = 'none'; }
    }

    async function handleFile(input) {
        if (input.files && input.files[0]) {
            clearTimeout(editTimer);
            const token = ++jobId;
            selectedFile = input.files[0];
            const file = selectedFile;
            isReading = true;
            invalidateResult();
            for (let index = 0; index < FIELD_IDS.length; index++) getElement(FIELD_IDS[index]).value = '';
            sourceDoc = null;
            changedFields = {};
            setStudents([]);
            hideTitleBoundary();
            sourceLang = null;
            importSummary = '';
            getElement('document-status').textContent = '';
            const sizeKb = (selectedFile.size / 1024).toFixed(1);
            getElement('upload-label').innerText = `${selectedFile.name} (${sizeKb} KB)`;
            getElement('process-btn').disabled = true;
            const box = getElement('docx-preview-box');
            box.replaceChildren();
            box.classList.add('docx-preview-empty');
            showError('');
            try {
                const opened = await openDocx(file);
                if (token !== jobId) return;
                sourceDoc = opened;
                opened.analysis.awaitingChoice = opened.analysis.state !== 'existing';
                applyMetadata(opened.analysis.metadata);
                isReading = false;
                if (opened.analysis.awaitingChoice) {
                    showTitleBoundary();
                    getElement('process-btn').innerText = TEXTS[currentLang].process_button;
                    return;
                }
                await processDocument();
            } catch (e) {
                if (token !== jobId) return;
                isReading = false;
                selectedFile = null;
                sourceDoc = null;
                showError(e.message || TEXTS[currentLang].error_docx);
            }
        }
    }

    function applyMetadata(metadata) {
        for (let index = 0; index < FIELD_IDS.length; index++) {
            const id = FIELD_IDS[index];
            if (id === 'title_institute' || id === 'title_department') continue;
            if (!changedFields[id]) getElement(id).value = metadata[id] || '';
        }
        if (!changedFields.title_author) {
            let names = metadata.students || [];
            if (!names.length && metadata.title_author) names = [metadata.title_author];
            setStudents(names);
        }
        const institute = changedFields.title_institute ? getElement('title_institute').value : metadata.title_institute || '';
        const department = changedFields.title_department ? getElement('title_department').value : metadata.title_department || '';
        refreshUniversityFields(institute, department);
        sourceLang = metadata.language;
        if (metadata.docTypeId && !changedFields.document_type) {
            const type = TYPE_ALIASES[metadata.docTypeId] || metadata.docTypeId;
            const select = getElement('document_type');
            if ([...select.options].some(option => option.value === type)) select.value = type;
        }
        updateWorkNumberField();
    }

    function updateCompactLabels() {
        getElement('lbl-author').textContent = uiText("Студенты", "Студенттер", "Students");
        getElement('add-student-btn').textContent = '+';
        getElement('add-student-btn').setAttribute('aria-label', uiText("Добавить студента", "Студент қосу", "Add student"));
        getElement('add-student-btn').title = uiText("Добавить студента", "Студент қосу", "Add student");
        getElement('upload-action').textContent = TEXTS[currentLang].upload_button;
        getElement('title_author').placeholder = uiText('Фамилия Имя', 'Тегі Аты', 'Full name');
        getElement('title_number').placeholder = uiText('Необязательно', 'Міндетті емес', 'Optional');
        getElement('title_author').setAttribute('aria-label', uiText('Студент 1', 'Студент 1', 'Student 1'));
        getElement('file-input').setAttribute('aria-label', TEXTS[currentLang].upload_button + ' DOCX');
        const students = root.querySelectorAll('#students-list .remove-student');
        for (let index = 0; index < students.length; index++) students[index].setAttribute('aria-label', uiText('Удалить студента', 'Студентті өшіру', 'Remove student'));
        getElement('process-btn').textContent = uiText("Применить оформление", "Рәсімдеуді қолдану", "Apply formatting");
        getElement('download-word-btn').textContent = uiText("Скачать", "Жүктеу", "Download");
        getElement('download-pdf-btn').textContent = uiText("Печать", "Басып шығару", "Print");
    }

    function getStudents() {
        const names = [];
        const inputs = root.querySelectorAll('#students-list input');
        for (let index = 0; index < inputs.length; index++) {
            const name = inputs[index].value.trim();
            if (name) names.push(name);
        }
        return names;
    }

    function addStudent(name) {
        const row = document.createElement('div');
        row.className = 'student-row';
        const input = document.createElement('input');
        input.type = 'text';
        input.value = typeof name === 'string' ? name : '';
        input.setAttribute('aria-label', uiText("Фамилия и имя студента", "Студенттің аты-жөні", "Student full name"));
        listen(input, 'input', function () {
            changedFields.title_author = true;
            scheduleProcess();
        });
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'remove-student';
        remove.textContent = '×';
        remove.setAttribute('aria-label', uiText("Удалить студента", "Студентті өшіру", "Remove student"));
        listen(remove, 'click', function () {
            row.remove();
            changedFields.title_author = true;
            scheduleProcess();
        });
        row.appendChild(input);
        row.appendChild(remove);
        getElement('students-list').appendChild(row);
        if (typeof name !== 'string') input.focus();
    }

    function setStudents(names) {
        const rows = root.querySelectorAll('#students-list .student-row');
        for (let index = 1; index < rows.length; index++) rows[index].remove();
        getElement('title_author').value = names[0] || '';
        for (let index = 1; index < names.length; index++) addStudent(names[index]);
    }

    function hideTitleBoundary() {
        boundaryRenderId++;
        getElement('title-boundary-panel').hidden = true;
        getElement('docx-preview-box').hidden = false;
        boundaryOptions = [];
        boundaryTargets = [];
        boundaryLine?.remove();
        boundaryLine = null;
    }

    function showTitleBoundary() {
        invalidateResult();
        getElement('process-btn').disabled = true;
        getElement('title-boundary-panel').hidden = false;
        getElement('docx-preview-box').hidden = false;
        getElement('title-boundary-message').textContent = uiText("Перетащите синюю линию в документе под последним элементом титульного листа.", "Көк сызықты құжатта титул бетінің соңғы элементінің астына апарыңыз.", "Drag the blue line below the last item of the title page.");
        getElement('no-title-btn').textContent = uiText("Нет титульника — создать автоматически", "Титул жоқ — автоматты түрде жасау", "No title page — create automatically");
        getElement('confirm-title-btn').textContent = uiText("Подтвердить границу", "Шекараны растау", "Confirm boundary");
        getElement('confirm-title-btn').disabled = true;
        boundaryOptions = getBoundaryOptions(sourceDoc.xmlDoc);
        void renderTitleBoundary(++boundaryRenderId);
    }

    function boundaryText(value) {
        return value.replace(/\s+/g, ' ').trim().toLocaleLowerCase();
    }

    function moveTitleBoundary(index, scroll = false) {
        if (!boundaryLine || !boundaryTargets[index]) return;
        boundaryIndex = index;
        const target = boundaryTargets[index];
        target.after(boundaryLine);
        boundaryLine.setAttribute('aria-valuenow', String(index + 1));
        boundaryLine.setAttribute('aria-valuetext', boundaryOptions[index].text);
        getElement('confirm-title-btn').disabled = false;
        if (scroll) boundaryLine.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }

    async function renderTitleBoundary(renderId) {
        const box = getElement('docx-preview-box');
        box.replaceChildren();
        box.classList.add('docx-preview-empty');
        box.textContent = uiText('Открываем документ…', 'Құжат ашылуда…', 'Opening document…');
        try {
            const staging = document.createElement('div');
            await docx.renderAsync(await sourceDoc.file.arrayBuffer(), staging, null, {
                className: 'control-docx', inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: true
            });
            if (renderId !== boundaryRenderId) return;
            box.replaceChildren(...staging.childNodes);
            box.classList.remove('docx-preview-empty');
            const blocks = Array.from(box.querySelectorAll('section.control-docx article > p, section.control-docx article > table'));
            let cursor = 0;
            let previousBlock = -1;
            boundaryTargets = boundaryOptions.map(option => {
                if (option.blockIndex === previousBlock) return blocks[Math.max(0, cursor - 1)] || null;
                previousBlock = option.blockIndex;
                const expected = boundaryText(option.text);
                let found = -1;
                if (expected && !/^(пустая строка|логотип)/i.test(expected)) {
                    for (let i = cursor; i < Math.min(blocks.length, cursor + 24); i++) {
                        const actual = boundaryText(blocks[i].textContent || '');
                        if (actual && (actual.includes(expected.slice(0, 45)) || expected.includes(actual.slice(0, 45)))) { found = i; break; }
                    }
                }
                if (found < 0) found = Math.min(cursor, blocks.length - 1);
                cursor = found + 1;
                return blocks[found] || null;
            });
            boundaryLine = document.createElement('div');
            boundaryLine.className = 'title-boundary-line';
            boundaryLine.tabIndex = 0;
            boundaryLine.setAttribute('role', 'slider');
            boundaryLine.setAttribute('aria-label', uiText('Конец титульного листа', 'Титул бетінің соңы', 'End of title page'));
            boundaryLine.setAttribute('aria-valuemin', '1');
            boundaryLine.setAttribute('aria-valuemax', String(boundaryOptions.length));
            boundaryLine.innerHTML = '<span class="boundary-handle" aria-hidden="true">⋮⋮</span><span class="boundary-line-label"></span>';
            boundaryLine.querySelector('.boundary-line-label').textContent = uiText('Конец титульного листа · перетащите', 'Титул бетінің соңы · жылжытыңыз', 'End of title page · drag');
            listen(boundaryLine, 'keydown', event => {
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                event.preventDefault();
                const step = event.key === 'ArrowUp' ? -1 : 1;
                let next = boundaryIndex + step;
                while (next >= 0 && next < boundaryTargets.length && !boundaryTargets[next]) next += step;
                if (next >= 0 && next < boundaryTargets.length) moveTitleBoundary(next, true);
            });
            const suggested = boundaryOptions.findIndex(option => /^(алматы|almaty)\s+\d{4}/i.test(option.text));
            moveTitleBoundary(suggested >= 0 ? suggested : Math.min(12, boundaryOptions.length - 1), true);
            fitPreview();
            updatePageCount();
        } catch (error) {
            if (renderId !== boundaryRenderId) return;
            showError(error.message || uiText('Не удалось открыть документ.', 'Құжат ашылмады.', 'Could not open the document.'));
        }
    }

    async function confirmTitleBoundary() {
        const option = boundaryOptions[boundaryIndex];
        if (!option || !sourceDoc) return;
        sourceDoc.analysis.awaitingChoice = false;
        sourceDoc.analysis.state = 'existing';
        sourceDoc.analysis.boundary = { blockIndex: option.blockIndex, breakIndex: option.breakIndex };
        sourceDoc.analysis.metadata = metadataFromBoundary(sourceDoc.xmlDoc, option);
        applyMetadata(sourceDoc.analysis.metadata);
        hideTitleBoundary();
        await processDocument();
    }

    async function confirmNoTitle() {
        if (!sourceDoc) return;
        sourceDoc.analysis.awaitingChoice = false;
        sourceDoc.analysis.state = 'absent';
        sourceDoc.analysis.boundary = null;
        hideTitleBoundary();
        await processDocument();
    }

    let lastReport = null;
    function closeReport() {
        const dialog = getElement('format-report');
        if (dialog.open) dialog.close();
    }
    function showReport() {
        if (!lastReport || !resultBlob) return;
        const r = lastReport;
        getElement('report-title').textContent = uiText('Оформление готово', 'Рәсімдеу аяқталды', 'Formatting complete');
        getElement('report-subtitle').textContent = uiText('Документ готов к скачиванию', 'Құжат жүктеуге дайын', 'Your document is ready to download');
        getElement('report-file').textContent = selectedFile.name;
        getElement('report-pages').textContent = uiText('Страниц: ', 'Беттер: ', 'Pages: ') + r.pages;
        getElement('report-images').textContent = uiText('Рисунков: ', 'Суреттер: ', 'Figures: ') + r.images;
        getElement('report-heading').textContent = uiText('Исправлено в документе', 'Құжатта түзетілді', 'Updated in the document');
        getElement('report-close').setAttribute('aria-label', uiText('Закрыть', 'Жабу', 'Close'));
        const list = getElement('report-changes'); list.replaceChildren();
        const add = (title, detail) => {
            const li = document.createElement('li');
            const strong = document.createElement('strong'); strong.textContent = title;
            const text = document.createElement('span'); text.textContent = detail;
            li.append(strong, text); list.append(li);
        };
        add(uiText('Титульный лист', 'Титул беті', 'Title page'), r.replacedTitle
            ? uiText('Заменён выбранным шаблоном университета', 'Университеттің таңдалған үлгісімен ауыстырылды', 'Replaced with the selected university template')
            : uiText('Создан по выбранному шаблону университета', 'Университеттің таңдалған үлгісі бойынша жасалды', 'Created from the selected university template'));
        if(r.titleCompacted) add(uiText('Титул на одном листе', 'Титул бір бетте', 'Single-page title'), uiText('Уменьшены лишние отступы, длинные поля размещены на первой странице', 'Артық шегіністер азайтылды, ұзын өрістер бірінші бетке орналастырылды', 'Excess spacing reduced to keep all title fields on the first page'));
        if (r.paragraphs) add(uiText('Оформление текста', 'Мәтінді рәсімдеу', 'Text formatting'),
            `${r.settings.fontFamily}, ${r.settings.fontSize} pt · ` + uiText('обработано абзацев: ', 'өңделген абзацтар: ', 'paragraphs updated: ') + r.paragraphs);
        if (r.imageLayout || r.resized || r.floating) add(uiText('Расположение рисунков', 'Суреттердің орналасуы', 'Figure layout'),
            uiText('По центру, без выхода за поля. Уменьшено: ', 'Ортаға, жиектерден шықпай. Кішірейтілді: ', 'Centred within page margins. Resized: ') + r.resized);
        if (r.captions) add(uiText('Подписи к рисункам', 'Сурет атаулары', 'Figure captions'),
            uiText('Номера и описания сохранены, подписи связаны с рисунками: ', 'Нөмірлер мен сипаттамалар сақталды, суреттермен байланыстырылды: ', 'Numbers and descriptions preserved, kept with their figures: ') + r.captions);
        add(uiText('Страницы документа', 'Құжат беттері', 'Document pages'),
            uiText('Поля и разрывы страниц приведены к выбранным параметрам', 'Жиектер мен бет үзілімдері таңдалған параметрлерге келтірілді', 'Margins and page breaks applied using the selected settings'));
        if (!getElement('format-report').open) getElement('format-report').show();
    }

    function invalidateResult() {
        closeReport();
        resultBlob = null;
        resultName = null;
        getElement('download-word-btn').disabled = true;
        getElement('download-pdf-btn').disabled = true;
    }

    function scheduleProcess() {
        if (!selectedFile || isReading) return;
        jobId++;
        invalidateResult();
        clearTimeout(editTimer);
        editTimer = setTimeout(() => processDocument(false), 500);
    }

    const PPR_ORDER = ['pStyle','keepNext','keepLines','pageBreakBefore','framePr','widowControl','numPr','suppressLineNumbers','pBdr','shd','tabs','suppressAutoHyphens','kinsoku','wordWrap','overflowPunct','topLinePunct','autoSpaceDE','autoSpaceDN','bidi','adjustRightInd','snapToGrid','spacing','ind','contextualSpacing','mirrorIndents','suppressOverlap','jc','textDirection','textAlignment','textboxTightWrap','outlineLvl','divId','cnfStyle','rPr','sectPr','pPrChange'];
    const RPR_ORDER = ['rStyle','rFonts','b','bCs','i','iCs','caps','smallCaps','strike','dstrike','outline','shadow','emboss','imprint','noProof','snapToGrid','vanish','webHidden','color','spacing','w','kern','position','sz','szCs','highlight','u','effect','bdr','shd','fitText','vertAlign','rtl','cs','em','lang','eastAsianLayout','specVanish','oMath'];
    const SECT_ORDER = ['headerReference','footerReference','footnotePr','endnotePr','type','pgSz','pgMar','paperSrc','pgBorders','lnNumType','pgNumType','cols','formProt','vAlign','noEndnote','titlePg','textDirection','bidi','rtlGutter','docGrid','printerSettings','sectPrChange'];

    function child(parent, name) {
        for (const c of parent.children) if (c.localName === name && c.namespaceURI === W) return c;
        return null;
    }
    function setAttrs(e, attrs) { for (const k in attrs) e.setAttributeNS(W, 'w:' + k, String(attrs[k])); }
    function ensure(parent, name, order) {
        let c = child(parent, name);
        if (c) return c;
        c = parent.ownerDocument.createElementNS(W, 'w:' + name);
        const idx = order.indexOf(name);
        let before = null;
        for (const x of parent.children) {
            if (order.indexOf(x.localName) > idx) { before = x; break; }
        }
        parent.insertBefore(c, before);
        return c;
    }
    function removeAll(parent, name) {
        for (const c of Array.from(parent.children)) if (c.localName === name) parent.removeChild(c);
    }
    function inTable(node) {
        for (let n = node.parentNode; n; n = n.parentNode) if (n.localName === 'tbl') return true;
        return false;
    }
    function esc(s) {
        return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function readSettings() {
        return {
            fontFamily: FONT, fontSize: 14, lineSpacing: 1.5,
            left: 30, right: 20, top: 20, bottom: 20, indent: 12.5,
            docTypeId: getElement('document_type').value,
            number: usesWorkNumber(getElement('document_type').value, getElement('title_institute').value) ? getElement('title_number').value.trim() : '',
            topic: getElement('title_topic').value.trim(),
            author: getElement('title_author').value.trim(),
            students: getStudents(),
            code: getElement('title_code').value.trim(),
            year: String(new Date().getFullYear()),
            institute: getElement('title_institute').value.trim(),
            department: getElement('title_department').value.trim(),
            teacher: getElement('title_teacher').value.trim(),
            group: getElement('title_group').value.trim()
        };
    }

    function formatRun(r, s, bold) {
        let rPr = child(r, 'rPr');
        if (!rPr) {
            rPr = r.ownerDocument.createElementNS(W, 'w:rPr');
            r.insertBefore(rPr, r.firstChild);
        }
        formatRPr(rPr, s, bold);
    }
    function formatRPr(rPr, s, bold) {
        const f = ensure(rPr, 'rFonts', RPR_ORDER);
        const cur = f.getAttributeNS(W, 'ascii') || '';
        if (!/courier|consolas|mono|lucida console/i.test(cur)) { // моноширинный шрифт (код) оставляем
            for (const a of ['asciiTheme', 'hAnsiTheme', 'eastAsiaTheme', 'csTheme']) f.removeAttributeNS(W, a);
            const font = s.fontFamily || FONT;
            setAttrs(f, { ascii: font, hAnsi: font, cs: font, eastAsia: font });
        }
        const half = Math.round(s.fontSize * 2);
        setAttrs(ensure(rPr, 'sz', RPR_ORDER), { val: half });
        setAttrs(ensure(rPr, 'szCs', RPR_ORDER), { val: half });
        if (bold) { ensure(rPr, 'b', RPR_ORDER); ensure(rPr, 'bCs', RPR_ORDER); }
    }

    // стили-заголовки (по имени "heading N" / outlineLvl) из styles.xml
    function headingStyleIds(stDoc) {
        const ids = { headings: [], listStyles: [] };
        if (!stDoc) return ids;
        const bases = {};
        let styleCount = 0;
        for (const st of Array.from(stDoc.getElementsByTagNameNS(W, 'style'))) {
            const id = st.getAttributeNS(W, 'styleId');
            const nm = child(st, 'name');
            const name = nm ? (nm.getAttributeNS(W, 'val') || '') : '';
            const pPr = child(st, 'pPr');
            if (pPr && child(pPr, 'numPr')) ids.listStyles.push(id);
            const base = child(st, 'basedOn');
            if (base) { bases[id] = base.getAttributeNS(W, 'val'); styleCount++; }
            if (/^(heading|заголовок|title|название)/i.test(name) || (pPr && child(pPr, 'outlineLvl'))) ids.headings.push(id);
        }
        for (let i = 0; i < styleCount; i++) {
            let changed = false;
            for (const id in bases) {
                const base = bases[id];
                if (ids.headings.indexOf(base) >= 0 && ids.headings.indexOf(id) < 0) { ids.headings.push(id); changed = true; }
                if (ids.listStyles.indexOf(base) >= 0 && ids.listStyles.indexOf(id) < 0) { ids.listStyles.push(id); changed = true; }
            }
            if (!changed) break;
        }
        return ids;
    }

    // ширина текста в твипсах -> сжимаем таблицы и рисунки, которые не влезают в новые поля
    function fitWidths(xmlDoc, textW, settings) {
        function pageSpace(node) {
            let width = textW;
            let height = 16838 - Math.round(((settings && settings.top + settings.bottom) || 40) * MM);
            if (!settings) return { width: width, height: height };
            const body = xmlDoc.getElementsByTagNameNS(W, 'body')[0];
            let top = node;
            while (top.parentNode && top.parentNode !== body) top = top.parentNode;
            for (let element = top; element; element = element.nextElementSibling) {
                const section = element.localName === 'sectPr' ? element : element.getElementsByTagNameNS(W, 'sectPr')[0];
                if (!section) continue;
                const size = child(section, 'pgSz');
                const landscape = size && (size.getAttributeNS(W, 'orient') === 'landscape' || Number(size.getAttributeNS(W, 'w')) > Number(size.getAttributeNS(W, 'h')));
                width = (landscape ? 16838 : 11906) - Math.round((settings.left + settings.right) * MM);
                height = (landscape ? 11906 : 16838) - Math.round((settings.top + settings.bottom) * MM);
                const columns = child(section, 'cols');
                if (columns) {
                    const count = Number(columns.getAttributeNS(W, 'num')) || columns.getElementsByTagNameNS(W, 'col').length || 1;
                    const gap = Number(columns.getAttributeNS(W, 'space')) || 0;
                    width = (width - gap * (count - 1)) / count;
                    const column = child(columns, 'col');
                    if (column && Number(column.getAttributeNS(W, 'w')) > 0) width = Math.min(width, Number(column.getAttributeNS(W, 'w')));
                }
                break;
            }
            for (let parent = node.parentNode; parent && parent !== body; parent = parent.parentNode) {
                if (parent.localName !== 'tc') continue;
                const properties = child(parent, 'tcPr');
                const cellWidth = properties && child(properties, 'tcW');
                if (cellWidth && cellWidth.getAttributeNS(W, 'type') === 'dxa') width = Math.min(width, Math.max(1, Number(cellWidth.getAttributeNS(W, 'w')) - 216));
            }
            return { width: width, height: height };
        }
        function widthFor(node) {
            return pageSpace(node).width;
        }
        for (const tbl of Array.from(xmlDoc.getElementsByTagNameNS(W, 'tbl'))) {
            const grid = child(tbl, 'tblGrid');
            if (!grid) continue;
            const cols = [];
            let total = 0;
            for (let index = 0; index < grid.children.length; index++) {
                const column = grid.children[index];
                if (column.localName !== 'gridCol') continue;
                cols.push(column);
                total += parseInt(column.getAttributeNS(W, 'w'), 10) || 0;
            }
            const width = widthFor(tbl);
            if (!total || total <= width) continue;
            const k = width / total;
            for (let index = 0; index < cols.length; index++) {
                setAttrs(cols[index], { w: Math.floor((parseInt(cols[index].getAttributeNS(W, 'w'), 10) || 0) * k) });
            }
            for (const w of Array.from(tbl.getElementsByTagNameNS(W, 'tcW')).concat(Array.from(tbl.getElementsByTagNameNS(W, 'tblW')))) {
                let owner = w.parentNode;
                while (owner && owner.localName !== 'tbl') owner = owner.parentNode;
                if (owner !== tbl) continue;
                if (w.getAttributeNS(W, 'type') === 'dxa') setAttrs(w, { w: Math.floor((parseInt(w.getAttributeNS(W, 'w'), 10) || 0) * k) });
            }
        }
        const WP = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
        const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
        const anchors = Array.from(xmlDoc.getElementsByTagNameNS(WP, 'anchor'));
        for (let index = 0; index < anchors.length; index++) {
            const anchor = anchors[index];
            const inline = xmlDoc.createElementNS(WP, 'wp:inline');
            for (const name of ['extent', 'effectExtent', 'docPr', 'cNvGraphicFramePr']) {
                const elements = anchor.getElementsByTagNameNS(WP, name);
                if (elements.length) inline.appendChild(elements[0].cloneNode(true));
            }
            const graphic = anchor.getElementsByTagNameNS(A, 'graphic')[0];
            if (graphic) {
                inline.appendChild(graphic.cloneNode(true));
                anchor.parentNode.replaceChild(inline, anchor);
            }
        }
        for (const inl of Array.from(xmlDoc.getElementsByTagNameNS(WP, 'inline'))) {
            const space = pageSpace(inl);
            const maxWidth = Math.max(1, space.width - 120) * 635;
            const maxHeight = Math.max(1, space.height - 960) * 635;
            const ext = inl.getElementsByTagNameNS(WP, 'extent')[0];
            if (!ext) continue;
            const cx = parseInt(ext.getAttribute('cx'), 10), cy = parseInt(ext.getAttribute('cy'), 10);
            if (!(cx > 0 && cy > 0)) continue;
            const scale = Math.min(1, maxWidth / cx, maxHeight / cy);
            ext.setAttribute('cx', String(Math.floor(cx * scale)));
            ext.setAttribute('cy', String(Math.floor(cy * scale)));
            const transforms = inl.getElementsByTagNameNS(A, 'xfrm');
            for (let index = 0; index < transforms.length; index++) {
                const dimensions = transforms[index].getElementsByTagNameNS(A, 'ext')[0];
                if (!dimensions) continue;
                dimensions.setAttribute('cx', String(Math.floor(Number(dimensions.getAttribute('cx')) * scale)));
                dimensions.setAttribute('cy', String(Math.floor(Number(dimensions.getAttribute('cy')) * scale)));
            }
            const effects = inl.getElementsByTagNameNS(WP, 'effectExtent')[0];
            if (effects) {
                for (const side of ['l', 't', 'r', 'b']) {
                    if (effects.hasAttribute(side)) effects.setAttribute(side, String(Math.floor(Number(effects.getAttribute(side)) * scale)));
                }
            }
            for (let parent = inl.parentNode; parent; parent = parent.parentNode) {
                if (parent.localName !== 'tr') continue;
                const rowProperties = child(parent, 'trPr');
                const rowHeight = rowProperties && child(rowProperties, 'trHeight');
                if (rowHeight && rowHeight.getAttributeNS(W, 'hRule') === 'exact') setAttrs(rowHeight, { hRule: 'atLeast' });
            }
        }
        const vml = 'urn:schemas-microsoft-com:vml';
        const shapes = xmlDoc.getElementsByTagNameNS(vml, 'shape');
        for (let index = 0; index < shapes.length; index++) {
            const shape = shapes[index];
            if (!shape.getElementsByTagNameNS(vml, 'imagedata').length) continue;
            const style = shape.getAttribute('style') || '';
            const width = style.match(/(?:^|;)\s*width\s*:\s*([\d.]+)(pt|px|in|cm|mm)/i);
            const height = style.match(/(?:^|;)\s*height\s*:\s*([\d.]+)(pt|px|in|cm|mm)/i);
            if (!width || !height) continue;
            const units = { pt: 20, px: 15, in: 1440, cm: MM * 10, mm: MM };
            const space = pageSpace(shape);
            const scale = Math.min(1, (space.width - 120) / (Number(width[1]) * units[width[2].toLowerCase()]), (space.height - 960) / (Number(height[1]) * units[height[2].toLowerCase()]));
            if (scale < 1 && scale > 0) {
                let resized = style.replace(width[0], width[0].replace(width[1] + width[2], (Number(width[1]) * scale).toFixed(3) + width[2]));
                resized = resized.replace(height[0], height[0].replace(height[1] + height[2], (Number(height[1]) * scale).toFixed(3) + height[2]));
                shape.setAttribute('style', resized);
            }
        }
    }

    // удаление титульного листа, уже имеющегося в загруженном документе
    function removeExistingTitle(xmlDoc) {
        // титульников может быть несколько подряд (например, файл уже обрабатывался ранее)
        let n = 0;
        while (n < 4 && removeOneTitle(xmlDoc)) n++;
        return n > 0;
    }

    function removeOneTitle(xmlDoc) {
        const body = xmlDoc.getElementsByTagNameNS(W, 'body')[0];
        const range = titleRange(xmlDoc);
        if (!range) return false;
        for (const el of range) body.removeChild(el);
        return true;
    }

    function formatBody(xmlDoc, s, headStyles) {
        const body = xmlDoc.getElementsByTagNameNS(W, 'body')[0];
        const line = Math.round(s.lineSpacing * 240);
        const indent = Math.round(s.indent * MM);
        fitWidths(xmlDoc, 11906 - Math.round((s.left + s.right) * MM), s);

        for (const p of Array.from(xmlDoc.getElementsByTagNameNS(W, 'p'))) {
            let pPr = child(p, 'pPr');
            if (!pPr) { pPr = xmlDoc.createElementNS(W, 'w:pPr'); p.insertBefore(pPr, p.firstChild); }

            const pStyle = child(pPr, 'pStyle');
            const style = pStyle ? (pStyle.getAttributeNS(W, 'val') || '') : '';
            const heading = headStyles.headings.indexOf(style) >= 0 || /^(heading|заголовок|title|название)/i.test(style) || !!child(pPr, 'outlineLvl');
            const hasImage = p.getElementsByTagNameNS(W, 'drawing').length > 0 || p.getElementsByTagNameNS(W, 'pict').length > 0;
            const imageOnly = hasImage && !paragraphText(p);
            const listed = !!child(pPr, 'numPr') || headStyles.listStyles.indexOf(style) >= 0;
            const table = inTable(p);
            const hasText = p.textContent.trim().length > 0;
            const jcEl = child(pPr, 'jc');
            const jc = jcEl ? jcEl.getAttributeNS(W, 'val') : '';
            const aligned = jc === 'center' || jc === 'right' || jc === 'end';

            const sp = ensure(pPr, 'spacing', PPR_ORDER);
            for (const a of ['beforeLines', 'afterLines', 'beforeAutospacing', 'afterAutospacing']) sp.removeAttributeNS(W, a);
            // Explicit point spacing prevents Word font metrics from changing preview pagination.
            setAttrs(sp, { line: Math.round(s.fontSize * 20 * (table ? 1.2 : s.lineSpacing)), lineRule: 'exact', before: 0, after: heading ? 240 : 0 });
            if (hasImage) {
                setAttrs(sp, { line: 240, lineRule: 'auto', before: 0, after: 0 });
                if (imageOnly) {
                    setAttrs(ensure(pPr, 'keepLines', PPR_ORDER), { val: 1 });
                    removeAll(pPr, 'keepNext');
                }
            }

            if (!table && !listed) {
                const ind = ensure(pPr, 'ind', PPR_ORDER);
                for (const a of ['firstLine', 'hanging', 'firstLineChars', 'hangingChars']) ind.removeAttributeNS(W, a);
                if (!heading && hasText && !aligned) setAttrs(ind, { firstLine: indent });
                else setAttrs(ind, { firstLine: 0 });
            }
            if (!table && !heading && hasText && !aligned) setAttrs(ensure(pPr, 'jc', PPR_ORDER), { val: 'both' });
            if (imageOnly && !table) setAttrs(ensure(pPr, 'jc', PPR_ORDER), { val: 'center' });
            if (heading) setAttrs(sp, { before: 240, after: 240 });

            const markRPr = child(pPr, 'rPr');
            if (markRPr) formatRPr(markRPr, s, heading);
            for (const r of Array.from(p.getElementsByTagNameNS(W, 'r'))) formatRun(r, s, heading);
        }

        // страница A4 + поля + нумерация страниц
        const sects = [];
        const allSections = xmlDoc.getElementsByTagNameNS(W, 'sectPr');
        for (let index = 0; index < allSections.length; index++) {
            if (allSections[index].parentNode.localName !== 'pPrChange') sects.push(allSections[index]);
        }
        if (!sects.length) {
            const sp = xmlDoc.createElementNS(W, 'w:sectPr');
            body.appendChild(sp);
            sects.push(sp);
        }
        for (let index = 0; index < sects.length; index++) {
            const sp = sects[index];
            const sz = ensure(sp, 'pgSz', SECT_ORDER);
            const landscape = sz.getAttributeNS(W, 'orient') === 'landscape' || Number(sz.getAttributeNS(W, 'w')) > Number(sz.getAttributeNS(W, 'h'));
            setAttrs(sz, landscape ? { w: 16838, h: 11906, orient: 'landscape' } : { w: 11906, h: 16838 });
            setAttrs(ensure(sp, 'pgMar', SECT_ORDER), {
                top: Math.round(s.top * MM), right: Math.round(s.right * MM),
                bottom: Math.round(s.bottom * MM), left: Math.round(s.left * MM),
                header: 709, footer: 709, gutter: 0
            });
            let hasFooter = false;
            for (let childIndex = 0; childIndex < sp.children.length; childIndex++) {
                const reference = sp.children[childIndex];
                if (reference.localName === 'footerReference' && reference.getAttributeNS(W, 'type') === 'default') hasFooter = true;
            }
            if (hasFooter) continue;
            const fr = xmlDoc.createElementNS(W, 'w:footerReference');
            setAttrs(fr, { type: 'default' });
            fr.setAttributeNS(R, 'r:id', s.footerId || 'rIdGostFooter');
            let before = null;
            for (let childIndex = 0; childIndex < sp.children.length; childIndex++) {
                if (SECT_ORDER.indexOf(sp.children[childIndex].localName) > SECT_ORDER.indexOf('footerReference')) {
                    before = sp.children[childIndex];
                    break;
                }
            }
            sp.insertBefore(fr, before || null);
        }
    }

    const TITLE_LABELS = [
        ['institute', /институт$/i],
        ['department', /кафедра$/i],
        ['topic', /(тема|тақырыбы|тақырып|subject matter)$/i],
        ['teacher', /(преподаватель|оқытушы|оқытушының аты-жөні|checked by)$/i],
        ['student', /(студент|магистрант|written by|witten by|білім алушының аты-жөні|білім алушы)$/i],
        ['specialty', /(специальность|мамандығы|мамандық шифрі|мамандық)$/i],
        ['group', /(группа|тобы|топ|group)$/i]
    ];

    function pickTemplate(entry, language) {
        const order = [language || sourceLang || currentLang, 'ru', 'kk', 'en'];
        for (const l of order) if (entry.t[l] !== undefined) return { key: String(entry.t[l]), lang: l };
        return null;
    }

    function labelOf(buf) {
        const b = buf.replace(/[\s:\u00ac\u00ad_.,;]+$/g, '').trim();
        for (let index = 0; index < TITLE_LABELS.length; index++) {
            if (TITLE_LABELS[index][1].test(b)) return TITLE_LABELS[index][0];
        }
        return null;
    }

    // подставляет значения вместо линий ____ после подписей (Тема, Студент, Группа ...) и год
    function fillTemplate(container, v) {
        const paras = Array.from(container.getElementsByTagNameNS(W, 'p'));
        for (let idx = 0; idx < paras.length; idx++) {
            const p = paras[idx];
            const ts = Array.from(p.getElementsByTagNameNS(W, 't'));
            if (!ts.length) continue;
            let full = '';
            for (let textIndex = 0; textIndex < ts.length; textIndex++) full += ts[textIndex].textContent;

            // год: «Алматы 2018 г»
            if (/^\s*(алматы|almaty)\s+\d{4}/i.test(full)) {
                ts[0].textContent = full.replace(/\b\d{4}\b/, v.year || '____');
                for (let textIndex = 1; textIndex < ts.length; textIndex++) ts[textIndex].textContent = '';
                continue;
            }
            if (!/_{3,}/.test(full)) continue;

            // казахские формы: «______ институты», «______ кафедрасы»
            const suffix = /институты\s*$/i.test(full) ? 'institute' : /кафедрасы\s*$/i.test(full) ? 'department' : null;

            const organization = suffix || labelOf(full.split(/_{3,}/)[0]);
            if ((organization === 'institute' || organization === 'department') && v[organization]) {
                ts[0].textContent = v[organization];
                for (let position = 1; position < ts.length; position++) ts[position].textContent = '';
                continue;
            }

            // подпись может стоять в предыдущем абзаце (форма «Зертханалық»)
            let prevText = '';
            if (idx > 0 && !full.replace(/[_\s]/g, '')) prevText = paras[idx - 1].textContent;

            let buf = prevText, lastFilled = false;
            for (const t of ts) {
                const parts = t.textContent.split(/(_+)/);
                let out = '';
                for (const part of parts) {
                    if (/^_+$/.test(part)) {
                        let name = suffix || labelOf(buf);
                        const val = name ? v[name] : '';
                        if (val) {
                            const sep = (!buf || /[\s:]$/.test(buf) || /[\s:]$/.test(out)) ? '' : ' ';
                            out += sep + val + (suffix ? ' ' : '');
                            lastFilled = true;
                        }
                        else if (!buf.trim() && lastFilled) { /* продолжение подчёркивания после заполненного поля */ }
                        else { out += part; lastFilled = false; }
                        buf = '';
                    } else {
                        out += part;
                        if (part.trim()) lastFilled = false;
                        buf += part;
                    }
                }
                t.textContent = out;
                t.setAttribute('xml:space', 'preserve');
            }
        }
    }

    function writeInstitution(paragraph, value, before) {
        if (!value) return paragraph;
        if (!paragraph) {
            const xml = before.ownerDocument;
            paragraph = xml.createElementNS(W, 'w:p');
            setAttrs(ensure(ensure(paragraph, 'pPr', PPR_ORDER), 'jc', PPR_ORDER), { val: 'center' });
            const run = xml.createElementNS(W, 'w:r');
            run.appendChild(xml.createElementNS(W, 'w:t'));
            paragraph.appendChild(run);
            before.parentNode.insertBefore(paragraph, before);
        }
        const texts = paragraph.getElementsByTagNameNS(W, 't');
        for (let index = 0; index < texts.length; index++) texts[index].textContent = index === 0 ? value : '';
        return paragraph;
    }

    function prepareTitle(root, settings, entry, language) {
        const formParagraphs = Array.from(root.getElementsByTagNameNS(W, 'p'));
        for (let index = 0; index < formParagraphs.length; index++) {
            if (isFormCodeLine(paragraphText(formParagraphs[index]))) formParagraphs[index].remove();
        }
        const paragraphs = Array.from(root.getElementsByTagNameNS(W, 'p'));
        let titleParagraph = null;
        let studentParagraph = null;
        let instituteParagraph = null;
        let departmentParagraph = null;
        for (let index = 0; index < paragraphs.length; index++) {
            const paragraph = paragraphs[index];
            if (inTable(paragraph)) continue;
            const text = paragraphText(paragraph);
            const type = workType(text);
            if (!instituteParagraph && /институт|факультет|institute|faculty/i.test(text)) instituteParagraph = paragraph;
            if (!departmentParagraph && /кафедр|department/i.test(text)) departmentParagraph = paragraph;
            if (!titleParagraph && type && (type === entry.id || (entry.id === 'en_lab' && type === 'lab') || (entry.id === 'en_report' && type === 'otchet'))) titleParagraph = paragraph;
            if (!studentParagraph && /_{3}/.test(text) && /студент|магистрант|written by|witten by|білім алушы/i.test(text)) studentParagraph = paragraph;
        }
        const names = settings.students && settings.students.length ? settings.students : [settings.author || ''];
        const data = {
            topic: settings.topic, student: names[0], specialty: settings.code, year: settings.year,
            institute: settings.institute, department: settings.department, teacher: settings.teacher, group: settings.group
        };
        fillTemplate(root, data);
        // The university practical-work form includes a spare signature rule
        // between the teacher and student rows. It is not an input field.
        for (const paragraph of Array.from(root.children)) {
            if (paragraph.localName !== 'p' || !/^\s*_{8,}\s*$/.test(paragraphText(paragraph))) continue;
            let before = paragraph.previousElementSibling;
            let after = paragraph.nextElementSibling;
            while (before && !paragraphText(before).trim()) before = before.previousElementSibling;
            while (after && !paragraphText(after).trim()) after = after.nextElementSibling;
            if (/преподаватель/i.test(paragraphText(before || root)) && /студент/i.test(paragraphText(after || root))) paragraph.remove();
        }
        if (!titleParagraph) throw new Error('В шаблоне не найден заголовок работы: ' + entry.ru);
        instituteParagraph = writeInstitution(instituteParagraph, settings.institute, departmentParagraph || titleParagraph);
        writeInstitution(departmentParagraph, settings.department, titleParagraph);
        if (!studentParagraph && names[0]) {
            for (let index = 0; index < paragraphs.length; index++) {
                if (!inTable(paragraphs[index]) && paragraphText(paragraphs[index]).indexOf(names[0]) >= 0) {
                    studentParagraph = paragraphs[index];
                    break;
                }
            }
        }
        if (studentParagraph && names.length > 1 && names[0]) {
            let previous = studentParagraph;
            for (let index = 1; index < names.length; index++) {
                const copy = studentParagraph.cloneNode(true);
                const textNodes = copy.getElementsByTagNameNS(W, 't');
                const text = names[index];
                if (textNodes.length) {
                    textNodes[0].textContent = text;
                    for (let position = 1; position < textNodes.length; position++) textNodes[position].textContent = '';
                }
                const properties = child(copy, 'pPr');
                if (properties) removeAll(properties, 'sectPr');
                const control = copy.ownerDocument.createElementNS(W, 'w:sdt');
                const controlProperties = ensure(control, 'sdtPr', ['sdtPr', 'sdtContent']);
                setAttrs(ensure(controlProperties, 'tag', ['tag']), { val: 'norm-student-v1' });
                ensure(control, 'sdtContent', ['sdtPr', 'sdtContent']).appendChild(copy);
                previous.parentNode.insertBefore(control, previous.nextSibling);
                previous = control;
            }
        }
        if (settings.number && usesWorkNumber(settings.docTypeId, settings.institute)) {
            if (!/^\d+(?:[.-]\d+)*$/.test(settings.number)) throw new Error('Номер работы должен содержать цифры.');
            const textNodes = titleParagraph.getElementsByTagNameNS(W, 't');
            if (textNodes.length) textNodes[textNodes.length - 1].textContent += ' №' + settings.number;
        }
        // Explicit paragraph metrics are shared by Word and the browser renderer.
        // Empty template lines otherwise inherit the uploaded document's body style.
        for (const paragraph of Array.from(root.getElementsByTagNameNS(W, 'p'))) {
            const pr = ensure(paragraph, 'pPr', PPR_ORDER);
            const image = paragraph.getElementsByTagNameNS(W, 'drawing').length;
            const empty = !paragraphText(paragraph) && !image;
            const points = inTable(paragraph) ? 10 : Math.min(12, settings.fontSize);
            const spacing = ensure(pr, 'spacing', PPR_ORDER);
            for (const attr of ['beforeLines','afterLines','beforeAutospacing','afterAutospacing']) spacing.removeAttributeNS(W,attr);
            setAttrs(spacing, {before:0,after:0,line:empty?100:image?240:Math.round(points*24),lineRule:image?'auto':'exact'});
            setAttrs(ensure(pr,'keepNext',PPR_ORDER),{val:0});
            setAttrs(ensure(pr,'widowControl',PPR_ORDER),{val:0});
            const mark = ensure(pr,'rPr',PPR_ORDER);
            setAttrs(ensure(mark,'sz',RPR_ORDER),{val:empty?10:points*2});
        }
        const allParagraphs = root.getElementsByTagNameNS(W, 'p');
        for (let index = 0; index < allParagraphs.length; index++) {
            const paragraph = allParagraphs[index];
            const runs = paragraph.getElementsByTagNameNS(W, 'r');
            const fontSettings = { fontSize: Math.min(12, settings.fontSize), fontFamily: settings.fontFamily };
            if (inTable(paragraph)) fontSettings.fontSize = Math.min(10, settings.fontSize);
            for (let position = 0; position < runs.length; position++) {
                if (runs[position].getElementsByTagNameNS(W, 't').length) formatRun(runs[position], fontSettings, false);
            }
        }
        const properties = ensure(titleParagraph, 'pPr', PPR_ORDER);
        setAttrs(ensure(properties, 'jc', PPR_ORDER), { val: 'center' });
        const indent = ensure(properties, 'ind', PPR_ORDER);
        for (const attribute of ['hanging', 'leftChars', 'rightChars', 'firstLineChars', 'hangingChars']) indent.removeAttributeNS(W, attribute);
        setAttrs(indent, { left: 0, right: 0, firstLine: 0 });
        setAttrs(ensure(properties, 'spacing', PPR_ORDER), { before: 0, after: 120, line: Math.round(settings.fontSize * 24), lineRule: 'exact' });
        setAttrs(ensure(properties, 'keepNext', PPR_ORDER), { val: 1 });
        const runs = titleParagraph.getElementsByTagNameNS(W, 'r');
        for (let index = 0; index < runs.length; index++) {
            formatRun(runs[index], settings, true);
            const runProperties = child(runs[index], 'rPr');
            setAttrs(ensure(runProperties, 'b', RPR_ORDER), { val: 1 });
            setAttrs(ensure(runProperties, 'bCs', RPR_ORDER), { val: 1 });
            setAttrs(ensure(runProperties, 'color', RPR_ORDER), { val: '000000' });
            removeAll(runProperties, 'vanish');
            removeAll(runProperties, 'webHidden');
        }
    }

    function insertTitlePage(xmlDoc, s) {
        const data = TITLE_DATA;
        let entry = null;
        for (let index = 0; index < ENTRIES.length; index++) {
            if (ENTRIES[index].id === s.docTypeId) { entry = ENTRIES[index]; break; }
        }
        if (!entry) throw new Error('Выберите тип работы.');
        const pick = pickTemplate(entry, s.language);
        const diploma = s.docTypeId === 'diploma';
        if (!diploma && (!data || !pick || !data.blocks[pick.key])) throw new Error('title template missing');

        const frag = new DOMParser().parseFromString(`<root ${data.ns} xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main">${diploma ? diplomaTitleXml(s) : data.blocks[pick.key]}</root>`, 'application/xml');
        if (frag.getElementsByTagName('parsererror').length) throw new Error('title page xml');
        const root = frag.documentElement;
        if (!diploma) prepareTitle(root, s, entry, pick.lang);
        const wp = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
        let drawingId = 0;
        const drawingProperties = xmlDoc.getElementsByTagNameNS(wp, 'docPr');
        for (let index = 0; index < drawingProperties.length; index++) drawingId = Math.max(drawingId, Number(drawingProperties[index].getAttribute('id')) || 0);
        for (const e of Array.from(root.getElementsByTagNameNS(wp, 'docPr'))) e.setAttribute('id', String(++drawingId));

        // последний элемент шаблона несёт разрыв секции (поля — как в оригинальном бланке)
        const sect = new DOMParser().parseFromString(`<w:sectPr xmlns:w="${W}">${data.sect}</w:sectPr>`, 'application/xml').documentElement;
        setAttrs(ensure(sect, 'pgMar', SECT_ORDER), {
            top: Math.round(s.top * MM), bottom: Math.round(s.bottom * MM),
            left: Math.round(s.left * MM), right: Math.round(s.right * MM), header: 709, footer: 709, gutter: 0
        });
        let last = root.lastElementChild;
        if (!last || last.localName !== 'p') {
            last = frag.createElementNS(W, 'w:p');
            const pPr0 = frag.createElementNS(W, 'w:pPr');
            const sp0 = frag.createElementNS(W, 'w:spacing');
            setAttrs(sp0, { before: 0, after: 0, line: 20, lineRule: 'exact' });
            pPr0.appendChild(sp0);
            last.appendChild(pPr0);
            root.appendChild(last);
        }
        let lpPr = child(last, 'pPr');
        if (!lpPr) { lpPr = frag.createElementNS(W, 'w:pPr'); last.insertBefore(lpPr, last.firstChild); }
        const old = child(lpPr, 'sectPr');
        if (old) lpPr.removeChild(old);
        const slot = ensure(lpPr, 'sectPr', PPR_ORDER);
        for (const c of Array.from(sect.children)) slot.appendChild(frag.importNode(c, true));

        let bookmarkId = 0;
        let bookmarkName = '_norm_title_end';
        const bookmarks = xmlDoc.getElementsByTagNameNS(W, 'bookmarkStart');
        for (let index = 0; index < bookmarks.length; index++) {
            bookmarkId = Math.max(bookmarkId, Number(bookmarks[index].getAttributeNS(W, 'id')) || 0);
            if (bookmarks[index].getAttributeNS(W, 'name') === bookmarkName) bookmarkName += '_';
        }
        const bookmarkStart = frag.createElementNS(W, 'w:bookmarkStart');
        setAttrs(bookmarkStart, { id: bookmarkId + 1, name: bookmarkName });
        const bookmarkEnd = frag.createElementNS(W, 'w:bookmarkEnd');
        setAttrs(bookmarkEnd, { id: bookmarkId + 1 });
        last.appendChild(bookmarkStart);
        last.appendChild(bookmarkEnd);
        s.previewBookmark = bookmarkName;

        const body = xmlDoc.getElementsByTagNameNS(W, 'body')[0];
        const wrapper = xmlDoc.createElementNS(W, 'w:sdt');
        const props = xmlDoc.createElementNS(W, 'w:sdtPr');
        const tag = xmlDoc.createElementNS(W, 'w:tag');
        setAttrs(tag, { val: 'norm-title-v1' });
        props.appendChild(tag);
        wrapper.appendChild(props);
        const content = xmlDoc.createElementNS(W, 'w:sdtContent');
        wrapper.appendChild(content);
        for (const el of Array.from(root.children)) content.appendChild(xmlDoc.importNode(el, true));
        body.insertBefore(wrapper, body.firstChild);

        // какие картинки использует шаблон
        const used = [];
        for (const match of (diploma ? '' : data.blocks[pick.key]).matchAll(/r:embed="(rIdTpl\d+)"/g)) {
            if (used.indexOf(match[1]) < 0) used.push(match[1]);
        }
        return used;
    }

    function footerXml(s) {
        const sz = Math.round(s.fontSize * 2);
        const rpr = `<w:rPr><w:rFonts w:ascii="${esc(s.fontFamily || FONT)}" w:hAnsi="${esc(s.fontFamily || FONT)}" w:cs="${esc(s.fontFamily || FONT)}" w:eastAsia="${esc(s.fontFamily || FONT)}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr>`;
        return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="${W}" xmlns:r="${R}"><w:p><w:pPr><w:jc w:val="center"/></w:pPr>` +
            `<w:fldSimple w:instr=" PAGE "><w:r>${rpr}<w:t>1</w:t></w:r></w:fldSimple></w:p></w:ftr>`;
    }

    async function buildDocx(file, settings, openedDocument) {
        let source = openedDocument;
        if (!source || source.file !== file) source = await openDocx(file);
        if (source.analysis.state === 'uncertain') {
            const error = new Error('Укажите конец титула.');
            error.code = 'TITLE_BOUNDARY';
            throw error;
        }
        const zip = source.zip.clone();
        const xmlDoc = source.xmlDoc.cloneNode(true);
        const s = {};
        for (const key in settings) s[key] = settings[key];
        s.language = currentLang;
        const parser = new DOMParser();
        const pkg = await preparePackage(zip);
        s.footerId = pkg.footerId;

        const stFile0 = zip.file('word/styles.xml');
        const stDoc0 = stFile0 ? parser.parseFromString(await stFile0.async('string'), 'application/xml') : null;
        const titleRemoved = source.analysis.state === 'existing';
        if (titleRemoved) removeTitlePrefix(xmlDoc, source.analysis.boundary);
        const serialize = node => new XMLSerializer().serializeToString(node);
        const beforeFormatting = formattingSnapshot(xmlDoc, serialize);
        normalizeFigureParagraphs(xmlDoc);
        formatBody(xmlDoc, s, headingStyleIds(stDoc0));
        const captions = formatFigureCaptions(xmlDoc, s.fontSize);
        const report = { ...formattingChanges(beforeFormatting, xmlDoc, serialize), captions, replacedTitle: titleRemoved, settings: s };
        const usedMedia = insertTitlePage(xmlDoc, s);
        fitWidths(xmlDoc, 11906 - Math.round((s.left + s.right) * MM), s);

        // шрифт и размер по умолчанию в styles.xml
        const stFile = zip.file('word/styles.xml');
        if (stFile) {
            const st = parser.parseFromString(await stFile.async('string'), 'application/xml');
            const rd = st.getElementsByTagNameNS(W, 'rPrDefault')[0];
            const rPr = rd && child(rd, 'rPr');
            if (rPr) {
                formatRPr(rPr, s, false);
                zip.file('word/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + new XMLSerializer().serializeToString(st.documentElement));
            }
        }

        // Связи шаблона получают отдельные идентификаторы.
        let usesFooter = false;
        const footerReferences = xmlDoc.getElementsByTagNameNS(W, 'footerReference');
        for (let index = 0; index < footerReferences.length; index++) {
            if (footerReferences[index].getAttributeNS(R, 'id') === pkg.footerId) usesFooter = true;
        }
        if (usesFooter) zip.file('word/' + pkg.footerName, footerXml(s));
        else {
            const relationships = pkg.relDoc.documentElement.children;
            for (let index = relationships.length - 1; index >= 0; index--) {
                if (relationships[index].getAttribute('Id') === pkg.footerId) relationships[index].remove();
            }
            const types = pkg.ctDoc.documentElement.children;
            for (let index = types.length - 1; index >= 0; index--) {
                if (types[index].getAttribute('PartName') === '/word/' + pkg.footerName) types[index].remove();
            }
        }
        const title = xmlDoc.getElementsByTagNameNS(W, 'body')[0].firstElementChild;
        for (const id of usedMedia) {
            const m = TITLE_DATA.media[id];
            if (!m) throw new Error('Отсутствует изображение титула: ' + id);
            let name = 'media/norm_' + m.name;
            const existing = zip.file('word/' + name);
            if (existing && await existing.async('base64') !== m.b64) name = pkg.uniquePart(name);
            if (!zip.file('word/' + name)) zip.file('word/' + name, m.b64, { base64: true });
            const newId = pkg.addRel(R + '/image', name);
            for (const e of Array.from(title.getElementsByTagName('*'))) {
                if (e.getAttributeNS(R, 'embed') === id) e.setAttributeNS(R, 'r:embed', newId);
            }
            pkg.contentType('Override', '/word/' + name, m.type);
        }
        zip.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + new XMLSerializer().serializeToString(xmlDoc.documentElement));
        zip.file('word/_rels/document.xml.rels', new XMLSerializer().serializeToString(pkg.relDoc));
        zip.file('[Content_Types].xml', new XMLSerializer().serializeToString(pkg.ctDoc));

        const result = await zip.generateAsync({
            type: 'blob',
            mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            compression: 'DEFLATE'
        });
        result.formattingReport = report;
        result.previewBookmark = s.previewBookmark;
        result.titleWarning = '';
        if (titleRemoved) result.titleWarning = uiText("Существующий титул приведён к выбранному шаблону.", "Бар титул таңдалған үлгіге келтірілді.", "The existing title page was replaced with the selected template.");
        return result;
    }

    function compactTitle(xml, step) {
        const title = xml.getElementsByTagNameNS(W, 'body')[0]?.firstElementChild;
        if (!title || !isGeneratedTitle(title)) return false;
        for (const p of Array.from(title.getElementsByTagNameNS(W, 'p'))) {
            const image = p.getElementsByTagNameNS(W, 'drawing').length;
            const empty = !paragraphText(p) && !image;
            if (!empty && !step) continue;
            const pr = ensure(p, 'pPr', PPR_ORDER);
            const spacing = ensure(pr, 'spacing', PPR_ORDER);
            setAttrs(spacing, { before: 0, after: 0 });
            if (empty) {
                setAttrs(spacing, { line: 20, lineRule: 'exact' });
                setAttrs(ensure(ensure(pr, 'rPr', PPR_ORDER), 'sz', RPR_ORDER), { val: 2 });
            } else if (!image) {
                const points = inTable(p) ? 9 : step === 1 ? 11 : 10;
                setAttrs(spacing, { line: Math.round(points * 24), lineRule: 'exact' });
                for (const run of Array.from(p.getElementsByTagNameNS(W, 'r'))) {
                    const rp = ensure(run, 'rPr', RPR_ORDER);
                    const size = ensure(rp, 'sz', RPR_ORDER);
                    const value = Math.min(Number(size.getAttributeNS(W, 'val')) || points * 2, points * 2);
                    setAttrs(size, { val: value }); setAttrs(ensure(rp, 'szCs', RPR_ORDER), { val: value });
                }
            }
        }
        return true;
    }

    function titleOverflows(box) {
        const page = box.querySelector('section.control-docx');
        const article = page?.querySelector('article');
        if (!page || !article) return false;
        const style = getComputedStyle(page);
        const height = parseFloat(style.minHeight) || 1123;
        const available = height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
        return article.scrollHeight > available - 12;
    }

    async function processDocument(showSummary = true) {
        if (!selectedFile || isReading) return;
        if (sourceDoc && sourceDoc.file === selectedFile && (sourceDoc.analysis.state === 'uncertain' || sourceDoc.analysis.awaitingChoice)) {
            showTitleBoundary();
            return;
        }
        clearTimeout(editTimer);
        const token = ++jobId;
        const file = selectedFile;
        invalidateResult();
        const box = getElement('docx-preview-box');
        const btn = getElement('process-btn');
        const readingPosition = getPreviewPosition(true);
        showError('');
        btn.disabled = true;
        btn.innerText = TEXTS[currentLang].processing;
        try {
            const settings = readSettings();
            let blob = await buildDocx(file, settings, sourceDoc);
            const titleWarning = blob.titleWarning;
            const formattingReport = blob.formattingReport;
            if (token !== jobId) return;
            if (typeof docx === 'undefined') throw new Error('Не загрузилась библиотека предпросмотра. Проверьте подключение к сети.');
            const zip = await JSZip.loadAsync(await blob.arrayBuffer());
            const xml = new DOMParser().parseFromString(await zip.file('word/document.xml').async('string'), 'application/xml');
            let titleCompacted = false;
            for (let attempt = 0; attempt < 4; attempt++) {
                const staging = document.createElement('div');
                await docx.renderAsync(await markBuffer(await blob.arrayBuffer()), staging, null, { className: 'control-docx', inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: true });
                tagParagraphs(staging);
                if (token !== jobId) return;
                box.replaceChildren(...staging.childNodes);
                box.classList.remove('docx-preview-empty');
                await document.fonts.ready;
                if (!titleOverflows(box)) break;
                if (attempt === 3 || !compactTitle(xml, attempt)) throw new Error(uiText('Титульник не помещается на один лист. Сократите тему или список авторов.', 'Титул бір бетке сыймайды. Тақырыпты немесе авторлар тізімін қысқартыңыз.', 'The title page is too long. Shorten the topic or author list.'));
                titleCompacted = true;
                zip.file('word/document.xml', new XMLSerializer().serializeToString(xml));
                blob = await zip.generateAsync({type:'blob',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',compression:'DEFLATE'});
            }
            // Original page-break-only paragraphs must not produce empty output pages.
            box.querySelectorAll('section.control-docx').forEach(page => {
                const article = page.querySelector('article');
                if (article && !article.textContent.trim() && !article.querySelector('img,svg,math,table')) page.remove();
            });
            pairPreviewFigures(box);
            paginatePages(box, 'section.control-docx');
            box.querySelectorAll('section.control-docx').forEach(page => {
                const article=page.querySelector('article');
                if(article&&!article.textContent.trim()&&!article.querySelector('img,svg,math,table'))page.remove();
            });
            // The renderer omits simple PAGE fields; show the same numbers as Word.
            box.querySelectorAll('section.control-docx').forEach((page, index) => {
                const footer = page.querySelector('footer p');
                if (footer && !footer.textContent.trim()) {
                    footer.textContent = String(index + 1);
                    footer.style.fontFamily = settings.fontFamily;
                    footer.style.fontSize = settings.fontSize + 'pt';
                }
            });
            alignDocxPages(xml, box, 'section.control-docx');
            zip.file('word/document.xml', stripMarkers(new XMLSerializer().serializeToString(xml)));
            blob = await zip.generateAsync({type:'blob',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',compression:'DEFLATE'});
            if (token !== jobId) return;
            resultBlob = blob;
            resultName = file.name.replace(/\.docx$/i, '') + '_formatted.docx';
            fitPreview();
            if (readingPosition) scrollPreview(readingPosition);
            getElement('document-status').textContent = titleWarning;
            getElement('download-word-btn').disabled = false;
            getElement('download-pdf-btn').disabled = false;
            lastReport = { ...formattingReport, titleCompacted, pages: box.querySelectorAll('section.control-docx').length };
            if (showSummary) showReport();
        } catch (e) {
            console.error(e);
            if (token === jobId) {
                invalidateResult();
                box.replaceChildren();
                box.classList.add('docx-preview-empty');
                showError(e.message || TEXTS[currentLang].error_docx);
            }
        } finally {
            if (token === jobId) {
                btn.disabled = !selectedFile;
                btn.innerText = TEXTS[currentLang].process_button;
            }
        }
    }

    function fitPreview() {
        const box = getElement('docx-preview-box');
        const wrap = box.querySelector('.control-docx-wrapper');
        if (!wrap || box.clientWidth < 100) return;
        const pages = box.querySelectorAll('section.control-docx');
        let pageWidth = 794;
        for (let index = 0; index < pages.length; index++) pageWidth = Math.max(pageWidth, pages[index].offsetWidth);
        const scale = Math.max(0.1, Math.min(1, (box.clientWidth - 32) / (pageWidth + 32)));
        wrap.style.setProperty('zoom', String(scale), 'important');
        updatePageCount();
    }

    function getPreviewPosition(onlyVisible) {
        const box = getElement('docx-preview-box');
        const pages = box.querySelectorAll('section.control-docx');
        if (!pages.length) return null;
        const viewTop = preview.getBoundingClientRect().top + 12;
        const bounds = box.getBoundingClientRect();
        if (onlyVisible && (bounds.bottom < viewTop || bounds.top > preview.getBoundingClientRect().bottom)) return null;
        let page = 0;
        for (let index = 1; index < pages.length; index++) {
            if (pages[index].getBoundingClientRect().top <= viewTop + 30) page = index;
        }
        const boundsPage = pages[page].getBoundingClientRect();
        const offset = Math.max(0, Math.min(0.98, (viewTop - boundsPage.top) / Math.max(1, boundsPage.height)));
        return { page: page, offset: offset };
    }

    function scrollPreview(position) {
        const pages = root.querySelectorAll('#docx-preview-box section.control-docx');
        if (!pages.length) return;
        const index = Math.max(0, Math.min(pages.length - 1, position.page));
        const page = pages[index].getBoundingClientRect();
        const view = preview.getBoundingClientRect();
        const top = preview.scrollTop + page.top - view.top + page.height * position.offset - 12;
        preview.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
        updatePageCount();
    }

    function updatePageCount() {
        const pages = root.querySelectorAll('#docx-preview-box section.control-docx');
        const position = getPreviewPosition(true);
        const current = position ? position.page + 1 : pages.length ? 1 : 0;
        getElement('page-count').textContent = current + ' / ' + pages.length;
    }

    listen(window, 'resize', fitPreview);
    listen(preview, 'scroll', updatePageCount, { passive: true });

    function downloadWord() {
        if (!resultBlob) return;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(resultBlob);
        a.download = resultName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    }

    function printPDF() {
        if (!resultBlob) return;
        window.print();
    }

    function clearAll() {
        jobId++;
        clearTimeout(editTimer);
        isReading = false;
        sourceDoc = null;
        changedFields = {};
        hideTitleBoundary();
        sourceLang = null;
        importSummary = '';
        getElement('document-status').textContent = '';
        invalidateResult();
        selectedFile = null;
        resultBlob = null;
        getElement('file-input').value = "";
        for (let index = 0; index < FIELD_IDS.length; index++) {
            getElement(FIELD_IDS[index]).value = '';
            store(FIELD_IDS[index], '');
        }
        setStudents([]);
        getElement('page-count').textContent = '0 / 0';

        getElement('process-btn').disabled = true;
        getElement('download-word-btn').disabled = true;
        getElement('download-pdf-btn').disabled = true;
        showError('');

        const box = getElement('docx-preview-box');
        box.innerHTML = "";
        box.classList.add('docx-preview-empty');
        updateUI();
        updatePageCount();
    }

    (function init() {
        updateUI();
        resizeObserver.observe(getElement('docx-preview-box'));
        updatePageCount();

        // Реквизиты относятся только к текущему документу.
        listen(getElement('file-input'), 'click', function () { this.value = ''; });
        const dropZone = root.querySelector('.left-settings-col');
        listen(dropZone, 'dragover', function (event) { event.preventDefault(); });
        listen(dropZone, 'drop', function (event) {
            event.preventDefault();
            handleFile({ files: event.dataTransfer.files });
        });
        listen(preview, 'pointerdown', event => {
            if (!boundaryLine || !boundaryLine.contains(event.target)) return;
            draggingBoundary = true;
            preview.setPointerCapture(event.pointerId);
            boundaryLine.classList.add('is-dragging');
            event.preventDefault();
        });
        listen(preview, 'pointermove', event => {
            if (!draggingBoundary || !boundaryLine) return;
            const rect = preview.getBoundingClientRect();
            if (event.clientY < rect.top + 45) preview.scrollTop -= 18;
            if (event.clientY > rect.bottom - 45) preview.scrollTop += 18;
            let nearest = -1;
            let distance = Infinity;
            for (let index = 0; index < boundaryTargets.length; index++) {
                const target = boundaryTargets[index];
                if (!target) continue;
                const delta = Math.abs(target.getBoundingClientRect().bottom - event.clientY);
                if (delta < distance) { distance = delta; nearest = index; }
            }
            if (nearest >= 0 && nearest !== boundaryIndex) moveTitleBoundary(nearest);
        });
        listen(preview, 'pointerup', event => {
            if (!draggingBoundary) return;
            draggingBoundary = false;
            boundaryLine?.classList.remove('is-dragging');
            if (preview.hasPointerCapture(event.pointerId)) preview.releasePointerCapture(event.pointerId);
        });
        listen(preview, 'pointercancel', () => {
            draggingBoundary = false;
            boundaryLine?.classList.remove('is-dragging');
        });
        for (let index = 0; index < FIELD_IDS.length; index++) {
            listen(getElement(FIELD_IDS[index]), 'input', function (event) {
                changedFields[event.target.id] = true;
                scheduleProcess();
            });
        }
        listen(getElement('document_type'), 'change', function () {
            changedFields.document_type = true;
            updateWorkNumberField();
            scheduleProcess();
        });
        listen(getElement('title_institute'), 'change', function () {
            refreshUniversityFields(this.value, '');
            changedFields.title_institute = true;
            changedFields.title_department = true;
            scheduleProcess();
        });
    })();

    return {
        handleFile, clearAll, addStudent,
        processDocument, confirmNoTitle, confirmTitleBoundary, printPDF, downloadWord, showReport, closeReport,
        activate(lang) {
            if (currentLang !== lang) switchLanguage(lang);
            requestAnimationFrame(fitPreview);
        },
        destroy() {
            listeners.abort();
            jobId++;
            clearTimeout(editTimer);
            resizeObserver.disconnect();
            window.removeEventListener('resize', fitPreview);
            preview.removeEventListener('scroll', updatePageCount);
        }
    };
}
