import {FieldValue} from 'firebase-admin/firestore';
import {articleSections,contentSlideCapacity} from './instagram-section-plan.js';
import {combinedMode} from './currentaffairs-mode.js';
import {isCurrentAffairs} from './currentaffairs-plan.js';
import {richArticleSections,richCurrentAffairsSections} from './instagram-article-content.js';
import {templateImageUrl} from './instagram-template.js';
import {selectTemplate} from './instagram-template-store.js';
import {renderSavedSlide,renderTemplate} from './instagram-template-render.js';
import {pathToFileURL} from 'node:url';
import {setupPdfCanvas,PdfCanvasFactory} from './pdf-canvas-adapter.js';
import {firestore} from './firebase-admin.js';
import {randomUUID,createHash} from 'node:crypto';
import {createCanvas,GlobalFonts,loadImage} from '@napi-rs/canvas';
import {load} from 'cheerio';
import {fetchDocumentPdf,documentBufferPdf,imageKind} from './render-word.js';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const regularFont=GlobalFonts.registerFromPath(require.resolve("pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf"),"OnlibrySans");
const boldFont=GlobalFonts.registerFromPath(require.resolve("pdfjs-dist/standard_fonts/LiberationSans-Bold.ttf"),"OnlibrySans");
if(!regularFont||!boldFont)throw Error("AutoRenderX font registration failed");
const db=()=>firestore.collection(process.env.VERCEL_ENV==='production'?'instagramDetect':'instagramDetectPreview');
const settings=()=>db().doc('render-settings');
const W=1080,H=1350;
const logo=await loadImage(require.resolve('../src/assets/logo.png'));
export {logo as templateLogo};
function validateFont(){const c=createCanvas(300,100),x=c.getContext('2d');x.font='bold 40px OnlibrySans';x.fillStyle='#000';x.fillText('ONLIBRY',5,55);const pixels=x.getImageData(0,0,300,100).data;if(!pixels.some((v,i)=>i%4===3&&v>0))throw Error('Font pixel validation failed');}
validateFont();
export async function manageRender(id,action){if(!/^[a-f0-9]{64}$/.test(id)||!['reset','archive','published','restore'].includes(action))throw Error('Invalid management request');const ref=db().doc(id);await firestore.runTransaction(async tx=>{const r=(await tx.get(ref)).data();if(!r||r.status!=='detected')throw Error('Record not found');if((r.renderLeaseUntil||0)>Date.now())throw Error('Rendering in progress');if(action==='reset'){if(r.renderDisposition==='published')throw Error('Published record cannot be reset');
const ig=process.env.INSTAGRAM_USER_ID;
const parts=r.renderParts||[];
if(parts.length){
  if(!/^\d{5,30}$/.test(ig||''))throw Error('Instagram ID missing');
  const queue=firestore.collection(process.env.VERCEL_ENV==='production'?'instagramSchedule':'instagramSchedulePreview');
  const history=firestore.collection('instagramJobs');
  const hash=value=>createHash('sha256').update(value).digest('hex');
  const refs=parts.flatMap((_,i)=>{
    const key=r.kind==='exam'?r.identity+':'+(i+1):i===0?'blog:'+r.slug:'blog:'+r.slug+':part:'+(i+1);
    const keys=r.kind==='currentaffairs'?[key,'currentaffairs:'+r.identity+':'+(i+1)]:[key];
    return keys.flatMap(k=>[queue.doc(hash(ig+':'+k)),history.doc(hash(ig+':notice:'+k))]);
  });
  if((await tx.getAll(...refs)).some(d=>d.exists&&d.data().status!=='cancelled'))throw Error('Existing queue or publishing history protects these slides');
}
tx.update(ref,{renderTemplateSnapshot:null,renderParts:[],renderStatus:'pending',renderError:'',renderLease:'',renderLeaseUntil:0,renderDisposition:'active',composeVersion:'',composeDrafts:[],approvals:{},transfers:{},approvalRevision:(r.approvalRevision||0)+1});}else if(action==='restore'){if(r.renderDisposition==='published')throw Error('Published record cannot be restored');tx.update(ref,{renderDisposition:'active'});}else{if(r.renderDisposition==='published'&&action!=='published')throw Error('Published record is protected');tx.update(ref,{renderDisposition:action==='archive'?'archived':'published',dispositionAt:Date.now()});}});}

