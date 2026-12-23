import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { parse } from '@babel/parser';
import { brandingDefaults, normalizeDesign, placeholders, starters } from '../../../src/services/pdfBrandingDesign.js';
import { embedPdfTemplate } from '../../../src/services/embedPdfTemplate.js';
import { roles, stock, categories, variables, paintSlide, WIDTH, HEIGHT } from '../../../lib/instagram-template.js';
import { contentSections, contentSlideCapacity, fixedSectionSettings, layerFields, carouselPlan, slideForEntry } from '../../../lib/instagram-section-plan.js';
import { BANNER_TEMPLATES, getBannerTemplate } from '../../../src/utils/bannerTemplates.js';
import { parseExamFile, prepareFullExamImport, generateSampleCsvTemplate } from '../../../src/utils/examImportParser.js';
import { validateExamDraft } from '../../../examenginex/trusted-import.js';
import { parseCollectionImport } from '../../../src/services/fileCollectionsImport.js';
import { defaults } from '../../../algorithmx/rank.js';
import { PLACEMENTS, DEFAULT_CONFIG } from '../../../src/adsmanagerx/config.js';

const root='docs/manuals', proof='docs/manuals/screenshots', dir='docs/manuals/examples';
const logo=fs.readFileSync('src/assets/logo.png');
const logoImage=await loadImage(logo);
const source=fs.readFileSync('lib/instagram-template-store.js','utf8');
const tree=parse(source,{sourceType:'module'});
const declarations=tree.program.body.filter(node=>node.type==='FunctionDeclaration'&&node.id.name==='validate'||
  node.type==='VariableDeclaration'&&node.declarations.some(value=>['color','str','number'].includes(value.id.name)));
const validate=new Function('contentSections','contentSlideCapacity','fixedSectionSettings','layerFields','roles',
  declarations.map(node=>source.slice(node.start,node.end)).join('\n')+'\nreturn validate;')(contentSections,contentSlideCapacity,fixedSectionSettings,layerFields,roles);
const results=[];
const write=(name,payload)=>fs.writeFileSync(path.join(dir,name+'.json'),JSON.stringify(payload,null,2)+'\n');
const sample=await PDFDocument.create();
const font=await sample.embedFont(StandardFonts.Helvetica);
sample.addPage([432,525]).drawText('Sample study notes - local fixture',{x:35,y:365,font,size:20});
sample.getPage(0).drawText('Unit 1: Read the question and check the answer key.',{x:35,y:324,font,size:13});
sample.addPage([560,360]).drawText('Sample continued - landscape',{x:35,y:275,font,size:20});
const samplePdf=await sample.save();
const { execFileSync }=await import('node:child_process');
const staging=path.join(root,'source','template-preview.tmp.pdf');
const pdfExamples=[
  ['minimal-professional',{...starters.minimal.design},['headerColor','headerTextColor','footerColor','footerTextColor','headerBorder','footerBorder','headerLogo','contentSpacing']],
  ['onlibry-header-footer',starters.classic.design,['placement','headerText','footerText','pageFormat']],
  ['logo-and-numbering',{...brandingDefaults,footerLogo:true,pageFormat:'Page {page} of {pages}'},['footerLogo','pageFormat']],
  ['watermark',{...brandingDefaults,watermarkEnabled:true,watermarkText:'ONLIBRY STUDY COPY'},['watermarkEnabled','watermarkText','watermarkColor','watermarkOpacity']],
  ['previous-year-paper',starters.exam.design,['headerText','headerColor','headerSize','headerHeight','footerText','pageFormat']],
  ['study-notes',{...starters.emerald.design,placement:'outside'},['placement','headerGradient','headerGradientColor','leftStrip','rightStrip']],
  ['premium-education',starters.royal.design,['headerColor','footerColor','headerTextColor','footerTextColor','headerFont','footerFont','pageBorder','pageBorderColor','pageBorderWidth','leftStrip','rightStrip','leftStripColor','rightStripColor']],
  ['university-material',starters.academic.design,['headerColor','footerColor','footerTextColor','headerFont','pageBorder']],
  ['feature-rich',{...starters.emerald.design,footerLogo:true,pageBorder:true,watermarkEnabled:true,leftStripGradient:true,footerGradient:true,footerBorder:true,headerBorder:true},null]
];
for(const [key,design,display] of pdfExamples){
  const id='pdf-'+key;
  const json=display?Object.fromEntries([...new Set([...display,'headerWeight','footerWeight'])].map(key=>[key,design[key]])):normalizeDesign(design);
  write(id,json);
  const loaded=JSON.parse(fs.readFileSync(path.join(dir,id+'.json')));
  assert.deepEqual(normalizeDesign(loaded),normalizeDesign(design));
  const bytes=await embedPdfTemplate(samplePdf,{template:{id,design:loaded},title:'Onlibry study notes',loadLogo:()=>logo});
  assert.equal((await PDFDocument.load(bytes)).getPageCount(),2);
  fs.writeFileSync(staging,bytes);
  execFileSync('pdftoppm',['-q','-f','1','-l','1','-r','110','-png','-singlefile',staging,path.join(proof,id)]);
  results.push({id,system:'PDF branding',rendered:true,importable:false,note:'normalizeDesign aur embedPdfTemplate, 2-page source. Studio UI mein properties apply karein.'});
}
fs.unlinkSync(staging);

