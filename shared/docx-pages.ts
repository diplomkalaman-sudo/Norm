const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const direct=(el:Element,name:string)=>Array.from(el.children).find(c=>c.localName===name);
function properties(p:Element){let pr=direct(p,'pPr');if(!pr){pr=p.ownerDocument.createElementNS(W,'w:pPr');p.prepend(pr);}return pr;}
function pageBefore(p:Element){
 // Empty spacing paragraphs at a forced boundary can otherwise form a blank page.
 let previous=p.previousElementSibling;
 while(previous?.localName==='p'&&!previous.textContent?.trim()&&!previous.getElementsByTagNameNS(W,'sectPr').length&&!previous.querySelector('drawing,pict,object,br,fldSimple')){const before=previous.previousElementSibling;previous.remove();previous=before;}
 const pr=properties(p);if(!direct(pr,'pageBreakBefore'))pr.append(p.ownerDocument.createElementNS(W,'w:pageBreakBefore'));}
function textOf(p:Element){let text='';const walk=(node:Node)=>{for(const n of Array.from(node.childNodes)){if(n.nodeType===3)text+=n.nodeValue;else if(n.nodeType===1){if((n as Element).tagName==='BR')text+='\n';else walk(n);}}};walk(p);return text;}
function replace(p:Element,text:string){const doc=p.ownerDocument;const rPr=p.getElementsByTagNameNS(W,'rPr')[0]?.cloneNode(true);for(const c of Array.from(p.children))if(c.localName!=='pPr')c.remove();const r=doc.createElementNS(W,'w:r');if(rPr)r.append(rPr);text.split('\n').forEach((line,i)=>{if(i)r.append(doc.createElementNS(W,'w:br'));const t=doc.createElementNS(W,'w:t');t.setAttribute('xml:space','preserve');t.textContent=line;r.append(t);});p.append(r);}

/** Persist the visible page boundaries in Word, including split tables and paragraphs. */
export function alignDocxPages(doc:Document,host:HTMLElement,selector:string,mapped?:Map<Element,Element>){
 const xml=[...doc.getElementsByTagNameNS(W,'p')];const map=mapped||new Map<Element,Element>();
 if(!mapped)for(const p of host.querySelectorAll('[data-syl-p]')){const target=xml[Number(p.getAttribute('data-syl-p'))];if(target)map.set(p,target);}
 const pages=[...host.querySelectorAll<HTMLElement>(selector)];
 const groups=new Map<Element,Element[]>();
 for(const p of host.querySelectorAll('article p')){const target=map.get(p);if(target){const items=groups.get(target)||[];items.push(p);groups.set(target,items);}}
 // A paragraph divided by pagination must remain divided after downloading.
 for(const [original,parts] of groups){if(parts.length<2)continue;let previous=original;for(const [i,part]of parts.entries()){const target=i?original.cloneNode(true)as Element:original;if(i){previous.after(target);direct(properties(target),'numPr')?.remove();const ind=direct(properties(target),'ind');ind?.setAttributeNS(W,'w:firstLine','0');}replace(target,textOf(part));map.set(part,target);previous=target;}}
 for(const br of [...doc.getElementsByTagNameNS(W,'lastRenderedPageBreak')])br.remove();
 for(const br of [...doc.getElementsByTagNameNS(W,'br')])if(br.getAttributeNS(W,'type')==='page')br.remove();
 for(const br of [...doc.getElementsByTagNameNS(W,'pageBreakBefore')])br.remove();
 // Reverse order keeps the remaining original table intact while its tails are moved.
 for(const page of pages.slice(1).reverse()){
  const blocks=[...page.querySelector('article')!.children];const first=blocks.find(b=>!b.matches('[data-feedback-hidden],[data-collapsed],[data-syl-ui]')&&(b.tagName==='TABLE'||b.textContent?.trim()||b.querySelector('img')));
  if(!first)continue;
  const p=first.tagName==='P'?first:first.querySelector('p[data-syl-p]')||first.querySelector('p');const target=p&&map.get(p);if(!target)continue;
  if(first.tagName!=='TABLE'){pageBefore(target);continue;}
  let row:Element|null=target;while(row&&row.localName!=='tr')row=row.parentElement;
  const table=row?.parentElement;if(!row||table?.localName!=='tbl')continue;
  let destination:Element=table;const preceding=[...table.children].filter(c=>c.localName==='tr').indexOf(row);
  if(preceding>0){destination=table.cloneNode(false)as Element;for(const c of [...table.children])if(c.localName==='tblPr'||c.localName==='tblGrid')destination.append(c.cloneNode(true));table.after(destination);let next:Element|null=row;while(next){const following:Element|null=next.nextElementSibling;destination.append(next);next=following;}}
  const gap=doc.createElementNS(W,'w:p');pageBefore(gap);const spacing=doc.createElementNS(W,'w:spacing');spacing.setAttributeNS(W,'w:line','1');spacing.setAttributeNS(W,'w:lineRule','exact');spacing.setAttributeNS(W,'w:before','0');spacing.setAttributeNS(W,'w:after','0');properties(gap).append(spacing);destination.before(gap);
 }
}
