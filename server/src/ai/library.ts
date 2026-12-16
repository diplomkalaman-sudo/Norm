import * as cheerio from 'cheerio';
import { catalogRecordLink, libraryRecordUrl } from '../../../shared/library-links';

// Электронный каталог научной библиотеки Satbayev University (система «МегаПро»).
const BASE = 'https://e-lib.satbayev.university/MegaPro/Web';
const TIMEOUT = 20_000;
const TTL = 60 * 60 * 1000;
const PAGES = 2;

export interface BookLocation {
  topics: readonly string[];
  pages: string;
  pdfPage: number;
  section?: string;
}

export interface Book {
  id: string;
  kind: string;
  /** Библиографическое описание из каталога (без цены и пометки «[Текст]»). */
  description: string;
  year: number;
  copies: number;
  electronic: boolean;
  discipline: string;
  url: string;
  topics?: readonly string[];
  locations?: readonly BookLocation[];
}

const cache = new Map<string, { time: number; books: Book[] }>();
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const clean = (value: string) => value.replace(/\s+/g, ' ').trim();

async function request(url: string, cookie: string, budget: AbortSignal, init?: RequestInit) {
  const response = await fetch(url, { ...init, headers: { ...init?.headers, Cookie: cookie }, signal: AbortSignal.any([budget, AbortSignal.timeout(TIMEOUT)]) });
  if (!response.ok) throw new Error(`Каталог библиотеки ответил ${response.status}`);
  return response;
}

async function openSession(budget: AbortSignal) {
  const response = await request(`${BASE}/Search/Simple`, '', budget);
  return response.headers.getSetCookie().map(cookie => cookie.split(';')[0]).join('; ');
}

function yearOf(description: string) {
  const editions = [...description.matchAll(/,\s*((?:19|20)\d{2})(?=\.\s*(?:[-–—]|$)|\s*$)/g)];
  return Number(editions.at(-1)?.[1] || 0);
}

export function parse(html: string): Book[] {
  const $ = cheerio.load(html);
  const books: Book[] = [];
  $('div.rs-doc').each((_, element) => {
    const doc = $(element);
    const value = (title: string) => doc.find('table.rs-data tr').filter((_, row) => $(row).find('td.rsd-title').text().trim().startsWith(title)).find('td.rsd-value').first();
    const biblio = doc.find('td.rsd-biblio').first().clone();
    biblio.find('br').replaceWith('\n');
    const lines = biblio.text().split('\n').map(clean).filter(Boolean);
    let description = clean(lines.join(' '))
      .replace(/\s*\[Текст\]/g, '')
      .replace(/\s*:\s*\d[\d\s]*тг\.?\s*(?:\d+\s*(?:тиын|тн?|коп)\.?)?\s*$/iu, '.')
      .replace(/\.\.$/, '.');
    if (!description) return;
    const kind = clean(doc.find('.ndoc').text()).replace(/^\d+\.\s*/, '');
    const copies = Number(value('Экземпляры').text().match(/Всего:\s*(\d+)/)?.[1] ?? 0);
    const electronic = /электрон/i.test(kind) || doc.find('td.rsd-title').text().includes('Электронный документ');
    books.push({
      id: doc.attr('id') ?? '',
      kind,
      description,
      year: yearOf(description),
      copies,
      electronic,
      discipline: clean(value('Дисциплина').text()),
      url: catalogRecordLink(value('Прямая ссылка').find('input').attr('value') ||
        value('Прямая ссылка').find('a[href]').attr('href') || ''),
    });
  });
  return books;
}

/** Старые карточки не показывают ссылку в выдаче. Принимаем только URL, который открыл именно эту запись. */
export async function verifyRecordLinks(books: Book[]) {
  const budget = AbortSignal.timeout(8000);
  const results: Book[]=[];
  for(let offset=0; offset<books.length&&!budget.aborted&&results.length<12; offset+=5){
    const verified=await Promise.all(books.slice(offset,offset+5).map(async book=>{
      // A link supplied by the catalog record is already associated with this entry.
      if(book.url)return book;
      const url=libraryRecordUrl(book.id);
      if(!url)return null;
      try{
        const response=await request(url,'',budget);
        if(new URL(response.url).hostname!=='e-lib.satbayev.university')return null;
        const records=parse(await response.text());
        if(records.some(record=>record.id===book.id&&record.description===book.description))return {...book,url};
      }catch{/* Кандидат без подтверждаемой ссылки не попадает в силлабус. */}
      return null;
    }));
    results.push(...verified.filter((book):book is Book=>!!book));
  }
  return results;
}

async function search(query: string, budget: AbortSignal): Promise<Book[]> {
  const key = query.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.time < TTL) return hit.books;
  const cookie = await openSession(budget);
  const body = new URLSearchParams({ simpleCond: query, cond_words: '1', cond_match: '1' });
  const first = await request(`${BASE}/SearchResult/Simple`, cookie, budget, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' }, body });
  const html = await first.text();
  const books = parse(html);
  const last = Number(html.match(/<a href="(\d+)" title="Последняя страница"/)?.[1] ?? 1);
  for (let page = 2; page <= Math.min(PAGES, last); page++) {
    await sleep(300);
    books.push(...parse(await (await request(`${BASE}/SearchResult/ToPage/${page}`, cookie, budget)).text()));
  }
  cache.set(key, { time: Date.now(), books });
  return books;
}

/** Ищет книги по нескольким фразам и оставляет те, что есть в библиотеке (экземпляры или электронная версия). */
export async function findBooks(queries: string[], timeout = TIMEOUT): Promise<Book[]> {
  const found = new Map<string, Book>();
  const budget = AbortSignal.timeout(timeout);
  let success=false, failure:unknown;
  for (const query of queries) {
    try {
      for (const book of await search(query, budget)) if (book.id && !found.has(book.id)) found.set(book.id, book);
      success=true;
    } catch (error) {
      failure=error;
      if(budget.aborted)break;
    }
    await sleep(300);
  }
  if(!success&&failure)throw failure;
  return [...found.values()].filter(book => book.copies > 0 || book.electronic);
}
