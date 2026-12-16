import type { SyllabusContent } from './syllabus';
export interface TeacherProfile { fullName: string; position: string; email: string }
export function withTeacherProfile(content: SyllabusContent, profile: TeacherProfile): SyllabusContent {
  return { ...content, lecturers: [{ ...content.lecturers[0], ...profile }, ...content.lecturers.slice(1)],
    approval: { ...content.approval, compilerName: profile.fullName } };
}