const cfg=async()=>({enabled:false,...(await settings().get()).data()});
export async function configureRender(enabled){if(typeof enabled!=='boolean')throw Error('Invalid setting');await settings().set({enabled});}
function wrap(ctx,text,width){const lines=[];let line='';for(const word of String(text).replace(/\s+/g,' ').trim().split(' ')){for(const piece of (ctx.measureText(word).width>width?Array.from(word):[word])){const next=line+(line&&piece===word?' ':'')+piece;if(ctx.measureText(next).width>width&&line){lines.push(line);line=piece;}else line=next;}}if(line)lines.push(line);return lines;}
function base(dark=false){const c=createCanvas(W,H),x=c.getContext('2d');x.fillStyle=dark?'#0f172a':'#ffffff';x.fillRect(0,0,W,H);x.fillStyle='#047857';x.fillRect(0,0,W,120);x.fillRect(0,H-80,W,80);x.fillStyle='#fff';x.font='bold 48px OnlibrySans';x.drawImage(logo,40,20,80,80);x.fillText('ONLIBRY',145,78);x.font='30px OnlibrySans';x.fillText('onlibry.in  •  @onlibry.in',60,H-28);return {c,x};}
function draw(x,text,y,size=38,color='#0f172a',bold=false){x.font=`${bold?'bold ':''}${size}px OnlibrySans`;x.fillStyle=color;for(const line of wrap(x,text,960)){if(y>1190)throw Error('Slide text overflow; manual rendering required');x.fillText(line,60,y);y+=size*1.35;}return y;}
function cover(r){const {c,x}=base(true);let y=draw(x,r.kind==='exam'?'UNIVERSITY NOTIFICATION':'EDUCATIONAL UPDATE',210,32,'#6ee7b7',true);y=draw(x,r.title,y+75,52,'#ffffff',true);for(const t of [r.university,r.courses,r.semester,r.published&&`Published: ${r.published.slice(0,10)}`].filter(Boolean))y=draw(x,t,y+30,32,'#cbd5e1');draw(x,'Swipe to know more →',1160,32,'#6ee7b7');return c;}
function follow(){const {c,x}=base(true);let y=draw(x,'Read the full article on Onlibry',260,60,'#fff',true);for(const t of ['Link in the description','Visit Onlibry.in','Follow @onlibry.in','Educational Updates','University Updates','Educational Resources'])y=draw(x,t,y+55,40,'#6ee7b7');return c;}
async function currentAffairsSlides(r,pack,onRecipe){const u=new URL(process.env.CAX_WORKER_URL);if(u.protocol!=='https:')throw Error('Invalid current affairs feed');const endpoint=new URL('/public',u);endpoint.searchParams.set('slug',r.slug);const response=await fetch(endpoint,{signal:AbortSignal.timeout(20000)});if(!response.ok)throw Error('Current affairs unavailable');const payload=await response.json();const a=Array.isArray(payload)?payload.find(row=>String(row.id)===r.identity&&row.slug===r.slug):payload;if(!a||String(a.id)!==r.identity||a.slug!==r.slug)throw Error('Article no longer published');if(pack){
  const sections=richCurrentAffairsSections(a);
  let sources=a.images;
  if(typeof sources==='string')try{sources=JSON.parse(sources);}catch{sources=[];}
  const pib=(Array.isArray(sources)?sources:[]).map(templateImageUrl).find(Boolean)||'';
  const thumbnail=templateImageUrl(a.image);
  return renderTemplate(pack,{...r,title:a.title,description:a.description,source:a.source||'PIB',article_image:thumbnail||pib,
    article_featured_image:thumbnail,article_thumbnail:thumbnail,article_original_image:pib,pib_image:pib},{richSections:sections,logo,onRecipe});
}const slides=[];function slide(label,heading,body){const {c,x}=base(true);let y=draw(x,label,210,32,'#6ee7b7',true);y=draw(x,heading,y+65,48,'#fff',true);if(body)y=draw(x,body,y+55,36,'#e2e8f0');draw(x,'Source: PIB',1160,28,'#6ee7b7');slides.push(c);}slide('CURRENT AFFAIRS',a.title,'');const blocks=String(a.body).split(/\n(?=## )/).map(b=>b.replace(/[#*`]/g,'').trim()).filter(Boolean);for(const b of blocks.slice(0,4)){const lines=b.split('\n');const heading=lines.length>1?lines.shift():'Key facts';const body=lines.join(' ').trim()||b;const words=body.split(/\s+/);let chunk='';for(const word of words){if((chunk+' '+word).length>340)break;chunk+=(chunk?' ':'')+word;}if(chunk)slide('EXAM REVISION',heading.slice(0,100),chunk+(chunk.length<body.length?' …':''));}slide('PRACTICE TEST','Read the full article','Visit Onlibry.in for the complete explanation and MCQs.');return slides;}
async function blogSlides(r,pack,onRecipe){const u=new URL(process.env.VITE_BLOG_API_URL);if(u.protocol!=='https:')throw Error('Invalid blog API');const response=await fetch(new URL('/api/post/'+encodeURIComponent(r.slug),u),{signal:AbortSignal.timeout(20000)});const j=await response.json();if(!response.ok||!j.success||!j.post?.content)throw Error('Blog unavailable');if(pack){
  const post=j.post;
  const $=load(post.content);
  $('script,style').remove();
  const sections=richArticleSections(post.content);
  const featured=[post.coverImage,post.featuredImage,post.cover_image,post.meta?.ogImage,post.og_image].map(templateImageUrl).find(Boolean)||'';
  const original=$('img[src]').toArray().map(item=>templateImageUrl($(item).attr('src'))).find(Boolean)||'';
  return renderTemplate(pack,{...r,...post,kind:'blog',title:post.title||r.title,description:post.description||post.excerpt,article_image:featured||original,article_featured_image:featured,article_thumbnail:templateImageUrl(post.meta?.ogImage||post.og_image),article_original_image:original, organization:post.organization,vacancies:post.vacancies,last_date:post.last_date},{richSections:sections,logo,onRecipe});
}
throw Error('No blog template is available');}
async function pdfSlides(r,offset,limit=8){setupPdfCanvas();const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');pdfjs.GlobalWorkerOptions.workerSrc=pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')).href;const bytes=r.renderOverride?.mode==='upload'?await documentBufferPdf(await readOverride(r)):await fetchDocumentPdf(r.renderOverride?.url||r.url);const doc=await pdfjs.getDocument({data:new Uint8Array(bytes),CanvasFactory:PdfCanvasFactory,standardFontDataUrl:require.resolve("pdfjs-dist/package.json").replace(/package.json$/,"")+"standard_fonts/",cMapUrl:require.resolve("pdfjs-dist/package.json").replace(/package.json$/,"")+"cmaps/",cMapPacked:true,wasmUrl:require.resolve("pdfjs-dist/package.json").replace(/package.json$/,"")+"wasm/",isEvalSupported:false,disableFontFace:true,useSystemFonts:true}).promise;try{if(doc.numPages>60)throw Error('PDF exceeds 60 pages');const slides=[];for(let i=offset+1;i<=Math.min(offset+limit,doc.numPages);i++){const p=await doc.getPage(i);const v=p.getViewport({scale:1});const scale=Math.min(2060/v.width,2600/v.height);const viewport=p.getViewport({scale});const c=createCanvas(2160,2700),x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,2160,2700);await p.render({canvasContext:x,viewport,transform:[1,0,0,1,(2160-viewport.width)/2,(2700-viewport.height)/2]}).promise;slides.push(c);p.cleanup();}return {slides,total:doc.numPages};}finally{await doc.destroy();}}
export async function uploadSlide(c,id,part,i){const cloud=process.env.VITE_CLOUDINARY_CLOUD_NAME||'djnwoi3hk';if(!/^[\w-]+$/.test(cloud))throw Error('Invalid cloud');const fd=new FormData();fd.append('file',new Blob([Buffer.isBuffer(c)?c:c.toBuffer('image/jpeg',92)],{type:'image/jpeg'}),'slide.jpg');fd.append('upload_preset','onlibry_blog');fd.append('folder','onlibry-instagram');const res=await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`,{method:'POST',body:fd,signal:AbortSignal.timeout(20000)});const j=await res.json();if(!res.ok||!j.secure_url||new URL(j.secure_url).hostname!=='res.cloudinary.com')throw Error('Cloudinary upload failed');return j.secure_url;}
export async function renumberCarousel(entries) {
  return Promise.all(entries.map(async (entry,index)=>{
    const recipe=entry.recipe,number=index+1,total=entries.length;
    if(!recipe||(!recipe.changes.number||recipe.number===number)&&(!recipe.changes.total||recipe.total===total))return entry;
    const updated={...recipe,number,total};
    const url=await uploadSlide(await renderSavedSlide(updated,number,total,logo));
    return {url,recipe:updated};
  }));
}
export async function renderPage(cursor = null) {
  const pageSize = 25;
  let query = db().where('status', '==', 'detected')
    .orderBy('detectedAt', 'desc')
    .orderBy('__name__', 'desc');
  if (cursor) query = query.startAfter(cursor.detectedAt, cursor.id);
  const snapshot = await query.limit(pageSize + 1).get();
  const docs = snapshot.docs.slice(0, pageSize);
  const last = docs.at(-1);
  return {
    ...(!cursor ? {
      environment: process.env.VERCEL_ENV === 'production' ? 'Production' : 'Preview',
      config: await cfg()
    } : {}),
    items: docs.map(doc => ({ ...doc.data(), id: doc.id })),
    nextCursor: snapshot.size > pageSize
      ? { detectedAt: last.get('detectedAt'), id: last.id }
      : null
  };
}

export async function renderOverview(){const rows=await db().where('status','==','detected').limit(200).get();return {environment:process.env.VERCEL_ENV==='production'?'Production':'Preview',config:await cfg(),items:rows.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>b.detectedAt-a.detectedAt)};}
export async function renderOne(id,manual=false){if(!manual&&!(await cfg()).enabled)return {skipped:true};const skipCurrent=!manual&&await combinedMode();if(!id){const rows=await db().where('status','==','detected').limit(200).get();id=rows.docs.find(d=>{const r=d.data();return !r.deletionRequested&&!['archived','published'].includes(r.renderDisposition)&&!['rendered','failed'].includes(r.renderStatus)&&(r.renderLeaseUntil||0)<Date.now()&&!r.combined&&!(skipCurrent&&isCurrentAffairs(r));})?.id;if(!id)return {idle:true};}if(!/^[a-f0-9]{64}$/.test(id))throw Error('Invalid record');const ref=db().doc(id),lease=randomUUID();const r=await firestore.runTransaction(async tx=>{const d=(await tx.get(ref)).data();if(!d||d.deletionRequested||d.status!=='detected'||['archived','published'].includes(d.renderDisposition)||d.renderStatus==='rendered'||(d.renderLeaseUntil||0)>Date.now())return null;tx.update(ref,{renderStatus:'rendering',renderLease:lease,renderLeaseUntil:Date.now()+600000});return {...d,id};});if(!r)return {skipped:true};const urls=[];try{const part=(r.renderParts||[]).length;
const pack=part?r.renderTemplateSnapshot:await selectTemplate(r.kind,r.id);if(!pack)throw Error('No carousel template is available');
const recipes=[],onRecipe=recipe=>recipes.push(recipe);
const capacity=contentSlideCapacity(pack),limit=Math.max(1,capacity),offset=part*limit;let slides,total,images,complete;if(r.kind==='exam'){({slides,total}=capacity?await pdfSlides(r,offset,limit):{slides:[],total:0});if(capacity&&!slides.length)throw Error('No slides');const f={university:r.university,label:r.type||'Exam Notification',course:[r.courses,r.semester].filter(Boolean).join(' / '),title:r.title,session:r.title?.match(/\b20\d{2}\s*[-–/]\s*20\d{2}\b/)?.[0]||r.examPeriod||''};if(pack)images=await renderTemplate(pack,{...r,description:[r.university,r.courses,r.semester].filter(Boolean).join(' � ')},{pages:slides,logo,onRecipe});else throw Error('No carousel template is available');complete=offset+slides.length>=total;}else{if(part)throw Error('Reset old carousel before using the template renderer');images=await (r.kind==='currentaffairs'?currentAffairsSlides(r,pack,onRecipe):blogSlides(r,pack,onRecipe));total=images.length;complete=true;}for(const [i,c] of images.entries()){
  const current=(await ref.get()).data();
  if(current?.renderLease!==lease||current.deletionRequested)throw Error('Rendering stopped for deletion');
  urls.push(await uploadSlide(c,id,part,i));
}const parts=[...(r.renderParts||[]),urls];await firestore.runTransaction(async tx=>{const current=(await tx.get(ref)).data();if(current?.renderLease!==lease||current.deletionRequested)throw Error('Rendering stopped');tx.set(ref.collection('carouselRecipes').doc(String(part)),{entries:urls.map((url,i)=>({url,recipe:recipes[i]||null}))});tx.update(ref,{renderTemplateSnapshot:complete?null:pack||null,renderParts:parts,renderStatus:complete?'rendered':'pending',renderLeaseUntil:0,renderError:'',renderedAt:Date.now()});});return {id,complete,part:part+1,total};}catch(e){await firestore.runTransaction(async tx=>{if((await tx.get(ref)).data()?.renderLease===lease)tx.update(ref,{renderStatus:'failed',renderLeaseUntil:0,renderError:String(e.message).slice(0,300),abortedRenderUrls:FieldValue.arrayUnion(...urls)});});throw e;}}

const UPLOAD_LIMIT=  2500000;
async function readOverride(r){const ref=db().doc(r.id).collection('sourceOverride');const n=r.renderOverride.chunks;if(!Number.isInteger(n)||n<1||n>5)throw Error('Invalid replacement upload');const rows=await firestore.getAll(...Array.from({length:n},(_,i)=>ref.doc(String(i))));const bytes=Buffer.concat(rows.map(d=>{if(!d.exists||!Buffer.isBuffer(d.data().bytes))throw Error('Replacement upload missing');return d.data().bytes;}));if(bytes.length!==r.renderOverride.size||createHash('sha256').update(bytes).digest('hex')!==r.renderOverride.hash)throw Error('Replacement upload integrity check failed');return bytes;}
export async function overrideRender(b,uid){
 if(!/^[a-f0-9]{64}$/.test(b.id||'')||!['link','drive','upload','remove'].includes(b.mode))throw Error('Invalid replacement request');
 let override=null,bytes=null;
 if(b.mode==='upload'){if(typeof b.base64!=='string'||b.base64.length>Math.ceil(UPLOAD_LIMIT/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(b.base64))throw Error('Upload exceeds 2.5 MB or is invalid');bytes=Buffer.from(b.base64,'base64');if(!bytes.length||bytes.length>UPLOAD_LIMIT||!(/\.(pdf|docx|zip|jpe?g|png|webp)$/i.test(b.name||'')))throw Error('Choose PDF, DOCX, ZIP, JPG, PNG or WEBP up to 2.5 MB');if(!bytes.subarray(0,1024).includes(Buffer.from('%PDF-'))&&!bytes.subarray(0,4).equals(Buffer.from('504b0304','hex'))&&!imageKind(bytes))throw Error('Unsupported document signature');override={mode:'upload',name:String(b.name).slice(0,200),size:bytes.length,chunks:Math.ceil(bytes.length/600000),hash:createHash('sha256').update(bytes).digest('hex')};}
 else if(b.mode!=='remove'){if(typeof b.url!=='string'||b.url.length>2048)throw Error('Invalid URL');const u=new URL(b.url);if(!['https:','http:'].includes(u.protocol)||u.username||u.password)throw Error('Invalid document URL');if(b.mode==='drive'&&!['drive.google.com','drive.usercontent.google.com'].includes(u.hostname))throw Error('Use a Google Drive file link');override={mode:b.mode,url:u.href};}
 const ref=db().doc(b.id);return firestore.runTransaction(async tx=>{const r=(await tx.get(ref)).data();if(!r||r.kind!=='exam'||r.status!=='detected'||['archived','published'].includes(r.renderDisposition)||r.renderStatus==='rendered'||(r.renderLeaseUntil||0)>Date.now())throw Error('Only unrendered active exam notices can be replaced');const ig=process.env.INSTAGRAM_USER_ID;if(!/^\d{5,30}$/.test(ig||''))throw Error('Instagram ID missing');const q=firestore.collection(process.env.VERCEL_ENV==='production'?'instagramSchedule':'instagramSchedulePreview');const h=firestore.collection('instagramJobs');const hash=s=>createHash('sha256').update(s).digest('hex');const refs=[];for(let i=1;i<=8;i++){const k=r.identity+':'+i;refs.push(q.doc(hash(ig+':'+k)),h.doc(hash(ig+':notice:'+k)));}if((await tx.getAll(...refs)).some(d=>d.exists))throw Error('Existing queue or publishing history protects this notice');const chunks=ref.collection('sourceOverride');for(let i=0;i<5;i++){if(bytes&&i<override.chunks)tx.set(chunks.doc(String(i)),{bytes:bytes.subarray(i*600000,(i+1)*600000)});else tx.delete(chunks.doc(String(i)));}tx.update(ref,{renderOverride:override,renderOverrideBy:uid,renderOverrideAt:Date.now(),renderTemplateSnapshot:null,renderParts:[],renderStatus:'pending',renderError:'',renderLease:'',renderLeaseUntil:0,renderedAt:0,composeVersion:'',composeDrafts:[],approvals:{},approvalRevision:(r.approvalRevision||0)+1});return {saved:true};});}

export async function manualTemplateRender(body) {
  const {id,title,content='',description=''}=body;
  if (typeof title!=='string'||!title.trim()||title.length>500||typeof content!=='string'||content.length>3680||typeof description!=='string'||description.length>500) throw Error('Enter a title and valid carousel text');
  const key=randomUUID();
  const pack=await selectTemplate('manual',key,id);
  if (!pack) throw Error('Select a template');
  const slides=await renderTemplate(pack,{kind:'manual',title,description},{sections:articleSections([{heading:'Key Highlights',content}]),logo});
  const urls=[];
  for (const [i,slide] of slides.entries()) urls.push(await uploadSlide(slide,key,0,i));
  return urls;
}
