export const MAX_BIBLIOGRAPHY_BOOKS = 6;
const catalog = 'https://e-lib.satbayev.university';

export function libraryRecordUrl(id: string, database = '0') {
  return /^\d+$/.test(id) && /^\d+$/.test(database)
    ? `${catalog}/MegaPro/UserEntry?Action=Link_FindDoc&id=${id}&idb=${database}`
    : '';
}

export function catalogRecordLink(value: string) {
  try {
    const url = new URL(value, catalog);
    if(url.origin==='https://repository.satbayev.university' && !url.username && !url.password &&
      /^\/(?:api\/files|uploads)\/[a-z0-9]+\.pdf$/i.test(url.pathname)){
      return url.origin+url.pathname+(/^#page=[1-9]\d{0,3}$/.test(url.hash)?url.hash:'');
    }
    if (url.hostname !== new URL(catalog).hostname || url.username || url.password || url.port ||
        !/^\/MegaPro\/(?:Web\/)?UserEntry$/i.test(url.pathname) ||
        url.searchParams.get('Action')?.toLowerCase() !== 'link_finddoc') return '';
    return libraryRecordUrl(url.searchParams.get('id') || '', url.searchParams.get('idb') || '0');
  } catch { return ''; }
}

export function parseReadingReferences(value: string) {
  return value.split(/[;\n]+|,(?=\s*\[)/).flatMap(part=>{
    const match=/^\s*\[([1-9]\d*)\]\s*(.*?)\s*$/.exec(part);
    if(!match)return [];
    const page=/(?:стр\.|pp?\.)\s*(\d+)|(\d+)(?:[–-]\d+)?-б\./u.exec(match[2]);
    return [{number:Number(match[1]),locator:match[2],page:Number(page?.[1]||page?.[2])||undefined}];
  });
}
