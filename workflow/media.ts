// Картинки в страницах редактора — это файлы основы документа (word/media/*), вставленные как data: URL.
// На сервер их незачем отправлять при каждом сохранении (логотип — полмегабайта): заменяем ссылкой
// на файл основы и восстанавливаем при открытии. Если картинки в основе нет, она остаётся в странице как есть.
import type { Draft } from '../syllabus/store';

interface ZipEntry { name: string; dir: boolean; async(type: 'base64'): Promise<string> }
interface Zip { file(pattern: RegExp): ZipEntry[] }
// JSZip подключён глобально (control/vendor), его объявление в syllabus/document.ts — только для чтения текста.
const jszip = () => (window as unknown as { JSZip?: { loadAsync(data: ArrayBuffer): Promise<unknown> } }).JSZip;

export interface MediaIndex {
  byData: Map<string, string>;
  byPath: Map<string, string>;
}

const DATA_URL = /data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)/gi;
const TOKEN = /syl-media:([a-z]+\/[a-z0-9.+-]+);(word\/media\/[^"'\s)&<>]+)/gi;

export async function mediaIndex(base: ArrayBuffer | null): Promise<MediaIndex | null> {
  const library = jszip();
  if (!base || !library) return null;
  try {
    const zip = await library.loadAsync(base) as Zip;
    const index: MediaIndex = { byData: new Map(), byPath: new Map() };
    for (const entry of zip.file(/^word\/media\//)) {
      if (entry.dir) continue;
      const data = await entry.async('base64');
      index.byData.set(data, entry.name);
      index.byPath.set(entry.name, data);
    }
    return index;
  } catch {
    return null;
  }
}

export function packDraft(draft: Draft | null, index: MediaIndex | null): Draft | null {
  if (!draft || !index?.byData.size) return draft;
  return {
    signature: draft.signature,
    pages: draft.pages.map(page => page.replace(DATA_URL, (match, mime: string, data: string) => {
      const path = index.byData.get(data);
      return path ? `syl-media:${mime};${path}` : match;
    })),
  };
}

export function unpackDraft(draft: Draft | null, index: MediaIndex | null): Draft | null {
  if (!draft || !index) return draft;
  return {
    signature: draft.signature,
    pages: draft.pages.map(page => page.replace(TOKEN, (match, mime: string, path: string) => {
      const data = index.byPath.get(path);
      return data ? `data:${mime};base64,${data}` : match;
    })),
  };
}
