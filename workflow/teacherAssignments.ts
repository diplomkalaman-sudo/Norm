import type { SyllabusSummary } from '../shared/api';
import { rupPlans, rupDisciplineName } from '../shared/rup';
import { createEmptyContent } from '../shared/syllabus';
import type { Language } from '../syllabus/config';

export interface TeacherSubject {
  key: string;
  code: string;
  name: string;
  year: number;
  term: 'autumn' | 'spring' | 'summer';
  institute: string;
  department: string;
  departmentCode: 'CYB' | 'SE' | 'GPH';
  semester: number;
  planId?: string;
  disciplineId?: string;
  syllabus?: SyllabusSummary;
}

export const subjectTerm = (code: string, semester: number): TeacherSubject['term'] =>
  code.startsWith('AAP') ? 'summer' : semester % 2 ? 'autumn' : 'spring';

// Published curriculum catalogue. Availability never depends on the teacher's name.
export function teacherSubjects(_fullName: string, language: Language, syllabi: SyllabusSummary[], departmentCodes: Record<string, string> = {}): TeacherSubject[] {
  const subjects: TeacherSubject[] = rupPlans.flatMap(plan => plan.disciplines.map(item => ({
    key: `rup:${item.id}`, code: item.code, name: rupDisciplineName(item, language),
    year: plan.academicYearStart, term: subjectTerm(item.code, item.semester),
    institute: plan.institute![language], department: plan.department![language],
    departmentCode: plan.code === '6B05208' ? 'GPH' as const : 'CYB' as const,
    semester: item.semester, planId: plan.id, disciplineId: item.id,
  })));
  for (const syllabus of syllabi) {
    if (!syllabus.disciplineCode && !syllabus.disciplineName) continue;
    const year = syllabus.academicYearStart ?? new Date().getFullYear();
    const departmentCode = departmentCodes[syllabus.departmentId];
    const matched = subjects.find(item => !item.syllabus && item.code.toLowerCase() === syllabus.disciplineCode.toLowerCase() && item.year === year &&
      (!syllabus.programCode || rupPlans.find(plan => plan.id === item.planId)?.code === syllabus.programCode) &&
      (!syllabus.semester || item.semester === syllabus.semester) && (!departmentCode || item.departmentCode === departmentCode));
    if (matched) matched.syllabus = syllabus;
    else {
      // Keep older documents and multiple language versions reachable.
      const plan = rupPlans.find(entry => entry.code === syllabus.programCode) ?? rupPlans.find(entry => entry.code === (departmentCode === 'GPH' ? '6B05208' : '6B06301'))!;
      const semester = syllabus.semester ?? 1;
      subjects.push({ key: `document:${syllabus.id}`, code: syllabus.disciplineCode, name: syllabus.disciplineName,
        year, term: subjectTerm(syllabus.disciplineCode, semester), semester,
        institute: plan.institute![language], department: plan.department![language],
        departmentCode: departmentCode === 'SE' ? 'SE' : departmentCode === 'GPH' ? 'GPH' : 'CYB', syllabus });
    }
  }
  return subjects;
}

export function contentForSubject(item: TeacherSubject, language: Language) {
  const plan = rupPlans.find(entry => entry.id === item.planId);
  const discipline = plan?.disciplines.find(entry => entry.id === item.disciplineId);
  const content = createEmptyContent({
    academicYearStart: item.year, disciplineCode: item.code,
    disciplineName: discipline ? rupDisciplineName(discipline, language) : item.name,
    institute: plan?.institute?.[language] || item.institute,
    department: plan?.department?.[language] || item.department,
    programCode: plan?.code || '', programName: plan?.name[language] || '',
    semester: item.semester, course: Math.ceil(item.semester / 2), credits: discipline?.credits ?? null,
    cycle: discipline?.cycle[language] || '', prerequisites: discipline?.prerequisites?.[language] || '',
  });
  if (discipline?.contactHours) {
    content.schedule.hasLab = discipline.contactHours[1] > 0;
    content.schedule.hasPractice = discipline.contactHours[2] > 0;
  }
  return content;
}
