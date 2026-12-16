/**
 * Демо-данные для разработки и показа: справочники, пользователи всех ролей,
 * пара силлабусов. Повторный запуск ничего не дублирует.
 *
 * Запуск: npm run db:seed
 */
import '../env';
import { createHash } from 'node:crypto';
import { loadConfig } from '../config';
import { migrate } from '../db/migrate';
import { createPool, withTransaction } from '../db/pool';
import { DocumentRenderer } from '../documents/render';
import { demoContent } from './demo-content';

const INSTITUTES = [
  {
    code: 'IAIT',
    nameRu: 'Институт автоматики и информационных технологий',
    nameKk: 'Автоматика және ақпараттық технологиялар институты',
    nameEn: 'Institute of Automation and Information Technologies',
  },
  {
    code: 'MMI',
    nameRu: 'Горно-металлургический институт',
    nameKk: 'Тау-кен металлургия институты',
    nameEn: 'Mining and Metallurgical Institute',
  },
];

const DEPARTMENTS = [
  {
    code: 'SE',
    instituteCode: 'IAIT',
    nameRu: 'Кафедра «Программная инженерия»',
    nameKk: '«Бағдарламалық инженерия» кафедрасы',
    nameEn: 'Department of Software Engineering',
  },
  {
    code: 'CYB',
    instituteCode: 'IAIT',
    nameRu: 'Кафедра «Кибербезопасность»',
    nameKk: '«Киберқауіпсіздік» кафедрасы',
    nameEn: 'Department of Cybersecurity',
  },
  {
    code: 'MET',
    instituteCode: 'MMI',
    nameRu: 'Кафедра «Металлургические процессы»',
    nameKk: '«Металлургиялық процестер» кафедрасы',
    nameEn: 'Department of Metallurgical Processes',
  },
];

const PROGRAMS = [
  { code: '6B06104', departmentCode: 'SE', level: 'бакалавриат', nameRu: 'Программная инженерия', nameKk: 'Бағдарламалық инженерия', nameEn: 'Software Engineering' },
  { code: '6B06301', departmentCode: 'CYB', level: 'бакалавриат', nameRu: 'Кибербезопасность', nameKk: 'Киберқауіпсіздік', nameEn: 'Cybersecurity' },
];

const DISCIPLINES = [
  { code: 'SOF2101', departmentCode: 'SE', credits: 5, nameRu: 'Алгоритмы и структуры данных', nameKk: 'Алгоритмдер және деректер құрылымдары', nameEn: 'Algorithms and Data Structures' },
  { code: 'SOF1001', departmentCode: 'SE', credits: 5, nameRu: 'Основы программирования', nameKk: 'Бағдарламалау негіздері', nameEn: 'Programming Fundamentals' },
  { code: 'SOF2205', departmentCode: 'SE', credits: 5, nameRu: 'Базы данных', nameKk: 'Деректер базасы', nameEn: 'Databases' },
];

/** ИИН демо-пользователей вымышленные. */
const USERS = [
  { iin: '900000000001', fullName: 'Иванова Айгерим Сериковна', position: 'ассоциированный профессор', email: 'a.ivanova@example.edu.kz', roles: ['teacher'], department: 'SE' },
  { iin: '900000000002', fullName: 'Ахметов Данияр Ерланович', position: 'сеньор-лектор', email: 'd.akhmetov@example.edu.kz', roles: ['teacher'], department: 'SE' },
  { iin: '900000000003', fullName: 'Нурланова Асель Болатовна', position: 'заведующий кафедрой', email: 'a.nurlanova@example.edu.kz', roles: ['teacher', 'head'], department: 'SE' },
  { iin: '900000000004', fullName: 'Касымова Гульнара Тимуровна', position: 'методист кафедры', email: 'g.kassymova@example.edu.kz', roles: ['teacher', 'coordinator'], department: 'SE' },
  { iin: '900000000005', fullName: 'Ержанов Марат Сабитович', position: 'специалист ОУМР', email: 'm.yerzhanov@example.edu.kz', roles: ['umr'], department: null },
  { iin: '900000000006', fullName: 'Сапаров Болат Каиргельдинович', position: 'директор института', email: 'b.saparov@example.edu.kz', roles: ['teacher', 'director'], department: null, institute: 'IAIT' },
  { iin: '900000000007', fullName: 'Администратор системы', position: null, email: null, roles: ['teacher', 'admin'], department: null },
] as const;

const config = loadConfig();
if (!config.databaseUrl) {
  console.error('Укажите DATABASE_URL в .env (см. .env.example)');
  process.exit(1);
}
const db = createPool(config.databaseUrl, 2);

