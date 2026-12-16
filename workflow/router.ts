// Адреса вкладки «Силлабус» в режиме с сервером: #syllabus — список, #syllabus/<id> — документ.
import { useEffect, useState } from 'react';

export type Route = { view: 'list' } | { view: 'document'; id: string };

const DOCUMENT = /^#syllabus\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export function parseRoute(hash: string): Route {
  const match = DOCUMENT.exec(hash);
  return match ? { view: 'document', id: match[1].toLowerCase() } : { view: 'list' };
}

const isSyllabusHash = (hash: string) => hash === '' || hash === '#' || hash.startsWith('#syllabus');

// Последний адрес вкладки: при возврате с «Нормоконтроля» открывается тот же документ.
let last = isSyllabusHash(location.hash) && location.hash.length > 1 ? location.hash : '#syllabus';
export const syllabusHash = () => last;

export function navigate(hash: string) {
  last = hash;
  if (location.hash !== hash) location.hash = hash;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(isSyllabusHash(location.hash) ? location.hash : last));
  useEffect(() => {
    function update() {
      // Адреса других вкладок (#control) не меняют то, что открыто во вкладке «Силлабус».
      if (!isSyllabusHash(location.hash)) return;
      last = location.hash.length > 1 ? location.hash : '#syllabus';
      setRoute(parseRoute(location.hash));
    }
    window.addEventListener('hashchange', update);
    window.addEventListener('popstate', update);
    return () => {
      window.removeEventListener('hashchange', update);
      window.removeEventListener('popstate', update);
    };
  }, []);
  return route;
}