const theme=[
 ['single-education','#e5f2ff','Study tip: Spaced practice','cover',{cover:false,closing:false},1],
 ['recruitment','#e8f2ff','Public recruitment notice','cover'],
 ['current-affairs','#e2f7f0','Water conservation update','content'],
 ['exam-announcement','#f0ebff','Mock test calendar','cover'],
 ['educational-info','#fff1e3','How to read a syllabus','cover'],
 ['multi-slide','#e7f0ff','A guide to study plans','content'],
 ['cover-slide','#ebf5ff','MBA revision checklist','cover'],
 ['content-slide','#f2f0ff','Unit-wise revision','content'],
 ['final-slide','#e6f8f0','What to revise next','closing'],
 ['feature-rich','#e1f0fb','Business fundamentals','content']
];
const data={category:'Education',date:'9 Dec 2026',source:'Fixture',vacancies:'12',last_date:'31 Dec 2026',organization:'Sample university',title:'',description:'Practice a small set of questions, then review the ones you got wrong.',heading:'Key Highlights',content:'Group chapters by unit. Save difficult questions separately. Make a short revision plan.',website:'Onlibry.in',logo:'fixture-logo',slide_number:2,total_slides:3,qr_code:''};
for(const [key,background,title,role,layout,maxSlides] of theme){
  const id='instagram-'+key;
  const base={background,layers:[
    {type:'shape',label:'Accent',x:0,y:0,w:1080,h:26,color:'#12498a'},
    {type:'text',label:'Headline',x:82,y:200,w:912,h:260,size:76,color:'#102f54',value:'{{title}}',bold:true},
    {type:'text',label:'Body',x:82,y:520,w:912,h:570,size:52,color:'#183954',value:'{{content}}'},
    {type:'text',label:'Footer',x:82,y:1230,w:912,h:65,size:32,color:'#12498a',value:'{{website}} | {{slide_number}} / {{total_slides}}'}
  ]};
  const slides=Object.fromEntries(roles.map(key=>[key,{...base,layers:key===role?structuredClone(base.layers):[]}]));
  if(key==='single-education'){
    slides.content=slides.cover;
    slides.cover={...base,layers:[]};
  }
  if(key==='multi-slide'){
    for(const [type,body] of [['cover','{{description}}'],['content','{{content}}'],['closing','Keep reading at {{website}}']]){
      slides[type]=structuredClone(base); slides[type].layers[2].value=body;
    }
  }
  const pack={name:title,maxSlides:maxSlides||10,slides};
  if(layout)pack.layout=layout;
  if(key==='feature-rich') {
    pack.layout={cover:true,closing:true};
    pack.sections={'key-highlights':true,faqs:false};
    pack.visibility={footer:true,article_image:true};
    pack.slides['section:key-highlights']={...structuredClone(base),gradient:'#d0e9f7'};
    pack.slides['section:key-highlights'].layers.push({type:'image',label:'Onlibry logo',x:735,y:680,w:220,h:220,color:'#ffffff',value:'{{logo}}',fallback:'',fit:'contain',opacity:0.85,radius:18,rotation:6,locked:true});
  }
  write(id,pack);
  const checked=validate(JSON.parse(fs.readFileSync(path.join(dir,id+'.json'))));
  const which=key==='single-education'?'content':key==='feature-rich'?'section:key-highlights':role;
  const canvas=createCanvas(WIDTH,HEIGHT);
  await paintSlide(canvas.getContext('2d'),checked.slides[which],{...data,title},async()=>logoImage,true);
  fs.writeFileSync(path.join(proof,id+'.png'),canvas.toBuffer('image/png'));
  if(key==='multi-slide'){
    const plan=carouselPlan(checked,[{heading:'Step 1',sectionId:'key-highlights',content:data.content}],[],data);
    assert.equal(plan.length,3);
    for(const [index,item] of plan.entries()){
      const panel=createCanvas(WIDTH,HEIGHT);
      await paintSlide(panel.getContext('2d'),slideForEntry(checked,item),{...data,title,slide_number:index+1,total_slides:plan.length},async()=>logoImage,true);
      fs.writeFileSync(path.join(proof,`${id}-${index+1}.png`),panel.toBuffer('image/png'));
    }
  }
  results.push({id,system:'TemplateStudioX',rendered:true,importable:true,note:'Template store validator aur actual paintSlide renderer strict mode.'});
}

