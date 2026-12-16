-- User-entered teaching details survive subsequent SSO synchronizations.
ALTER TABLE users ADD COLUMN teacher_profile jsonb NOT NULL DEFAULT '{}'::jsonb;
