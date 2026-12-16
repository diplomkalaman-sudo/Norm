const A='http://schemas.openxmlformats.org/drawingml/2006/main';
const R='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const REL='http://schemas.openxmlformats.org/package/2006/relationships';
const CT='http://schemas.openxmlformats.org/package/2006/content-types';
interface Archive {
  file(path:string):{async(type:'base64'|'string'):Promise<string>}|null;
  file(path:string,data:string,options?:{base64:boolean}):unknown;
}

/** Store the visible crop as its own image so viewers need no clipping/position hacks. */
export async function normalizeCroppedImages(zip:Archive, doc:Document) {
  const crops=[...doc.getElementsByTagNameNS(A,'srcRect')];
  if(!crops.length)return;
  const relText=await zip.file('word/_rels/document.xml.rels')?.async('string');
  const typeText=await zip.file('[Content_Types].xml')?.async('string');
  if(!relText||!typeText)return;
  const parser=new DOMParser(),rels=parser.parseFromString(relText,'application/xml'),types=parser.parseFromString(typeText,'application/xml');
  let changed=false;
  for(const [index,crop] of crops.entries()) {
    const [l,t,r,b]=['l','t','r','b'].map(key=>Number(crop.getAttribute(key)||0)/100000);
    if(!(l||t||r||b)||Math.min(l,t,r,b)<0||l+r>=1||t+b>=1)continue;
    const blip=crop.parentElement?.getElementsByTagNameNS(A,'blip')[0];
    const id=blip?.getAttributeNS(R,'embed');if(!blip||!id)continue;
    const relationship=[...rels.documentElement.children].find(e=>e.getAttribute('Id')===id);
    const target=relationship?.getAttribute('Target');if(!target||relationship?.getAttribute('TargetMode')==='External')continue;
    const path=target.startsWith('/')?target.slice(1):'word/'+target.replace(/^\.\//,'');
    const file=zip.file(path);if(!file)continue;
    const extension=path.split('.').pop()?.toLowerCase();
    const mime=extension==='png'?'image/png':['jpg','jpeg'].includes(extension||'')?'image/jpeg':null;
    if(!mime)continue;
    const img=new Image();img.src=`data:${mime};base64,${await file.async('base64')}`;await img.decode();
    const sx=Math.round(img.naturalWidth*l),sy=Math.round(img.naturalHeight*t);
    const width=Math.max(1,Math.round(img.naturalWidth*(1-l-r))),height=Math.max(1,Math.round(img.naturalHeight*(1-t-b)));
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Image conversion unavailable');
    ctx.drawImage(img,sx,sy,width,height,0,0,width,height);
    let name=`media/normalized-crop-${index}.png`,suffix=0;
    while(zip.file('word/'+name))name=`media/normalized-crop-${index}-${++suffix}.png`;
    zip.file('word/'+name,canvas.toDataURL('image/png').split(',')[1],{base64:true});
    let newId=`rIdNormalizedCrop${index}`;while([...rels.documentElement.children].some(e=>e.getAttribute('Id')===newId))newId+='x';
    const rel=rels.createElementNS(REL,'Relationship');rel.setAttribute('Id',newId);rel.setAttribute('Type',R+'/image');rel.setAttribute('Target',name);rels.documentElement.append(rel);
    const override=types.createElementNS(CT,'Override');override.setAttribute('PartName','/word/'+name);override.setAttribute('ContentType','image/png');types.documentElement.append(override);
    blip.setAttributeNS(R,'r:embed',newId);crop.remove();
    const stretch=blip.parentElement?.getElementsByTagNameNS(A,'stretch')[0];
    if(stretch&&!stretch.getElementsByTagNameNS(A,'fillRect').length)stretch.append(doc.createElementNS(A,'a:fillRect'));
    changed=true;
  }
  if(changed){const serializer=new XMLSerializer();zip.file('word/_rels/document.xml.rels',serializer.serializeToString(rels));zip.file('[Content_Types].xml',serializer.serializeToString(types));}
}
