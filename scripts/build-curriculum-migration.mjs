// Deterministic SQL snapshot: run after importing the source PDFs.
import { readFileSync, writeFileSync } from 'node:fs';
const plans = [2025, 2026].map(year => ({ year, items: JSON.parse(readFileSync(`shared/rup-information-security-${year}.json`, 'utf8')) }));
const quote = value => `'${String(value).replaceAll("'", "''")}'`;
const records = plans.flatMap(({ year, items }) => items.map(item => `(${quote(item.id)}, '6B06301', ${year}, ${quote(item.code)}, ${item.semester}, ${quote(JSON.stringify(item))}::jsonb)`));
const latest = plans.at(-1).items;
const directory = [...new Map(latest.map(item => [item.code, item])).values()];
writeFileSync('server/migrations/004_security_curricula.sql', `-- Generated from the supplied approved 2025-2026 and 2026-2027 PDFs.
-- Original syllabi, files, approvals and discipline IDs remain intact.
CREATE TABLE curriculum_disciplines (
  id text PRIMARY KEY,
  program_code text NOT NULL,
  academic_year_start integer NOT NULL,
  discipline_code text NOT NULL,
  semester integer NOT NULL CHECK (semester BETWEEN 1 AND 8),
  data jsonb NOT NULL,
  UNIQUE(program_code, academic_year_start, discipline_code, semester)
);
INSERT INTO curriculum_disciplines VALUES
${records.join(',\n')};

INSERT INTO institutes (code, name_ru, name_kk, name_en)
VALUES ('IAIT', 'Институт автоматики и информационных технологий', 'Автоматика және ақпараттық технологиялар институты', 'Institute of Automation and Information Technologies')
ON CONFLICT (code) DO NOTHING;
INSERT INTO departments (code, institute_id, name_ru, name_kk, name_en)
SELECT 'CYB', id, 'Кафедра «Кибербезопасность»', '«Киберқауіпсіздік» кафедрасы', 'Department of Cybersecurity' FROM institutes WHERE code = 'IAIT'
ON CONFLICT (code) DO NOTHING;
INSERT INTO programs (code, department_id, name_ru, name_kk, name_en, level)
SELECT '6B06301', id, 'Информационная безопасность', 'Ақпараттық қауіпсіздік', 'Information security', 'бакалавриат' FROM departments WHERE code = 'CYB'
ON CONFLICT (code) DO UPDATE SET name_ru = EXCLUDED.name_ru, name_kk = EXCLUDED.name_kk, name_en = EXCLUDED.name_en, is_active = true;

-- Retire obsolete security directory entries without deleting referenced rows.
UPDATE disciplines SET is_active = false
WHERE department_id = (SELECT id FROM departments WHERE code = 'CYB')
AND code NOT IN (${directory.map(item => quote(item.code)).join(', ')});
INSERT INTO disciplines (code, name_ru, name_kk, name_en, credits, department_id)
SELECT source.code, source.name_ru, source.name_kk, source.name_en, source.credits, department.id
FROM (VALUES
${directory.map(item => `(${[item.code, item.nameRu, item.nameKk, item.nameEn].map(quote).join(', ')}, ${item.credits})`).join(',\n')}
) AS source(code, name_ru, name_kk, name_en, credits)
CROSS JOIN departments department WHERE department.code = 'CYB'
ON CONFLICT (code) DO UPDATE SET name_ru = EXCLUDED.name_ru, name_kk = EXCLUDED.name_kk,
  name_en = EXCLUDED.name_en, credits = EXCLUDED.credits, is_active = true;
`, 'utf8');
