const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const WP = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const V = 'urn:schemas-microsoft-com:vml';
const elements = (node: Node) => Array.from(node.childNodes).filter(n => n.nodeType === 1) as Element[];
const direct = (node: Node, name: string) => elements(node).find(n => n.localName === name);
const all = (node: Document | Element, name: string) => Array.from(node.getElementsByTagNameNS(W, name));
const text = (p: Element) => all(p, 't').map(t => t.textContent || '').join('').trim();
const hasImage = (p: Element) => all(p, 'drawing').length > 0 || all(p, 'pict').length > 0;

export const isFigureCaption = (value: string) => /^(?:(?:рисунок|рис\.|figure|fig\.|сурет)\s+[A-ZА-ЯӘҒҚҢӨҰҮҺІ]?\.?\d+(?:\.\d+)*|\d+(?:\.\d+)*\s*[-–—]?\s*сурет)(?:\s*[-–—:]\s*.+)?\s*\.?$/iu.test(value.trim());

/** Keep captions and their numbers intact, together with the preceding image. */
export function formatFigureCaptions(doc: Document, fontSize: number): number {
  let count = 0;
  for (const picture of all(doc, 'p').filter(hasImage)) {
    const gaps: Element[] = [];
    let next = picture.nextSibling;
    while (next && (next.nodeType !== 1 || ((next as Element).localName === 'p' && !text(next as Element) && !hasImage(next as Element)))) { if(next.nodeType===1)gaps.push(next as Element); next=next.nextSibling; }
    if (!next || (next as Element).localName !== 'p') continue;
    const caption = next as Element;
    if (hasImage(caption) || all(caption, 'sectPr').length) continue;
    const value = text(caption);
    if (!isFigureCaption(value)) continue;
    const set = (p: Element, name: string, attrs: Record<string,string>) => {
      let pr=direct(p,'pPr');if(!pr){pr=doc.createElementNS(W,'w:pPr');p.insertBefore(pr,p.firstChild);}
      let el=direct(pr,name);if(!el){el=doc.createElementNS(W,'w:'+name);pr.appendChild(el);}
      for(const [key,value] of Object.entries(attrs))el.setAttributeNS(W,'w:'+key,value);
    };
    set(picture,'keepNext',{val:'1'});
    for(const gap of gaps)set(gap,'keepNext',{val:'1'});
    set(caption,'keepNext',{val:'0'});set(caption,'keepLines',{val:'1'});
    const oldIndent=direct(direct(caption,'pPr')||caption,'ind');oldIndent?.parentNode?.removeChild(oldIndent);
    set(caption,'ind',{left:'0',right:'0',firstLine:'0'});set(caption,'jc',{val:'center'});
    set(caption,'spacing',{before:'0',after:'120',line:String(Math.round(fontSize*24)),lineRule:'exact'});
    count++;
  }
  return count;
}

export function pairPreviewFigures(host: HTMLElement) {
  for(const p of host.querySelectorAll<HTMLElement>('article p')) {
    if(!p.querySelector('img'))continue;
    let next=p.nextElementSibling;
    while(next?.tagName==='P'&&!next.textContent?.trim()&&!next.querySelector('img'))next=next.nextElementSibling;
    if(next?.tagName==='P'&&isFigureCaption(next.textContent||'')) {
      // Empty paragraphs between a figure and its caption are only spacing.
      while(p.nextElementSibling!==next)p.nextElementSibling?.remove();
      p.dataset.keepWithNext='true';
    }
  }
}

export function normalizeFigureParagraphs(doc: Document) {
  for (const p of all(doc, 'p')) {
    if (!hasImage(p) || text(p)) continue;
    let pr = direct(p, 'pPr');
    if (!pr) { pr = doc.createElementNS(W, 'w:pPr'); p.insertBefore(pr, p.firstChild); }
    // Paragraph indents must not push a centred image outside the usable page.
    for (const old of elements(pr).filter(e => ['ind', 'tabs', 'numPr', 'jc'].includes(e.localName))) pr.removeChild(old);
    const ind = doc.createElementNS(W, 'w:ind');
    for (const attr of ['left', 'right', 'firstLine']) ind.setAttributeNS(W, 'w:' + attr, '0');
    const jc = doc.createElementNS(W, 'w:jc'); jc.setAttributeNS(W, 'w:val', 'center');
    pr.appendChild(ind); pr.appendChild(jc);
  }
}

export function formattingSnapshot(doc: Document, serialize: (node: Node) => string) {
  const paragraphs = new Map(all(doc, 'p').filter(p => text(p) && !hasImage(p)).map(p => [p, serialize(p)]));
  const images = all(doc, 'p').filter(hasImage).map(p => ({
    p, formatting: serialize(direct(p, 'pPr') || p),
    sizes: Array.from(p.getElementsByTagNameNS(WP, 'extent')).map(e => e.getAttribute('cx') + ':' + e.getAttribute('cy'))
      .concat(Array.from(p.getElementsByTagNameNS(V, 'shape')).map(e => e.getAttribute('style') || '')).join('|'),
    floating: p.getElementsByTagNameNS(WP, 'anchor').length,
  }));
  return { paragraphs, images };
}

export function formattingChanges(before: ReturnType<typeof formattingSnapshot>, doc: Document, serialize: (node: Node) => string) {
  const after = formattingSnapshot(doc, serialize);
  return {
    paragraphs: [...before.paragraphs].filter(([p, value]) => after.paragraphs.has(p) && after.paragraphs.get(p) !== value).length,
    images: after.images.length,
    imageLayout: before.images.filter((item, i) => after.images[i]?.formatting !== item.formatting).length,
    resized: before.images.filter((item, i) => after.images[i]?.sizes !== item.sizes).length,
    floating: before.images.reduce((sum, item) => sum + item.floating, 0) - after.images.reduce((sum, item) => sum + item.floating, 0),
  };
}