const quiz={title:'Sample arithmetic quiz',kind:'quiz',questions:[{text:'What is 2 + 2?',options:[{id:'1',text:'3'},{id:'2',text:'4'},{id:'3',text:'5'},{id:'4',text:'6'}],answer:'B',explanation:'2 + 2 = 4.'}]};
write('exam-import',quiz);
const parsed=await parseExamFile(new File([JSON.stringify(quiz)],'sample.json'),{kind:'quiz'});
assert.equal(parsed.draft.questions[0].correctOptionId,'2');
results.push({id:'exam-import',system:'ExamEngineX input',rendered:false,importable:true,note:'parseExamFile accepted one question. Use Import, then review the mapped answer.'});
const fullExam=fs.readFileSync(path.join(dir,'exam-full-draft.json'),'utf8');
const importedExam=prepareFullExamImport(await parseExamFile(new File([fullExam],'exam-full-draft.json')),'manual-exam');
assert.deepEqual(validateExamDraft(importedExam.draft).errors,[]);
assert.deepEqual(importedExam.draft.scheme.sections.map(section=>section.id),['general','management']);
results.push({id:'exam-full-draft',system:'ExamEngineX full draft',rendered:false,importable:true,note:'Choose Import Exam JSON in Create New Exam. The sample fills two sections, answer keys, passages, explanations and section marking in the editor.'});
fs.writeFileSync(path.join(dir,'exam-sample.csv'),generateSampleCsvTemplate());
const collections=[{name:'Fixture BTech Mathematics',slug:'fixture-btech-mathematics',mode:'dynamic',include_tags:'BTech, Mathematics',match_mode:'all',published:false}];
write('collections-import',collections);
const checked=await parseCollectionImport(JSON.stringify(collections));
assert.equal(checked.length,1);
results.push({id:'collections-import',system:'FileCollectionsX input',rendered:false,importable:true,note:'parseCollectionImport accepted one draft row. Live catalog matching needs real tags.'});
assert.equal(getBannerTemplate('template:blue').label,'Ocean');
write('home-banner-record',{title:'University Study Material',image_url:'template:blue'});
results.push({id:'home-banner-record',system:'Home Editor storage reference',rendered:false,importable:false,note:'getBannerTemplate resolved Ocean. UI mein gradient select karein.'});
fs.writeFileSync(path.join(root,'source','template-metadata.json'),JSON.stringify({
 brandingDefaults,placeholders,starters:Object.entries(starters).map(([id,row])=>({id,name:row.name})),
 roles,variables:[...new Set([...variables,'heading'])],categories,stock:stock.map(({id,name})=>({id,name})),contentSections,layerFields,
 banners:BANNER_TEMPLATES.map(({key,label})=>({key,label})),defaults,ads:{placements:PLACEMENTS,config:DEFAULT_CONFIG},results
},null,2));
console.log(results.map(x=>x.id+' '+(x.rendered?'renderer verified':'parser/reference verified')).join('\n'));
