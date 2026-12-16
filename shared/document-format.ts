import type { Language } from './syllabus';
import { rupPlans } from './rup';
import { sdgPrefix } from './sdg-options';
export const teacherEmailIndent = 864;
const officialCodes = new Set(rupPlans.flatMap(plan=>plan.disciplines.map(d=>d.code.toUpperCase())));
export const canonicalDisciplineCode = (code: string) => {const base=code.replace(/^([A-Z]{2,}\d{3})[123]$/i, '$1');return officialCodes.has(base.toUpperCase())?base:code;};
export const languageDisciplineCode = (code: string, language: Language) => canonicalDisciplineCode(code).replace(/^([A-Z]{2,}\d{3})$/i, `$1${{kk:1,ru:2,en:3}[language]}`);
export function redundantHint(text:string){
 const value=text.replace(/\s+/g,' ').trim();
 return /^\(\s*(?:ФИО преподавателя,? должность|Ф\.И\.О\. преподавателя,? должность|шифр и наименование образовательной программы|шифр,? (?:название|наименование) образовательной программы|оқытушының.*лауазымы|білім беру бағдарламасының.*(?:атауы|шифрі)|full name.*position|code and name of.*program|cipher,? name of the degree program)\s*\)$/i.test(value) ||
   /^(?:примечание:\s*столбцы таблицы|ескертпе:\s*кестенің?\s*бағандары|ескертпе:\s*кесте бағандары|note:\s*(?:the )?table columns)/iu.test(value) ||
   /^(?:\*+\s*)?(?:указанная литература должна быть|основная литература должна указываться|рекомендуется в качестве дополнительной литературы|әдебиеттер кітапхананың|негізгі әдебиеттер 10 жылдан|қосымша әдебиеттер ретінде polytech|the specified literature (?:must|should)|(?:the )?main literature should|it is recommended .*mooc|polytechonline\s*,\s*coursera\.?$)/iu.test(value) ||
   /^\(\s*(?:указать вид экзамена|емтихан түрін көрсетіңіз|(?:specify|indicate) (?:the )?(?:type of (?:the )?exam|exam type))\s*\)$/iu.test(value);
}
export function templateParentheses(value:string) {
 value=value.replace(/\(\s*(?:название кафедры|кафедраның атауы|(?:name of the )?department name|name of the department)\s*\)/giu,'');
 if(/^(?:\s*3[.)]\s*)?(?:цель и задач|пәннің мақсаты|курстың мақсаты|purpose and objective)/iu.test(value.trim())) {
  const opening=value.indexOf('(');
  if(opening>=0)return value.slice(0,opening).trimEnd();
 }
 if(/^\s*(?:\d(?:\.\d)?\.?\s*)?(?:информация о преподавател|лектор\(|преподаватель\(|оқытушы|дәріс беруші|lecturer\(|instructor\(|teacher\(|information about)/iu.test(value)){
  return value.replace(/\((?:-[\p{L}]{1,3}|[ыіs])\)/giu,'');
 }
 return value;
}
export const gradingTable = (text:string)=>/Цифровой\s*эквивалент|сандық\s*балам|numeric(?:al)?\s*(?:equivalent|grade)|grade\s*point/i.test(text);
export const scoreCaption=(text:string)=>/^(?:максбаллнедели|итогомаксбаллов|аптаныңмаксбалы|барлығымаксбалл|maxweeklyscore|totalmaxscore)$/iu.test(text.replace(/[^\p{L}]/gu,''));
export const agreementHeading = /^(?:согласовано|келісілді|coordinated|agreed)\s*[:：]?$/iu;
export const agreementGuide = /^(?:\(\s*(?:подпись|қолы|signature)\s*\)(?:\s*\([^)]*\))?|\(\s*(?:ф\.?\s*и\.?\s*о\.?\s+ответственного|.*жауапты қызметкерінің аты-жөні|full name of .*responsible employee)[^)]*\))$/iu;
export const agreementBlank = /^(\s*(?:[12][.)]\s*)?)(_{3,}\s+)(?=\S)/u;
export const signerLabel = /^(?:заведующий кафедрой|кафедра меңгерушісі|head of the department|составитель|құрастырушы|syllabus designer)\s*[:：]?/iu;
export const agreementInk = '____________________';
export const signerInkTab = 3020;
export const signerNameTab = 4280;
const signerIndent = 240;
const signerInk = '__________';
export const signerNameText=(value:string)=>value.replace(/\u200b/g,'').trim()
 .replace(/^_{3,}\s*(?=[^_\s])/u,'').replace(/([^_\s])\s*_{15,}\s*$/u,'$1').trim();
function wrapLongTokens(value:string,limit:number,minimum=0){
 return value.replace(new RegExp(`[^\\s\\u200b]{${Math.max(minimum,limit+5)},}`,'gu'),token=>{
  if(/^_+$/.test(token))return token;
  const letters=Array.from(token);
  const chunks=[];
  for(let i=0;i<letters.length;i+=limit)chunks.push(letters.slice(i,i+limit).join(''));
  return chunks.join('\u200b');
 });
}
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const all=(node:Document|Element,name:string)=>Array.from(node.getElementsByTagNameNS(W,name));
const txt=(node:Element)=>all(node,'t').map(t=>t.textContent||'').join('').replace(/\s+/g,' ').trim();
const remove=(node:Node)=>node.parentNode?.removeChild(node);
function prop(doc:Document,parent:Element,name:string,value?:string){let node=Array.from(parent.childNodes).find(n=>n.nodeType===1&&(n as Element).localName===name) as Element|undefined;if(!node){node=doc.createElementNS(W,'w:'+name);parent.appendChild(node);}if(value)node.setAttributeNS(W,'w:val',value);return node;}
function paragraphProps(doc:Document,p:Element){
 const properties=prop(doc,p,'pPr');
 if(properties!==p.firstChild)p.insertBefore(properties,p.firstChild);
 return properties;
}
function spacing(doc:Document,p:Element,before:string,after:string){
 const properties=paragraphProps(doc,p), value=prop(doc,properties,'spacing');
 const afterSpacing=new Set(['ind','contextualSpacing','mirrorIndents','suppressOverlap','jc','textDirection','textAlignment','textboxTightWrap','outlineLvl','divId','cnfStyle','rPr','sectPr','pPrChange']);
 properties.insertBefore(value,Array.from(properties.childNodes).find(n=>n.nodeType===1&&afterSpacing.has((n as Element).localName)) ?? null);
 value.setAttributeNS(W,'w:before',before);value.setAttributeNS(W,'w:after',after);
 value.removeAttributeNS(W,'beforeAutospacing');value.removeAttributeNS(W,'afterAutospacing');
 value.removeAttributeNS(W,'beforeLines');value.removeAttributeNS(W,'afterLines');
}
export function formatBodySpacing(doc:Document,p:Element,kind:string){
 if(kind==='heading')spacing(doc,p,'140','60');
 else if(kind==='label')spacing(doc,p,'60','20');
 else if(kind==='text'&&txt(p))spacing(doc,p,'0','60');
 else if(kind==='protocol')spacing(doc,p,'100','140');
 if(kind==='heading'||kind==='label'||kind==='text'||kind==='protocol'){
  const properties=paragraphProps(doc,p);
  const align=prop(doc,properties,'jc','left');
  const afterAlign=new Set(['textDirection','textAlignment','textboxTightWrap','outlineLvl','divId','cnfStyle','rPr','sectPr','pPrChange']);
  properties.insertBefore(align,Array.from(properties.childNodes).find(n=>n.nodeType===1&&afterAlign.has((n as Element).localName))??null);
 }
}

function alignSigner(doc:Document,p:Element,label:string,name:string){
 const properties=paragraphProps(doc,p);
 for(const child of Array.from(p.childNodes))if(child!==properties)remove(child);
 const run=(value:string,leading=false,ink=false)=>{
  const r=doc.createElementNS(W,'w:r');p.appendChild(r);
  const style=prop(doc,r,'rPr');
  if(ink)prop(doc,style,'sz','22');
  else prop(doc,style,'b');
  if(leading)prop(doc,r,'tab');
  prop(doc,r,'t').textContent=value;
 };
 run(label);
 run(signerInk,true,true);
 run(wrapLongTokens(name,20),true);
 const tabs=prop(doc,properties,'tabs');
 while(tabs.firstChild)tabs.removeChild(tabs.firstChild);
 for(const pos of [signerInkTab,signerNameTab]){
  const tab=doc.createElementNS(W,'w:tab');
  tab.setAttributeNS(W,'w:val','left');tab.setAttributeNS(W,'w:pos',String(pos));tabs.appendChild(tab);
 }
 const ind=prop(doc,properties,'ind');
 for(const name of ['left','right','start','end','firstLine','hanging','leftChars','rightChars','startChars','endChars','firstLineChars','hangingChars'])ind.removeAttributeNS(W,name);
 ind.setAttributeNS(W,'w:left',String(signerNameTab));
 ind.setAttributeNS(W,'w:hanging',String(signerNameTab-signerIndent));
 prop(doc,properties,'jc','left');
 const order=['tabs','spacing','ind','jc','textDirection','textAlignment','outlineLvl','rPr','sectPr','pPrChange'];
 for(const name of ['tabs','ind','jc']){
  const element=Array.from(properties.childNodes).find(n=>n.nodeType===1&&(n as Element).localName===name)!;
  const after=Array.from(properties.childNodes).find(n=>n.nodeType===1&&order.indexOf((n as Element).localName)>order.indexOf(name));
  properties.insertBefore(element,after??null);
 }
 const signature=prop(doc,properties,'keepLines');properties.insertBefore(signature,properties.firstChild);
 spacing(doc,p,'0','140');
}
/** Run after paragraph mapping so old draft IDs stay valid. */
export function formatSyllabusDocument(doc:Document,language:Language,keepLegacyAgreementGuides=false){
 let inAgreement=false, agreementRows=0, pendingSigner:{paragraph:Element; label:string}|null=null;
 for(const p of all(doc,'p')){
  let value=txt(p);
  if(redundantHint(value)||!keepLegacyAgreementGuides&&agreementGuide.test(value)){remove(p);continue;}
  if(!value && !all(p,'drawing').length && !all(p,'sectPr').length){
   for(const number of all(p,'numPr'))remove(number);
  }
  const runs=all(p,'t');
  let raw=runs.map(run=>run.textContent||'').join('');
  const cleaned=templateParentheses(raw);
  if(cleaned!==raw){
   const first=runs[0];
   if(first){first.textContent=cleaned;for(const run of runs.slice(1))run.textContent='';}
   raw=cleaned;value=cleaned.replace(/\s+/g,' ').trim();
  }
  if(!keepLegacyAgreementGuides){
   if(agreementHeading.test(value))inAgreement=true;
   else if(inAgreement&&agreementRows<2){
    if(value){
     agreementRows++;
     if(!agreementBlank.test(raw)){
      const prefix=/^\s*(?:[12][.)]\s*)?/.exec(raw)![0];
      let offset=prefix.length;
      for(const run of runs){
       const original=run.textContent||'';
       if(offset<original.length){run.textContent=original.slice(0,offset)+agreementInk+'\u00a0\u00a0'+original.slice(offset);break;}
       offset-=original.length;
      }
     }
    }
   }
   if(!inAgreement){
    const label=signerLabel.exec(raw.trimStart());
    if(label || pendingSigner&&value&&!agreementGuide.test(value)){
     const start=label?raw.length-raw.trimStart().length+label[0].length:0;
     const after=signerNameText(raw.slice(start));
     const caption:string=label?.[0].trim()||pendingSigner?.label||'';
     if(after){
      alignSigner(doc,p,caption,after);
      if(!label&&pendingSigner)remove(pendingSigner.paragraph);
      pendingSigner=null;
     }else if(label)pendingSigner={paragraph:p,label:caption};
    }
   }
  }
  if(value===sdgPrefix[language] || /^(?:ЦУР|ТДМ|SDG) \d{1,2}\. .+ — /u.test(value)){
   const properties=prop(doc,p,'pPr');
   p.insertBefore(properties,p.firstChild===properties?properties.nextSibling:p.firstChild);
   for(const name of ['tabs','ind']){
    const child=Array.from(properties.childNodes).find(node=>node.nodeType===1&&(node as Element).localName===name);
    if(child)remove(child);
   }
   prop(doc,properties,'jc','left');
   spacing(doc,p,value===sdgPrefix[language]?'180':'0',value===sdgPrefix[language]?'90':'110');
   if(value===sdgPrefix[language])prop(doc,properties,'keepNext');
  }
  if(/рассмотрено и одобрено|кафедрасының отырысында қаралды|қаралды және мақұлданды|considered at the meeting/iu.test(value))formatBodySpacing(doc,p,'protocol');
  if(/корпус|building|corpus|ғимарат/i.test(value)&&value.length<100)for(const run of all(p,'r')){const pr=prop(doc,run,'rPr');prop(doc,pr,'sz','24');prop(doc,pr,'szCs','24');}
  const code=/^([A-Z]{2,}\d{3}(?:[123])?)\s/.exec(value)?.[1];
  if(code){const first=all(p,'t')[0];if(first?.textContent?.startsWith(code))first.textContent=first.textContent.replace(code,languageDisciplineCode(code,language));}
 }
 for(const table of all(doc,'tbl')){
  formatCalendarWeek(doc,table);
  for(const cell of all(table,'tc')){
   if(scoreCaption(txt(cell)))compactTableCaption(doc,cell);
   const width=all(cell,'tcW')[0];
   if(width?.getAttributeNS(W,'type')!=='dxa')continue;
   const amount=Number(width.getAttributeNS(W,'w'));
   if(!amount)continue;
   for(const nowrap of all(cell,'noWrap'))remove(nowrap);
   const limit=Math.max(4,Math.min(42,Math.floor((amount-120)/160)));
   for(const run of all(cell,'t')){
    const value=run.textContent||'';
    const wrapped=wrapLongTokens(value,limit,26);
    if(wrapped!==value)run.textContent=wrapped;
   }
  }
  if(!gradingTable(txt(table)))continue;
  const paragraphs=all(table,'p');paragraphs.forEach((p,i)=>{const pp=prop(doc,p,'pPr');if(i<paragraphs.length-1)prop(doc,pp,'keepNext');prop(doc,pp,'keepLines');});
  for(const row of all(table,'tr'))prop(doc,prop(doc,row,'trPr'),'cantSplit');
 }
 for(const [index,section] of all(doc,'sectPr').entries()){
  if(index>0)continue;
  prop(doc,section,'titlePg');
  for(const kind of ['header','footer']){
   for(const reference of all(section,kind+'Reference'))if(reference.getAttributeNS(W,'type')==='first')remove(reference);
   const reference=doc.createElementNS(W,'w:'+kind+'Reference');reference.setAttributeNS(W,'w:type','first');reference.setAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','r:id','rIdSyllabusEmpty'+kind);section.insertBefore(reference,section.firstChild);
  }
  const order=['headerReference','footerReference','footnotePr','endnotePr','type','pgSz','pgMar','paperSrc','pgBorders','lnNumType','pgNumType','cols','formProt','vAlign','noEndnote','titlePg','textDirection','bidi','rtlGutter','docGrid','printerSettings','sectPrChange'];
  Array.from(section.childNodes).filter(n=>n.nodeType===1).sort((a,b)=>{const ai=order.indexOf((a as Element).localName),bi=order.indexOf((b as Element).localName);return (ai<0?99:ai)-(bi<0?99:bi);}).forEach(node=>section.appendChild(node));
 }
}
function compactTableCaption(doc:Document,cell:Element){
 for(const run of all(cell,'r')){
  const style=prop(doc,run,'rPr');
  if(style!==run.firstChild)run.insertBefore(style,run.firstChild);
  prop(doc,style,'sz','21');prop(doc,style,'szCs','21');
 }
}
function formatCalendarWeek(doc:Document,table:Element){
 const row=all(table,'tr')[0];
 const first=row&&all(row,'tc')[0];
 if(!first||!/^(?:неделя|апта|week)$/iu.test(txt(first)))return;
 for(const cell of all(row,'tc'))compactTableCaption(doc,cell);
 const direction=all(first,'textDirection')[0];
 if(direction)remove(direction);
 const grid=all(table,'gridCol');
 if(!grid[0])return;
 const width=(column:Element)=>Number(column.getAttributeNS(W,'w'))||0;
 const delta=960-width(grid[0]);
 if(delta<=0||grid.length<2)return;
 const donor=grid.slice(1).reduce((best,column)=>width(column)>width(best)?column:best);
 if(width(donor)-delta<600)return;
 grid[0].setAttributeNS(W,'w:w','960');
 donor.setAttributeNS(W,'w:w',String(width(donor)-delta));
 for(const row of all(table,'tr')){
  let i=0;
  for(const cell of all(row,'tc')){
   const cp=prop(doc,cell,'tcPr');if(cp!==cell.firstChild)cell.insertBefore(cp,cell.firstChild);
   const span=Number(all(cp,'gridSpan')[0]?.getAttributeNS(W,'val'))||1;
   const w=prop(doc,cp,'tcW');
   w.setAttributeNS(W,'w:type','dxa');
   w.setAttributeNS(W,'w:w',String(grid.slice(i,i+span).reduce((sum,column)=>sum+width(column),0)));
   i+=span;
  }
 }
}
export function alignFooterPageNumbers(doc:Document){for(const p of all(doc,'p'))if(/^\d+$/.test(txt(p))||all(p,'instrText').some(t=>/PAGE/.test(t.textContent||'')))prop(doc,prop(doc,p,'pPr'),'jc','right');}
export const emptyFirstParts = {
 'word/syllabus-empty-header.xml':`<w:hdr xmlns:w="${W}"><w:p/></w:hdr>`,
 'word/syllabus-empty-footer.xml':`<w:ftr xmlns:w="${W}"><w:p/></w:ftr>`,
};
export function addFirstPartRelationships(source:string){let value=source;for(const kind of ['header','footer'])if(!value.includes(`Id="rIdSyllabusEmpty${kind}"`))value=value.replace(/<\/Relationships>/,`<Relationship Id="rIdSyllabusEmpty${kind}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${kind}" Target="syllabus-empty-${kind}.xml"/></Relationships>`);return value;}
export function addFirstPartTypes(source:string){let value=source;for(const kind of ['header','footer'])if(!value.includes(`/word/syllabus-empty-${kind}.xml`))value=value.replace(/<\/Types>/,`<Override PartName="/word/syllabus-empty-${kind}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}+xml"/></Types>`);return value;}
