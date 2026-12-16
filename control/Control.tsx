import { useEffect, useLayoutEffect, useRef } from 'react';
import { type Language } from '../syllabus/config';
import { mountControl, type ControlApi } from './engine';
import './styles.css';
export default function Control({ language, active }: { language: Language; active: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<ControlApi | null>(null);
  useLayoutEffect(() => {
    api.current = mountControl(host.current!, language);
    return () => { api.current?.destroy(); api.current = null; };
  }, []);
  useEffect(() => {
    if (active) api.current?.activate(language);
  }, [language, active]);
  return <div className="control-module" ref={host}>
<main className="block-container">
    <div id="error-message" className="alert-error" role="alert"></div>
    <div className="main-layout">
        <aside className="left-settings-col card">
            <div className="settings-heading">
                <label className="st-btn btn-primary upload-button" htmlFor="file-input">
                    <span id="upload-action">Загрузить</span>
                    <input type="file" id="file-input" accept=".docx" onChange={event => { void api.current?.handleFile(event.currentTarget); }} />
                </label>
                <button type="button" className="st-btn" id="clear-btn" onClick={() => api.current?.clearAll()}>Очистить</button>
            </div>
            <div id="upload-label"></div>
            <div className="settings-body">
            <div className="form-group"><label id="lbl-institute" htmlFor="title_institute">Институт</label><select id="title_institute"></select></div>
            <div className="form-group"><label id="lbl-department" htmlFor="title_department">Кафедра</label><select id="title_department"></select></div>
            <div className="form-group"><label id="lbl-doc-type" htmlFor="document_type">Тип работы</label><select id="document_type"></select></div>
            <div className="form-group"><label id="lbl-number" htmlFor="title_number">Номер</label><input type="text" id="title_number" /></div>
            <div className="form-group"><label id="lbl-topic" htmlFor="title_topic">Тема</label><textarea id="title_topic" rows={2}></textarea></div>
            <div className="form-group">
                <label id="lbl-author" htmlFor="title_author">Студенты</label>
                <div id="students-list"><div className="student-row primary-student"><input type="text" id="title_author" aria-label="Студент 1" placeholder="Фамилия Имя" /><button type="button" className="add-student" id="add-student-btn" onClick={() => api.current?.addStudent()} aria-label="Добавить студента" title="Добавить студента">+</button></div></div>
            </div>
            <div className="form-pair">
                <div className="form-group"><label id="lbl-group" htmlFor="title_group">Группа</label><input type="text" id="title_group" /></div>
                <div className="form-group"><label id="lbl-code" htmlFor="title_code">Специальность</label><input type="text" id="title_code" /></div>
            </div>
            <div className="form-group"><label id="lbl-teacher" htmlFor="title_teacher">Преподаватель</label><input type="text" id="title_teacher" /></div>
            <div className="apply-row">
                <button className="st-btn btn-primary" id="process-btn" onClick={() => api.current?.processDocument()}>Применить оформление</button>
            </div>
            </div>
            <div className="button-row">
                <button className="st-btn btn-primary" id="download-word-btn" onClick={() => api.current?.downloadWord()}>Скачать</button>
                <button className="st-btn" id="download-pdf-btn" onClick={() => api.current?.printPDF()}>Печать</button>
            </div>
        </aside>
        <section className="center-main-col">
            <div className="card">
                <div id="title-boundary-panel" hidden={true}>
                    <div className="boundary-heading"><p id="title-boundary-message"></p><div className="boundary-actions"><button id="no-title-btn" className="st-btn" onClick={() => api.current?.confirmNoTitle()}>Нет титульника — создать автоматически</button><button id="confirm-title-btn" className="st-btn btn-primary" onClick={() => api.current?.confirmTitleBoundary()}>Подтвердить границу</button></div></div>
                </div>
                <div id="docx-preview-box" className="docx-preview docx-preview-empty">DOCX</div>
                <div className="preview-footer"><span id="document-status" role="status" aria-live="polite"></span><span id="page-count">0 / 0</span></div>
            </div>

        </section>
    </div>
</main>
<dialog id="format-report" className="format-report" aria-labelledby="report-title" aria-describedby="report-subtitle" onClick={event => { if(event.target === event.currentTarget) api.current?.closeReport(); }}>
  <button id="report-close" type="button" className="report-close" aria-label="Закрыть" onClick={() => api.current?.closeReport()}>×</button>
  <div className="report-success" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3"><path d="m5 12 4 4L19 6"/></svg></div>
  <h2 id="report-title">Оформление готово</h2><p id="report-subtitle">Документ готов к скачиванию</p>
  <div className="report-document"><strong id="report-file"></strong><div className="report-metrics"><span id="report-pages"></span><span id="report-images"></span></div></div>
  <h3 id="report-heading">Исправлено в документе</h3><ul id="report-changes"></ul>
</dialog>
  </div>;
}
