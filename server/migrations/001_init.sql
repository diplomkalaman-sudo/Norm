-- Начальная схема базы данных силлабусов Satbayev University.

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------------
-- Справочники
-- ---------------------------------------------------------------------------

CREATE TABLE institutes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE,
  name_ru     text NOT NULL,
  name_kk     text NOT NULL DEFAULT '',
  name_en     text NOT NULL DEFAULT '',
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE departments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institute_id  uuid NOT NULL REFERENCES institutes(id) ON DELETE RESTRICT,
  code          text NOT NULL UNIQUE,
  name_ru       text NOT NULL,
  name_kk       text NOT NULL DEFAULT '',
  name_en       text NOT NULL DEFAULT '',
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX departments_institute_idx ON departments (institute_id);

-- Образовательные программы
CREATE TABLE programs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id  uuid REFERENCES departments(id) ON DELETE SET NULL,
  code           text NOT NULL UNIQUE,
  name_ru        text NOT NULL,
  name_kk        text NOT NULL DEFAULT '',
  name_en        text NOT NULL DEFAULT '',
  -- бакалавриат / магистратура / докторантура — свободная строка из платформы
  level          text,
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX programs_department_idx ON programs (department_id);

CREATE TABLE disciplines (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id  uuid REFERENCES departments(id) ON DELETE SET NULL,
  code           text NOT NULL UNIQUE,
  name_ru        text NOT NULL,
  name_kk        text NOT NULL DEFAULT '',
  name_en        text NOT NULL DEFAULT '',
  credits        numeric(4, 1),
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX disciplines_department_idx ON disciplines (department_id);

-- ---------------------------------------------------------------------------
-- Пользователи и сессии
-- ---------------------------------------------------------------------------

CREATE TABLE users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Идентификатор пользователя в университетском SSO (claim sub). NULL — локальный dev-пользователь.
  sso_subject    text UNIQUE,
  -- ИИН. Хранится для сопоставления с платформой, наружу отдаётся только замаскированным.
  iin            text UNIQUE CHECK (iin ~ '^[0-9]{12}$'),
  full_name      text NOT NULL,
  email          text,
  position       text,
  roles          text[] NOT NULL DEFAULT ARRAY['teacher']::text[]
                 CHECK (cardinality(roles) > 0
                        AND roles <@ ARRAY['teacher', 'head', 'coordinator', 'umr', 'director', 'admin']::text[]),
  department_id  uuid REFERENCES departments(id) ON DELETE SET NULL,
  -- Институт задаётся явно для директоров без кафедры; для остальных берётся из кафедры.
  institute_id   uuid REFERENCES institutes(id) ON DELETE SET NULL,
  is_active      boolean NOT NULL DEFAULT true,
  last_login_at  timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX users_department_idx ON users (department_id);
CREATE INDEX users_roles_idx ON users USING gin (roles);

CREATE TABLE sessions (
  -- SHA-256 от токена из cookie; сам токен в базе не хранится.
  id            text PRIMARY KEY,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  ip            text,
  user_agent    text
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

-- Незавершённые входы через SSO (state, nonce, PKCE). Живут 10 минут.
CREATE TABLE auth_transactions (
  id             text PRIMARY KEY,
  state          text NOT NULL,
  nonce          text NOT NULL,
  code_verifier  text NOT NULL,
  return_to      text NOT NULL DEFAULT '/',
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Силлабусы
-- ---------------------------------------------------------------------------

CREATE TABLE syllabi (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id            uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  department_id       uuid NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  language            text NOT NULL CHECK (language IN ('ru', 'kk', 'en')),
  status              text NOT NULL DEFAULT 'draft'
                      CHECK (status IN ('draft', 'in_review', 'returned', 'approved')),
  -- Текущий этап согласования; заполнен только в статусе in_review.
  stage               text CHECK (stage IN ('department', 'coordinator', 'umr', 'director')),
  content             jsonb NOT NULL,
  -- Копии полей из content для поиска и сортировки.
  discipline_code     text NOT NULL DEFAULT '',
  discipline_name     text NOT NULL DEFAULT '',
  academic_year_start integer,
  -- Счётчик изменений для защиты от одновременной правки.
  version             integer NOT NULL DEFAULT 1,
  -- Из какого силлабуса скопирован (новая редакция, другой год или язык).
  parent_id           uuid REFERENCES syllabi(id) ON DELETE SET NULL,
  discipline_id       uuid REFERENCES disciplines(id) ON DELETE SET NULL,
  program_id          uuid REFERENCES programs(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  submitted_at        timestamptz,
  approved_at         timestamptz,
  CONSTRAINT syllabi_stage_matches_status CHECK ((status = 'in_review') = (stage IS NOT NULL))
);
CREATE INDEX syllabi_owner_idx ON syllabi (owner_id, updated_at DESC);
CREATE INDEX syllabi_department_status_idx ON syllabi (department_id, status);
CREATE INDEX syllabi_status_stage_idx ON syllabi (status, stage);
CREATE INDEX syllabi_updated_idx ON syllabi (updated_at DESC);

-- История: создание, отправка, решения согласующих, комментарии.
CREATE TABLE syllabus_events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  syllabus_id  uuid NOT NULL REFERENCES syllabi(id) ON DELETE CASCADE,
  actor_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  action       text NOT NULL CHECK (action IN ('create', 'copy', 'submit', 'approve', 'return', 'withdraw', 'comment')),
  stage        text,
  from_status  text,
  to_status    text,
  comment      text,
  created_at   timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX syllabus_events_syllabus_idx ON syllabus_events (syllabus_id, created_at);

-- Снимки содержимого в ключевые моменты: каждая отправка и утверждение.
CREATE TABLE syllabus_versions (
  syllabus_id  uuid NOT NULL REFERENCES syllabi(id) ON DELETE CASCADE,
  revision     integer NOT NULL,
  reason       text NOT NULL CHECK (reason IN ('submitted', 'approved')),
  content      jsonb NOT NULL,
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (syllabus_id, revision)
);

-- Итоговый .docx, зафиксированный в момент утверждения.
CREATE TABLE syllabus_documents (
  syllabus_id  uuid PRIMARY KEY REFERENCES syllabi(id) ON DELETE CASCADE,
  docx         bytea NOT NULL,
  sha256       text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Журнал административных действий: входы, роли, справочники.
CREATE TABLE audit_log (
  id          bigserial PRIMARY KEY,
  actor_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  action      text NOT NULL,
  entity      text NOT NULL,
  entity_id   text,
  data        jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_created_idx ON audit_log (created_at DESC);

CREATE TRIGGER institutes_updated_at BEFORE UPDATE ON institutes FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER departments_updated_at BEFORE UPDATE ON departments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER programs_updated_at BEFORE UPDATE ON programs FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER disciplines_updated_at BEFORE UPDATE ON disciplines FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER syllabi_updated_at BEFORE UPDATE ON syllabi FOR EACH ROW EXECUTE FUNCTION set_updated_at();