try {
  await migrate(db, config.paths.migrations, console.log);
  await withTransaction(db, async (tx) => {
    for (const item of INSTITUTES) {
      await tx.query(
        `INSERT INTO institutes (code, name_ru, name_kk, name_en) VALUES ($1, $2, $3, $4)
         ON CONFLICT (code) DO UPDATE SET name_ru = EXCLUDED.name_ru, name_kk = EXCLUDED.name_kk, name_en = EXCLUDED.name_en`,
        [item.code, item.nameRu, item.nameKk, item.nameEn],
      );
    }
    for (const item of DEPARTMENTS) {
      await tx.query(
        `INSERT INTO departments (code, institute_id, name_ru, name_kk, name_en)
         SELECT $1, id, $3, $4, $5 FROM institutes WHERE code = $2
         ON CONFLICT (code) DO UPDATE SET name_ru = EXCLUDED.name_ru, name_kk = EXCLUDED.name_kk, name_en = EXCLUDED.name_en`,
        [item.code, item.instituteCode, item.nameRu, item.nameKk, item.nameEn],
      );
    }
    for (const item of PROGRAMS) {
      await tx.query(
        `INSERT INTO programs (code, department_id, level, name_ru, name_kk, name_en)
         SELECT $1, id, $3, $4, $5, $6 FROM departments WHERE code = $2
         ON CONFLICT (code) DO NOTHING`,
        [item.code, item.departmentCode, item.level, item.nameRu, item.nameKk, item.nameEn],
      );
    }
    for (const item of DISCIPLINES) {
      await tx.query(
        `INSERT INTO disciplines (code, department_id, credits, name_ru, name_kk, name_en)
         SELECT $1, id, $3, $4, $5, $6 FROM departments WHERE code = $2
         ON CONFLICT (code) DO NOTHING`,
        [item.code, item.departmentCode, item.credits, item.nameRu, item.nameKk, item.nameEn],
      );
    }
    for (const user of USERS) {
      await tx.query(
        `INSERT INTO users (iin, full_name, email, position, roles, department_id, institute_id)
         VALUES ($1, $2, $3, $4, $5,
                 (SELECT id FROM departments WHERE code = $6),
                 COALESCE((SELECT institute_id FROM departments WHERE code = $6), (SELECT id FROM institutes WHERE code = $7)))
         ON CONFLICT (iin) DO NOTHING`,
        [user.iin, user.fullName, user.email, user.position, user.roles, user.department, 'institute' in user ? user.institute : null],
      );
    }

    // Силлабусы демо-преподавателя: готовый к отправке черновик и один на согласовании у кафедры.
    // Оба — документы редактора: основа — заполненный демо-силлабус, как после ИИ-помощника.
    const renderer = new DocumentRenderer(config.paths.templates);
    const teacher = (await tx.query<{ id: string; department_id: string }>(`SELECT id, department_id FROM users WHERE iin = '900000000001'`)).rows[0];
    const existing = (await tx.query('SELECT 1 FROM syllabi WHERE owner_id = $1 LIMIT 1', [teacher.id])).rowCount;
    if (!existing) {
      const discipline = (await tx.query<{ id: string }>(`SELECT id FROM disciplines WHERE code = 'SOF2101'`)).rows[0];
      const program = (await tx.query<{ id: string }>(`SELECT id FROM programs WHERE code = '6B06104'`)).rows[0];
      const insert = async (language: 'ru' | 'en', status: 'draft' | 'in_review') => {
        const content = demoContent(language);
        const docx = renderer.renderDocx(language, content);
        const sha256 = createHash('sha256').update(docx).digest('hex');
        const { rows } = await tx.query<{ id: string }>(
          `INSERT INTO syllabi (owner_id, department_id, language, status, stage, content, discipline_code, discipline_name,
                                academic_year_start, discipline_id, program_id, submitted_at, format)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'editor') RETURNING id`,
          [
            teacher.id,
            teacher.department_id,
            language,
            status,
            status === 'in_review' ? config.approvalRoute[0] : null,
            JSON.stringify(content),
            content.disciplineCode,
            content.disciplineName,
            content.academicYearStart,
            discipline.id,
            program.id,
            status === 'in_review' ? new Date() : null,
          ],
        );
        await tx.query(`INSERT INTO syllabus_files (syllabus_id, kind, docx, sha256) VALUES ($1, 'base', $2, $3)`, [rows[0].id, docx, sha256]);
        await tx.query(`INSERT INTO syllabus_events (syllabus_id, actor_id, action, to_status) VALUES ($1, $2, 'create', 'draft')`, [rows[0].id, teacher.id]);
        if (status === 'in_review') {
          await tx.query(`INSERT INTO syllabus_files (syllabus_id, kind, docx, sha256) VALUES ($1, 'review', $2, $3)`, [rows[0].id, docx, sha256]);
          await tx.query(
            `INSERT INTO syllabus_versions (syllabus_id, revision, reason, content, created_by, docx) VALUES ($1, 1, 'submitted', $2, $3, $4)`,
            [rows[0].id, JSON.stringify(content), teacher.id, docx],
          );
          await tx.query(
            `INSERT INTO syllabus_events (syllabus_id, actor_id, action, stage, from_status, to_status) VALUES ($1, $2, 'submit', $3, 'draft', 'in_review')`,
            [rows[0].id, teacher.id, config.approvalRoute[0]],
          );
        }
      };
      await insert('ru', 'draft');
      await insert('en', 'in_review');
    }
  });
  console.log('Демо-данные загружены. Пользователи: Иванова (преподаватель), Нурланова (зав. кафедрой), Касымова (отв. сотрудник кафедры),');
  console.log('Ержанов (ОУМР), Сапаров (директор), Администратор системы. Вход — через страницу /api/auth/dev.');
} finally {
  await db.end();
}
