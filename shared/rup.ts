import security2025 from './rup-information-security-2025.json';
import security2026 from './rup-information-security-2026.json';
import seismology from './rup-seismology.json';
import type { Language } from './syllabus';

export interface RupDiscipline {
  id: string;
  code: string;
  semester: number;
  credits: number;
  nameRu: string;
  nameKk: string;
  nameEn: string;
  cycle: Record<Language, string>;
  /** Lecture, laboratory, practice hours, in the order used in the source PDF. */
  contactHours?: number[];
  prerequisites?: Record<Language, string>;
}

interface RupPlan {
  institute?: Record<Language,string>;
  department?: Record<Language,string>;
  director?: string;
  instituteShort?: string;
  id: string;
  code: string;
  academicYearStart: number;
  name: Record<Language, string>;
  disciplines: RupDiscipline[];
}

// Separate approved curricula for each academic year; source metadata in university-sources.md.
const securityPlan = (year: number, disciplines: RupDiscipline[]): RupPlan => ({
  id: `6B06301-${year}`, code: '6B06301', academicYearStart: year,
  name: {ru:'Информационная безопасность',kk:'Ақпараттық қауіпсіздік',en:'Information security'},
  institute: {ru:'Институт автоматики и информационных технологий',kk:'Автоматика және ақпараттық технологиялар институты',en:'Institute of Automation and Information Technologies'},
  department: {ru:'Кафедра «Кибербезопасность»',kk:'«Киберқауіпсіздік» кафедрасы',en:'Department of Cybersecurity'},
  director: 'Дайнеко Е. А.', instituteShort: 'АиИТ', disciplines,
});
export const rupPlans: RupPlan[] = [securityPlan(2026, security2026), securityPlan(2025, security2025), {
  id: '6B05208-2026',
  code: '6B05208',
  academicYearStart: 2026,
  name: { ru: 'Сейсмология', kk: 'Сейсмология', en: 'Seismology' },
  institute: { ru: 'Институт геологии и нефтегазового дела им. К. Турысова', kk: 'Қ. Тұрысов атындағы Геология және мұнай-газ ісі институты', en: 'K. Turysov Institute of Geology and Oil and Gas Business' },
  department: { ru: 'Кафедра «Геофизика и сейсмология»', kk: '«Геофизика және сейсмология» кафедрасы', en: 'Department of Geophysics and Seismology' },
  director: 'Ауелхан Е. С.', instituteShort: 'ИГНД',
  disciplines: seismology,
}];

export function rupDisciplineName(item: RupDiscipline, language: Language): string {
  return language === 'kk' ? item.nameKk : language === 'en' ? item.nameEn : item.nameRu;
}

export function findRupDiscipline(filters: {
  disciplineCode?: string;
  programCode?: string;
  academicYearStart?: number | null;
  semester?: number | null;
  itemId?: string;
}): RupDiscipline | undefined {
  const { disciplineCode, programCode, academicYearStart, semester, itemId } = filters;
  if (itemId) return rupPlans.flatMap(plan => plan.disciplines).find(item => item.id === itemId);
  if (!disciplineCode) return;
  const matches = rupPlans
    .filter(plan => (!programCode || plan.code === programCode)
      && (!academicYearStart || plan.academicYearStart === academicYearStart))
    .flatMap(plan => plan.disciplines)
    .filter(item => item.code === disciplineCode && (!semester || item.semester === semester));
  const first = matches[0];
  if (first && matches.every(item => String(item.contactHours) === String(first.contactHours))) return first;
}
