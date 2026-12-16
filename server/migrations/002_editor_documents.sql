-- Силлабусы, которые составляются в редакторе документа (вкладка «Силлабус»).
-- form   — содержимое хранится полями (content), Word собирает сервер;
-- editor — источник сам документ: правки редактора и Word, который он выгружает. В content — только реквизиты.
ALTER TABLE syllabi ADD COLUMN format text NOT NULL DEFAULT 'form' CHECK (format IN ('form', 'editor'));

-- Состояние редактора: страницы документа с правками и подпись шаблона (как черновик в браузере).
ALTER TABLE syllabi ADD COLUMN editor_state jsonb;

-- Файлы редактора:
--   base   — основа документа: шаблон с заполненным титульным листом или результат ИИ-помощника;
--   review — Word, отправленный на согласование; согласующие ставят в нём подписи по мере согласования.
CREATE TABLE syllabus_files (
  syllabus_id  uuid NOT NULL REFERENCES syllabi(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('base', 'review')),
  docx         bytea NOT NULL,
  sha256       text NOT NULL,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (syllabus_id, kind)
);

-- Снимок редакторского силлабуса — это сам отправленный или утверждённый Word.
ALTER TABLE syllabus_versions ADD COLUMN docx bytea;

-- Запись в истории «подпись не поставлена в Word»: бланк изменили так, что строку подписи не найти.
ALTER TABLE syllabus_events DROP CONSTRAINT syllabus_events_action_check;
ALTER TABLE syllabus_events ADD CONSTRAINT syllabus_events_action_check
  CHECK (action IN ('create', 'copy', 'submit', 'approve', 'return', 'withdraw', 'comment', 'stamp_missing'));
