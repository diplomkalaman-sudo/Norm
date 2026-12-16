import { useEffect, useRef, useState } from 'react';
import type { Language } from '../syllabus/config';
import instructionPdf from './instructions/instruction.pdf?url';
import { Modal } from './ui';
import './instruction-dialog.css';

const pages = Object.entries(import.meta.glob<string>('./instructions/page-*.webp', {
  eager: true, query: '?url', import: 'default',
})).sort(([a], [b]) => a.localeCompare(b)).map(([, url]) => url);

export const instructionLabels = {
  ru: { title: 'Инструкция', download: 'Скачать PDF', close: 'Закрыть', page: 'Страница', error: 'Не удалось загрузить страницу. Скачайте PDF для просмотра.' },
  kk: { title: 'Нұсқаулық', download: 'PDF жүктеу', close: 'Жабу', page: 'Бет', error: 'Бет жүктелмеді. Көру үшін PDF файлын жүктеңіз.' },
  en: { title: 'Instructions', download: 'Download PDF', close: 'Close', page: 'Page', error: 'The page could not be loaded. Download the PDF to read it.' },
};

type Position = { page: number; fraction: number };
const positions = new Map<string, Position>();

function readPosition(key: string): Position {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    if (Number.isInteger(saved?.page) && saved.page >= 0 && saved.page < pages.length &&
      Number.isFinite(saved.fraction) && saved.fraction >= 0 && saved.fraction <= 1) return saved;
  } catch { /* Reading remains available when storage is disabled. */ }
  return positions.get(key) ?? { page: 0, fraction: 0 };
}

export default function InstructionDialog({ userId, language, onClose }: {
  userId: string; language: Language; onClose(): void;
}) {
  const t = instructionLabels[language];
  const key = `syllabus-instruction:2026-12-03:${userId}`;
  const viewport = useRef<HTMLDivElement>(null);
  const pageElements = useRef<(HTMLElement | null)[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const restored = useRef(false);
  const [failed, setFailed] = useState<number[]>([]);

  function remember() {
    if (!restored.current || !viewport.current) return;
    const container = viewport.current;
    const visibleTop = container.getBoundingClientRect().top;
    const index = pageElements.current.findIndex(element => element && element.getBoundingClientRect().bottom > visibleTop + 1);
    const element = pageElements.current[index];
    if (!element) return;
    const bounds = element.getBoundingClientRect();
    const position = { page: index, fraction: Math.max(0, Math.min(1, (visibleTop - bounds.top) / bounds.height)) };
    positions.set(key, position);
    try { localStorage.setItem(key, JSON.stringify(position)); } catch { /* Keep the session position in memory. */ }
  }

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const container = viewport.current;
      const saved = readPosition(key);
      const element = pageElements.current[saved.page];
      if (container && element) {
        const bounds = element.getBoundingClientRect();
        container.scrollTop = saved.page === 0 && saved.fraction === 0 ? 0
          : container.scrollTop + bounds.top - container.getBoundingClientRect().top + bounds.height * saved.fraction;
      }
      restored.current = true;
    });
    window.addEventListener('pagehide', remember);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer.current);
      remember();
      window.removeEventListener('pagehide', remember);
    };
  }, [key]);

  function close() {
    remember();
    onClose();
  }

  return <div className="instruction-overlay">
    <Modal title={t.title} onClose={close} wide>
      <div className="instruction-actions">
        <a className="button primary" href={instructionPdf} download="Инструкция Syllabus.pdf">{t.download}</a>
        <button type="button" className="button" onClick={close}>{t.close}</button>
      </div>
      <div ref={viewport} className="instruction-pages" role="region" aria-label={t.title} tabIndex={0}
        onScroll={() => { clearTimeout(timer.current); timer.current = setTimeout(remember, 150); }}>
        {pages.map((url, index) => <figure key={url} ref={element => { pageElements.current[index] = element; }}>
          <img src={url} alt={`${t.page} ${index + 1}`} width={1273} height={1800} loading="lazy"
            onError={() => setFailed(previous => previous.includes(index) ? previous : [...previous, index])} />
          {failed.includes(index) && <p role="alert">{t.error}</p>}
          <figcaption>{t.page} {index + 1} / {pages.length}</figcaption>
        </figure>)}
      </div>
    </Modal>
  </div>;
}
