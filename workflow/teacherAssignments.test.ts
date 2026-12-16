import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SyllabusSummary } from '../shared/api';
import { contentForSubject, teacherSubjects } from './teacherAssignments';
import { rupPlans } from '../shared/rup';

test('official subjects remain available after editing the teacher name', () => {
  const subjects = teacherSubjects('Новый преподаватель', 'ru', []);
  assert.deepEqual(subjects, teacherSubjects('Ахметов Данияр Ерланович', 'ru', []));
  assert.equal(new Set(subjects.map(item => item.key)).size, subjects.length);
  for (const year of [2025, 2026]) {
    const security = subjects.filter(item => item.year === year && item.departmentCode === 'CYB');
    assert.equal(security.length, 77);
    for (const semester of [1, 2, 3, 4, 5, 6, 7, 8]) assert.ok(security.some(item => item.semester === semester));
    for (const subject of security) {
      const content = contentForSubject(subject, 'en');
      assert.equal(content.semester, subject.semester);
      assert.equal(content.academicYearStart, year);
      assert.ok(content.programCode && content.disciplineName);
    }
  }
  assert.ok(!subjects.some(item => /adv|onl/.test(item.code)));
});

test('saved documents match the exact year and semester, and keep multiple language versions', () => {
  const plan = rupPlans.find(item => item.id === '6B06301-2026')!;
  const d = plan.disciplines.find(item => item.code === 'LNG108' && item.semester === 2)!;
  const saved = (id: string, semester: number, language: 'ru' | 'en'): SyllabusSummary => ({ id, format: 'editor', disciplineCode: d.code, disciplineName: d.nameRu, academicYearStart: 2026, semester, programCode: plan.code, departmentId: 'cyb', language, updatedAt: '2026-11-25' } as SyllabusSummary);
  const subjects = teacherSubjects('Другой преподаватель', 'ru', [saved('spring', 2, 'ru'), saved('autumn', 1, 'ru'), saved('english', 2, 'en')], { cyb: 'CYB' });
  assert.equal(subjects.filter(item => item.syllabus).length, 3);
  assert.equal(subjects.find(item => item.syllabus?.id === 'spring')?.term, 'spring');
  assert.equal(subjects.find(item => item.syllabus?.id === 'autumn')?.term, 'autumn');
  assert.equal(subjects.find(item => item.syllabus?.id === 'english')?.semester, 2);
});

test('older user documents remain accessible without returning obsolete catalogue entries', () => {
  const saved = { id: 'legacy', disciplineCode: 'CSE547', disciplineName: 'Старый документ', academicYearStart: 2022, semester: 7, departmentId: 'cyb' } as SyllabusSummary;
  const subjects = teacherSubjects('Преподаватель', 'ru', [saved], { cyb: 'CYB' });
  assert.equal(subjects.find(item => item.code === 'CSE547')?.syllabus?.id, 'legacy');
});
