import goals from './sdg.json';
import { sdgDescriptions } from './sdg-descriptions';
import type { Language } from './syllabus';
export default goals;
export const sdgTitle = (id:number,language:Language) => `${{ru:'ЦУР',kk:'ТДМ',en:'SDG'}[language]} ${id}. ${goals[id-1]?.[language]||''}`;
export const sdgDescription = (id: number, language: Language) =>
  language === 'ru' ? goals[id-1]?.description : sdgDescriptions[language][id-1];
export const sdgPrefix = {
  ru: 'С учётом ЦУР:',
  kk: 'ТДМ ескеріле отырып:',
  en: 'Sustainable Development Goals:',
};
export function sdgLines(ids: number[], language: Language) {
  return [sdgPrefix[language], ...[...new Set(ids)].map(id => {
    return sdgTitle(id, language) + ' — ' + sdgDescription(id, language);
  })];
}
