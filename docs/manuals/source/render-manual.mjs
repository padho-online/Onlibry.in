import fs from 'node:fs';
import { marked } from 'marked';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { adminTabs } from '../../../src/pages/admin/adminNavigation.js';

export function createManual({ assetUrl = path => pathToFileURL(path).href, web = false, revision } = {}) {
  const root=fileURLToPath(new URL('../',import.meta.url)), source=resolve(root,'source');
  const get=file=>fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'');
  const read=file=>JSON.parse(get(resolve(source,file)));
  const inventory=read('control-inventory.json'), meta=read('template-metadata.json'), shots=read('screenshot-evidence.json');
  revision ||= read('verification-counts.json').revision;
  const esc=value=>String(value??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
  function md(text) {
    const html = marked.parse(text);
    if (!web) return html;
    return html.replaceAll('<table>', '<div class="manual-table"><table>')
      .replaceAll('</table>', '</table></div>');
  }
  const tag=(id,text)=>'<a href="#'+id+'">'+esc(text)+'</a>';
  const code=value=>'<code>'+esc(value)+'</code>';
  const id=(text)=>String(text).toLowerCase().replaceAll(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  const table=(heads,rows)=>(web ? '<div class="manual-table">' : '')+'<table><thead><tr>'+heads.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+
   rows.map(row=>'<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table>'+(web ? '</div>' : '');
  const labels=(rows)=>[...new Set(rows.map(x=>x.label))];
  const filter=(items,types)=>items.filter(item=>types.includes(item.type));
  const human=x=>x.replace(/([a-z])([A-Z])/g,'$1 $2').replaceAll('_',' ');
  const titleCase=x=>human(x).replace(/^./,v=>v.toUpperCase());
  const bool = v=>typeof v==='boolean' ? (v?'ON':'OFF') : Array.isArray(v)?v.join(', ') : String(v??'');
  const inputs=['input','textarea','Input','Textarea','Field','Control','PdfTemplatePicker','IconPicker'];
  const buttons=['button','Button'];
  const toggles=['toggle','Toggle','Check'];
  const selects=['select','Select'];
  const links=['Link'];
  const headings=['h1','h2','h3','h4','summary','Section','Panel','BandControls'];
  const visibleTypes=[...inputs,...buttons,...toggles,...selects,...links];
  const dynamic=(label,type,rule='',hint='')=>({type,label,line:0,fields:{label,rule,hint},options:[]});
  const counts={modules:0,pages:0,adminPages:0,subsections:0,tabs:0,controls:0,settings:0,templates:3,properties:0,variables:0,elementTypes:3,structures:0,examples:0,validated:0,rendered:0,screenshots:0,automation:9,troubleshooting:9};
  const routes=new Set();
  const chapterList=[];
  const allSettings=[];
  const chapters=get(resolve(source,'handbook.md')).replace(/\r\n/g,'\n').split(/^# /m).filter(Boolean).map(raw=>{
   const [name,reference,...lines]=raw.trim().split('\n');
   const [,componentText,routeText,screenshotText]=reference.split('|');
   const parts=componentText?componentText.split(','):[];
   return {name,parts,routes:routeText?routeText.split(','):[],screenshots:screenshotText?screenshotText.split(','):[],text:lines.join('\n')};
  });
  const dynamicByComponent={
   AdminDashboard:adminTabs.map(({name,path})=>dynamic(name,'Link',path,'Module route kholta hai.')),
   CurrentAffairsX:['active','discovered','published','skipped','automation','logs','editions','Refresh','Save draft','Restore','Regenerate','Close','Generate','Ignore','Retry','Edit','Refresh image','Delete permanently','Approve','Publish','Schedule','Unpublish','Previous','Next','Discover releases','Save model','Save limit'].map(label=>dynamic(label,'button','','')),
   PostCentricX:['Automatic content detection','University notices','Published blogs','Published current affairs','Automatic rendering','Automatic composition','Automatic approval','Automatic queue transfer','Instagram publishing','Facebook publishing'].map(label=>dynamic(label,'toggle','','Save settings chosen state applies.')),
   AdsManagerX:meta.ads.placements.map(key=>dynamic(key.replaceAll('_',' '),'toggle','Default '+bool(meta.ads.config.placements[key]),'Is surface ki placement eligibility.')),
   AlgorithmX:[...Object.entries(meta.defaults.weights).map(([k,v])=>dynamic(k,'input','0–100; default '+v,'Rank signal ka relative weight.')),...Object.entries(meta.defaults.activity).map(([k,v])=>dynamic(k.replaceAll('_',' '),'input','-20–100; default '+v,'Is activity ka recommendation influence.'))],
   PdfBrandingPage:Object.entries(meta.brandingDefaults).map(([key,value])=>dynamic(titleCase(key),typeof value==='boolean'?'toggle':'input','Default '+bool(value),'Studio design property. JSON dictionary mein '+key+' dekhein.')),
   TemplateStudioX:meta.contentSections.map(x=>dynamic(x.label,'toggle','Default ON unless explicitly disabled','Template section visibility.')),
   SubscriptionManager:[...fs.readFileSync('src/pages/admin/SubscriptionManager.jsx','utf8').matchAll(/\{ id: '[^']+', label: '([^']+)', icon:/g)].map(m=>dynamic(m[1],'button','Tab','SubscriptionX subworkspace opens.')),
   ExamEngineX:['Exams','Create New Exam','Exam editor','Advanced question tools','Test an attempt','Google Sheet','PDF using AI','Excel or CSV'].map(name=>dynamic(name,'button','Tab or import selector','Selects the exam workspace or import mode.'))
  };
  function dedupe(rows){
   return [...new Map(rows.map(row=>[row.type+'|'+row.label,row])).values()];
  }
  function guidance(row){
   const label=row.label, l=label.toLowerCase();
   if(row.fields?.hint)return row.fields.hint;
   if(/delete|purge|clear editor|permanent/.test(l))return 'Target and dependencies verify karein. Confirm hone par records remove ho sakte hain. Recovery ke liye existing backup ya owner support check karein.';
   if(/unpublish|archive|revoke|disable|cancel job/.test(l))return 'Current visibility, access ya pending job state change hota hai. Exact selection and dependencies review karein.';
   if(/publish|refund|grant|transfer approved/.test(l))return 'Authorized live action. Target, amount/scope/time and confirmation check karein. History se outcome reconcile karein.';
   if(/gemini|generat|scan|rebuild|refresh trends|render all|extract|retry/.test(l))return 'Reprocess ya retry request. Prior result and error first check karein. Selected operation compute ya AI quota use kar sakta hai.';
   if(/save|update|apply default|bulk update/.test(l))return 'Selected form settings/metadata apply karta hai. Changes and target check karein. Failed confirmation ki case mein existing state re-read karein.';
   if(/preview|details|view|inspect/.test(l))return 'Selected record ya render preview inspect karein. Output ko live result assume na karein.';
   if(/previous|older|next|newest|load more/.test(l))return 'Visible result page/window move karta hai. Filters retained in applicable view.';
   if(/cancel|close|back/.test(l))return 'Working screen ya dialog close/back. Unsaved edits lose ho sakte hain.';
   if(/import|upload|add |create |duplicate|new |export/.test(l))return 'Input ya output workflow open karta hai. File/format, intended scope, resulting state and possible resource use review karein.';
   if(/search|filter|from|through|account|query|sort/.test(l))return 'Narrow matching records. Set criterion then Apply/Search where present.';
   if(toggles.includes(row.type))return 'Selected setting/visibility ON ya OFF. Associated Save or immediate scope panel instructions follow karein.';
   if(selects.includes(row.type))return 'Dropdown values se scope, category, state ya configuration select karein.';
   if(inputs.includes(row.type))return 'Working setting value fill karein. Format and limits check karke related Save/Preview action use karein.';
   return 'Is view ka conditional action. Active record and action state check karein.';
  }
  function fields(row){
   const f=row.fields||{};
   return [f.rule,f.type&&(!['checkbox','button','submit'].includes(f.type))?f.type:'',f.name?'Key '+f.name:'',
    f.min!==undefined||f.max!==undefined?'Range '+(f.min??'—')+'–'+(f.max??'—'):'',
    f.maxLength?'Max '+f.maxLength+' characters':'',f.accept?'Types '+f.accept:'',f.required?'Required':'',f.readOnly?'Read-only':'',
    f.defaultValue?'Default '+f.defaultValue:'',row.options?.length?'Options '+row.options.join(' / '):'',row.confirm?'Confirmation '+row.confirm:''
   ].filter(Boolean).join(' · ');
  }
  function figure(name,caption){
   const path=resolve(root,'screenshots',name+'.png');
   if(!fs.existsSync(path))return '';
   counts.screenshots++;
   // PNG intrinsic dimensions reserve space before lazy images load or chapter links scroll.
   const png = web ? fs.readFileSync(path) : null;
   const size = png ? ' width="'+png.readUInt32BE(16)+'" height="'+png.readUInt32BE(20)+'" loading="lazy" decoding="async"' : '';
   return '<figure><img src="'+esc(assetUrl(path))+'"'+size+' alt="'+esc(caption)+'"><figcaption>'+esc(caption)+'</figcaption></figure>';
  }
  function mainChapter(c,i){
   const n=i+1, key='chapter-'+n;
   const all=c.parts.flatMap(name=>{
     const item=inventory[name];return [...(item?.controls||[]).map(row=>({...row,part:name})),...(dynamicByComponent[name]||[]).map(row=>({...row,part:name}))];
   });
   const direct=dedupe(filter(all,visibleTypes));
   const sub=dedupe(filter(all,headings));
   const settings=dedupe(filter(all,[...inputs,...toggles,...selects]));
   const mappings=c.parts.flatMap(name=>(inventory[name]?.mappings||[]).filter(x=>/tabs/i.test(x.key)));
   const tabCount=c.parts.includes('AdminDashboard')?adminTabs.length:
    c.parts.includes('SubscriptionManager')?dynamicByComponent.SubscriptionManager.length:
    c.parts.includes('ExamEngineX')?5:c.parts.includes('CurrentAffairsX')?7:c.parts.includes('HomeEditor')?5:
    mappings.reduce((a,m)=>a+(m.key==='tabs'&&c.parts.includes('AdminDashboard')?Math.floor(m.entries.length/3):Math.floor(m.entries.length/2)),0);
   if(c.parts.length)counts.modules++;
   c.routes.forEach(route=>routes.add(route));
   counts.subsections+=sub.length;counts.tabs+=tabCount;counts.controls+=direct.length;counts.settings+=settings.length;
   chapterList.push({n,key,name:c.name,parts:c.parts,routes:c.routes,subsections:sub.length,tabs:tabCount,controls:direct.length,settings:settings.length});
   settings.forEach(row=>allSettings.push({chapter:n,label:row.label,type:row.type,rule:fields(row),source:inventory[row.part]?.file||'',line:row.line,note:guidance(row)}));
   const diagram=c.parts.includes('PostCentricX')?'<div class="steps"><span>Detect</span> → <span>Render</span> → <span>Compose</span> → <span>Approve</span> → <span>Publish</span></div>':
   c.parts.includes('PdfBrandingPage')?'<div class="steps"><span>Original PDF</span> → <span>Preview</span> → <span>Embed</span> → <span>Validate</span> → <span>Upload</span></div>':'';
   const routeGuide=c.routes.length?'<p class="route">'+c.routes.map(route=>'<a href="'+(web?'':'https://onlibry.in')+esc(route.replace(':id','%3Aid'))+'">'+esc(route)+'</a>').join(' &nbsp; ')+'</p>':'';
   const numbers=c.parts.length?'<div class="metrics"><span>'+c.routes.length+' routes</span><span>'+sub.length+' sections/heads</span><span>'+tabCount+' declared tabs</span><span>'+direct.length+' control entries</span><span>'+settings.length+' field entries</span></div><p class="muted">Count method: unique control type + label per chapter, shared repeated rows collapsed. Conditional and mapped controls separate. Header/section totals include dialogs; tab count only declared static tab arrays.</p>':'';
   const photos=c.screenshots.map(name=>{
     const record=shots.find(entry=>entry.id===name);
     if(record?.markers)return figure('admin-'+name,'Local fixture. '+record.markers.map((x,i)=>(i+1)+' '+x).join(' · '));
     return '<p class="muted">Fixture '+esc(name)+' ka safe capture available nahi hai. Controls below source audit se verified hain.</p>';
   }).join('');
   return '<section class="chapter" id="'+key+'"><p class="eyebrow">PART I · ADMIN OPERATIONS</p><h1>'+n+'. '+esc(c.name)+'</h1>'+routeGuide+numbers+diagram+md(c.text)+photos+
   (c.parts.length?'<h2>Controls aur settings register</h2><p class="muted">Range/default sirf jahan source exposes or checked dictionary provides. Conditional controls ki availability saved data aur role par depend karti hai.</p>'+
   table(['Control / field','Type aur source line','Purpose aur options'],direct.map(row=>[esc(row.label),code(row.type)+'<br><small>'+esc(row.part)+(row.line?' L'+row.line:' mapped')+'</small>',
    esc(guidance(row))+(fields(row)?'<br><span class="field-detail">'+esc(fields(row))+'</span>':'')]))+
   '<h3>Sections and source files</h3><p>'+sub.map(row=>esc(row.label)).join(' · ')+'</p><p class="muted">'+c.parts.map(name=>code(inventory[name]?.file||name)).join(' ')+'</p>':'')+
   '<p class="muted">'+tag('contents','Contents')+' · '+tag('settings','Settings lookup')+' · '+tag('json-dictionary','Template schemas')+'</p></section>';
  }
  const instagramProps=[
   ['name','string','required, trimmed, nonempty ≤100','Pack display name.'],
   ['maxSlides','integer','required, 1–10','Total carousel ceiling. Cover aur closing bhi count hote hain.'],
   ['slides','object','required','All seven base role keys, optional section:<id> styles.'],
   ['slides.<role>','object','required for base roles','Each role has background and layers.'],
   ['background','hex colour','required, #RRGGBB','Canvas background colour.'],
   ['gradient','hex colour or empty','optional, default empty','Second diagonal colour.'],
   ['layers','array','required, 0–24 per role','Paint order. Later layers paint on top.'],
   ['type','enum','text, shape, image; required','Choose behaviour of this layer.'],
   ['label','string','required, ≤80 characters','Editor label; Footer visibility recognises footer-labelled elements.'],
   ['x','number','required, 0–1080 px','Horizontal position.'],
   ['y','number','required, 0–1350 px','Vertical position.'],
   ['w','number','required, 1–1080 px','Layer width. x + w should fit canvas for predictable preview.'],
   ['h','number','required, 1–1350 px','Layer height. y + h should fit canvas.'],
   ['color','hex colour','required, #RRGGBB','Shape fill or text colour. Keep contrast.'],
   ['rotation','number','optional, -360–360, default 0','Rotation in degrees about layer centre.'],
   ['value','string','optional, ≤1000 characters, default empty','Text or image URL/placeholder. Empty text skips unless fallback.'],
   ['fallback','string','optional, ≤400, default empty','Replacement value if primary empty or eligible article image fails.'],
   ['size','integer','optional, 12–200, default 40','Text font size in px. Strict render checks overflow.'],
   ['align','enum','left/center/right, default left','Text alignment.'],
   ['font','enum','sans-serif/serif, default sans-serif','Select a renderer-supported family.'],
   ['bold','boolean','default false','Text weight.'],
   ['hidden','boolean','default false','If true, skip painting layer.'],
   ['locked','boolean','default false','If true, editor drag locked.'],
   ['fit','enum','contain/cover/fill, default contain','Image fit. Fill may distort aspect ratio.'],
   ['opacity','number','image only, 0–1, default 1','Image transparency. 0 transparent, 1 opaque.'],
   ['radius','number','image only, 0–540, default 0','Corner radius; renderer also caps to half of dimensions.'],
   ['layout','object','optional','Controls cover and closing.'],
   ['cover','boolean','default true','Reserve and render a cover slot.'],
   ['closing','boolean','default true','Reserve and render a closing slot.'],
   ['sections','object','optional, recognized section IDs => boolean','Enable/disable source sections. Omitted usually visible.'],
   ['visibility','object','optional, recognized field => boolean','Suppress named content fields/layers.'],
   ['selection.mode','enum','global/category/rotation','Assignments settings object (separate from export pack).'],
   ['selection.global','string','stock/custom template ID or empty','Global requested default.'],
   ['selection.categories','object','known category keys → valid IDs','Source-specific default.'],
   ['selection.rotation','array','valid template IDs, configurable assignment total ≤60','Rotation pool.'],
  ];
  const dynamicFields={
   title:'Normalized source title',description:'Description or excerpt',category:'Source category label',
   date:'Published date or source date',source:'Origin/source label if available',vacancies:'Recruitment vacancy count if provided',
   last_date:'Recruitment application deadline if provided',organization:'Organization or university name',
   article_image:'Article image or generic source image',article_featured_image:'Featured or cover image binding',
   article_thumbnail:'Thumbnail image binding',article_original_image:'Original image binding',pib_image:'PIB image binding',
   website:'Onlibry.in domain label',logo:'Onlibry logo asset',slide_number:'Current numbered slide in plan',total_slides:'Total numbered slides',
   content:'Current section or slide body',qr_code:'Optional QR binding; default empty',heading:'Section planner heading, used for content styles'
  };
  const pdfVariables={title:'File title selected for the PDF',website:'Fixed Onlibry.in label',url:'Configured websiteUrl',page:'Current page number',pages:'Total pages in output'};
  const templateSample={
   title:'MBA Semester 1',description:'Revision notes for Unit 1',category:'Current Affairs',date:'9 Dec 2026',source:'PIB',
   vacancies:'12',last_date:'31 Dec 2026',organization:'Sample University',article_image:'Fixture cover image',article_featured_image:'Featured image',
   article_thumbnail:'Small source thumbnail',article_original_image:'Original supplied image',pib_image:'Official PIB source image',
   website:'onlibry.in',logo:'Onlibry logo',slide_number:'2',total_slides:'6',content:'Review the official notification first.',
   qr_code:'Empty when absent',heading:'Important Dates'
  };
  const overrides={headerSize:50,footerSize:50,headerPadding:40,footerPadding:40,headerLogoSize:80,footerLogoSize:80,headerBorderWidth:12,footerBorderWidth:12,leftStripWidth:60,rightStripWidth:60,pageBorderWidth:12,marginLeft:100,marginRight:100,marginTop:100,marginBottom:100,contentSpacing:80,watermarkSize:50};
  function pdfInfo(key,value){
   const type=typeof value;
   if(key==='placement')return [key,type,'overlay/outside',value,'Page layout — Keep the page size or extend its margins for branding.'];
   const role=key.startsWith('header')?'Header':key.startsWith('footer')?'Footer':key.startsWith('watermark')?'Watermark':/Strip/.test(key)?'Side strip':'Page layout';
   const notes={ Enabled:'Show/hide band or watermark.', Height:'Reserved band height in points.', Width:'Width; band width uses percentage, strip/border uses points.', Align:'Placement within available space.', TextAlign:'Text alignment within band.', Opacity:'Transparency percentage.', Color:'Fill, strip, edge or watermark colour.', Gradient:'Switch for gradient fill.', GradientColor:'Gradient end colour.', Text:'Copy, optionally with supported variables.', TextColor:'Text ink colour.', Font:'Choose preset font family.', Size:'Text size in points.', Weight:'Regular or bold.', Logo:'Show Onlibry mark.', LogoSize:'Logo size in points.', LogoAlign:'Logo placement in band.', Padding:'Space inside band.', Border:'Show band edge or page border.', BorderColor:'Colour of edge.', BorderWidth:'Edge thickness in points.' };
   const suffix=Object.keys(notes).sort((a,b)=>b.length-a.length).find(k=>key.endsWith(k));
   const exact={websiteUrl:'Value for {url}.',pageNumbers:'Writes numbering in enabled footer.',pageFormat:'Numbering text pattern.',linkedMargins:'Studio binds edits to all four margins.',marginTop:'Top margin in points.',marginBottom:'Bottom margin in points.',marginLeft:'Left margin in points.',marginRight:'Right margin in points.',contentSpacing:'Gutter around original content.',pageBackground:'Fill the outer page margins.',leftStrip:'Show left edge strip.',rightStrip:'Show right edge strip.'};
   const range=type==='boolean'?'true/false':type==='number'?
    '0–'+((/Opacity$|^(header|footer)Width$/.test(key))?100:overrides[key]||180)+' in UI; runtime caps '+(/Opacity$|^(header|footer)Width$/.test(key)?100:180):
    /Color$|pageBackground/.test(key)?'#RRGGBB':/Align$/.test(key)?'left/center/right':/Font$/.test(key)?'Sans serif / Serif / Monospace':/Weight$/.test(key)?'normal/bold':'up to 180 characters';
   return [key,type,range,bool(value),role+' — '+(exact[key]||notes[suffix]||'Switch for the selected design element.')];
  }
  const allPdf=Object.entries(meta.brandingDefaults).map(args=>pdfInfo(...args));
  const layerProps=Object.fromEntries(instagramProps.slice(7,24).map(([key,type,rule])=>[key,{description:rule,type:type==='enum'?'string':type==='hex colour'?'string':type}]));
  const colorSchema={type:'string',pattern:'^#[a-fA-F0-9]{6}$'};
  Object.assign(layerProps,{type:{enum:['text','shape','image']},label:{type:'string',maxLength:80},color:colorSchema,align:{enum:['left','center','right']},font:{enum:['sans-serif','serif']},fit:{enum:['contain','cover','fill']},x:{type:'number',minimum:0,maximum:1080},y:{type:'number',minimum:0,maximum:1350},w:{type:'number',minimum:1,maximum:1080},h:{type:'number',minimum:1,maximum:1350},size:{type:'integer',minimum:12,maximum:200},value:{type:'string',maxLength:1000},fallback:{type:'string',maxLength:400},rotation:{type:'number',minimum:-360,maximum:360},opacity:{type:'number',minimum:0,maximum:1},radius:{type:'number',minimum:0,maximum:540}});
  const slideSchema={type:'object',required:['background','layers'],properties:{background:colorSchema,gradient:{anyOf:[colorSchema,{const:''}]},layers:{type:'array',maxItems:24,items:{type:'object',required:['type','label','color','x','y','w','h'],properties:layerProps}}}};
  const igSchema={$schema:'https://json-schema.org/draft/2020-12/schema',title:'Onlibry TemplateStudioX display pack',
   type:'object',required:['name','maxSlides','slides'],properties:{name:{type:'string',minLength:1,maxLength:100},maxSlides:{type:'integer',minimum:1,maximum:10},
   slides:{type:'object',required:meta.roles,properties:Object.fromEntries([...meta.roles,...meta.contentSections.map(x=>'section:'+x.id)].map(k=>[k,{$ref:'#/$defs/slide'}]))},
   sections:{type:'object',properties:Object.fromEntries(meta.contentSections.map(x=>[x.id,{type:'boolean'}]))},
   visibility:{type:'object',properties:Object.fromEntries(Object.keys(meta.layerFields).map(x=>[x,{type:'boolean'}]))},
   layout:{type:'object',properties:{cover:{type:'boolean',default:true},closing:{type:'boolean',default:true}}}},$defs:{slide:slideSchema}};
  const pdfSchema={$schema:igSchema.$schema,title:'Onlibry PDF design normalized reference',type:'object',properties:Object.fromEntries(allPdf.map(([key,type,range,display,note])=>{
   const fallback=key.endsWith('Weight')?'normal':meta.brandingDefaults[key];
   const schema={type,description:note,default:fallback};
   if(type==='number'){schema.minimum=0;schema.maximum=/Opacity$|^(header|footer)Width$/.test(key)?100:180;}
   if(type==='string'){
     if(/Color$|pageBackground/.test(key))schema.pattern=colorSchema.pattern;
     else if(key==='placement')schema.enum=['overlay','outside'];
     else if(/Align$/.test(key))schema.enum=['left','center','right'];
     else if(/Font$/.test(key))schema.enum=['Sans serif','Serif','Monospace'];
     else if(/Weight$/.test(key))schema.enum=['normal','bold'];
     else schema.maxLength=180;
   }
   return [key,schema];
  }))};
  const base=chapters.map(mainChapter).join('');
  counts.pages=routes.size;counts.adminPages=[...routes].filter(x=>x.startsWith('/admin')).length;
  counts.properties=new Set([...allPdf.map(x=>x[0]),...instagramProps.map(x=>x[0]),'image_url','title']).size;
  counts.variables=Object.keys(pdfVariables).length+meta.variables.length;
  counts.structures=meta.results.length;
  counts.examples=meta.results.length;
  counts.validated=meta.results.length;
  counts.rendered=meta.results.filter(x=>x.rendered).length;
  const appendices=[
   ['json-dictionary','Template properties aur placeholders'],
   ['settings','Master admin settings lookup'],
   ['examples','Complete JSON examples aur render previews'],
   ['validation','Coverage aur validation']
  ];
  function appendix(anchor, name, content){
   const seq=String.fromCharCode(65+appendices.findIndex(row=>row[0]===anchor));
   return '<section class="chapter" id="'+anchor+'"><p class="eyebrow">PART II · REFERENCE APPENDICES</p><h1>'+seq+'. '+esc(name)+'</h1>'+content+'<p>'+tag('contents','Contents')+'</p></section>';
  }
  const dictionary=appendix('json-dictionary',appendices[0][1],
   '<p><strong>'+counts.variables+' dynamic placeholders</strong> across formats, counting single-brace vs double-brace spellings separately. '+allPdf.length+' PDF design keys. '+instagramProps.length+' social property paths including assignment settings.</p>'+
   '<h2>TemplateStudioX pack</h2><p>Fixed 1080 × 1350 output. Seven roles '+meta.roles.map(code).join(', ')+'. Up to 24 layers per role. Source record and output plan determine number of rendered slides. Geometry values are pixels. Canvas width and height are fixed renderer constants.</p>'+
   table(['JSON key','Type','Validation/default','Simple meaning'],instagramProps.map(([k,t,r,n])=>[code(k),esc(t),esc(r),esc(n)]))+
   '<h2>Instagram dynamic placeholders</h2>'+table(['Placeholder','Source / use','Fixture example'],meta.variables.map(key=>[code('{{'+key+'}}'),esc(dynamicFields[key]),esc(templateSample[key])]))+
   '<h3>Known Content sections</h3>'+table(['Section key','Display name'],meta.contentSections.map(x=>[code(x.id),esc(x.label)]))+
   '<h3>Visibility fields and stock packs</h3><p>'+Object.entries(meta.layerFields).map(([key,label])=>code(key)+' '+esc(label)).join(' · ')+'</p><p>'+meta.stock.map(pack=>esc(pack.name)+' '+code(pack.id)).join(' · ')+'</p>'+
   '<h3>Layer types</h3><p><strong>text</strong> places fitted text. <strong>shape</strong> fills a rectangular accent. <strong>image</strong> places source or explicit image with fit, radius and opacity. Logo and footer use these types. Rich article content can be placed into compatible body layer; accepted image aliases use safe sources and may fall back.</p>'+
   '<h2>PDF design</h2><p>Admin Studio schema is an internal flat record. Missing values normalized. Named starters '+meta.starters.map(x=>esc(x.name)).join(', ')+'. Values below are design defaults; older saved Existing branding can have distinct values. Missing weight normalizes to normal unless bold explicitly supplied.</p>'+
   table(['Key','Type','Range / enum','Base value','Use'],allPdf.map(([k,t,r,d,n])=>[code(k),esc(t),esc(r),code(d),esc(n)]))+
   '<h3>PDF placeholders</h3>'+table(['Placeholder','Meaning','Fixture example'],Object.entries(pdfVariables).map(([k,n])=>[code('{'+k+'}'),esc(n),
   esc({title:'MBA Semester 1',website:'Onlibry.in',url:'https://onlibry.in',page:'2',pages:'10'}[k])]))+
   '<h2>Homepage and legacy helpers</h2><p>Slider preset stored in '+code('image_url')+'. No templating variable in the preset string. Blog/notice built-ins render source-specific layouts. They do not expose JSON pack creation.</p>'+
   table(['Stored value','Preset'],meta.banners.map(x=>[code('template:'+x.key),esc(x.label)]))+
   '<h2>Schema files</h2><p>Editable structural schema files: '+code('instagram-template.schema.json')+' and '+code('pdf-design.schema.json')+'. Cross-field slot checks, URL restrictions, safe source loading, normalization and font fit are enforced by runtime. Schema alone does not establish rendering.</p>');
  const settings=appendix('settings',appendices[1][1],
   '<p>Chapter-level settings tables explain operation. This alphabetical lookup repeats their navigation and source location for quick PDF search. Source snippets contain checked labels and ranges; current production values were not loaded.</p>'+
   '<h2>AlgorithmX verified defaults</h2>'+table(['Signal group','Setting','Default'],Object.entries(meta.defaults).flatMap(([k,v])=>
   typeof v==='object'&&!Array.isArray(v)?Object.entries(v).map(([metric,num])=>[esc(k),code(metric),esc(num)]):[[esc('general'),code(k),esc(bool(v))]]))+
   '<h2>Ads placements</h2>'+table(['Placement key','Default before master switch'],meta.ads.placements.map(k=>[code(k),bool(meta.ads.config.placements[k])]))+
   '<h2>Alphabetical settings</h2>'+table(['Setting','Chapter and source','Type and rule'],
   allSettings.sort((a,b)=>a.label.localeCompare(b.label,'en')).map(x=>[esc(x.label),tag('chapter-'+x.chapter,'Chapter '+x.chapter)+'<br><small>'+esc(x.source.split('/').at(-1))+(x.line?' L'+x.line:'')+'</small>',esc(x.type+(x.rule?' · '+x.rule:''))])));
  const examples=appendix('examples',appendices[2][1],
   '<p>All values below sample hain. Validated files editable folder '+code('docs/manuals/examples')+' mein hain. PDF JSON informs form fields; homepage sample is storage reference. Social packs are direct TemplateStudioX import files.</p>'+
   meta.results.map((entry,i)=>{
   const json=get(resolve(root,'examples',entry.id+'.json')).trim();
   const used=[...new Set(json.match(/\{\{\s*\w+\s*\}\}|\{(?:title|website|url|page|pages)\}/g)||[])];
   const properties=new Set();
   function keys(value){
     if(Array.isArray(value)){value.forEach(keys);return;}
     if(value&&typeof value==='object') for(const [key,nested] of Object.entries(value)){properties.add(key);keys(nested);}
   }
   keys(JSON.parse(json));
   const image=entry.rendered?figure(entry.id,'Local renderer preview · '+entry.system+' · sample content'):'';
   const extras=entry.id==='instagram-multi-slide'?[1,2,3].map(n=>figure(entry.id+'-'+n,'Multi-slide plan · page '+n)).join(''):'';
   return '<article class="example" id="'+entry.id+'"><h2>C.'+(i+1)+' '+esc(titleCase(entry.id.replaceAll('-',' ')))+'</h2><p><strong>'+esc(entry.system)+'</strong> · '+esc(entry.note)+'</p>'+
   '<p>'+esc(entry.importable?'Import use karne se pehle sample IDs, title and source values update karein.':'Values ko applicable admin form mein set karein. This JSON is a reference representation.')+'</p>'+
   '<p class="muted">'+properties.size+' unique keys in this sample · '+(used.length?used.map(code).join(' '):'No dynamic placeholders')+'</p>'+
   image+extras+'<p class="json-boundary">JSON BEGIN '+esc(entry.id)+'</p><pre>'+esc(json)+'</pre><p class="json-boundary">JSON END '+esc(entry.id)+'</p></article>';
   }).join('')+
   '<h2>Exam spreadsheet sample</h2><pre>Section,Question,Option A,Option B,Correct,Explanation,Marks,Negative\nMath,What is 2 + 2?,3,4,B,Two plus two is four,1,0</pre>'+
   '<p>TXT/DOCX alternate: Q1. What is 2 + 2? then separate A) 3. B) 4. Answer: B. Supported parser maps option and warns on unsupported patterns. Workbook headers align to the CSV columns above.</p>');
  const validation=appendix('validation',appendices[3][1],
   table(['Verification area','Evidence / limitation'],[
   ['Repository revision',code(revision)],
   ['Existing dashboard & APIs','Source routes, React controls, Worker rules and schema inspected. Only isolated screenshots and local tests.'],
   ['Templates','19 visual examples through local code and renderers (9 PDF, 10 Instagram). Operational imports and one Homepage reference checked.'],
   ['Production','No production queries, scans, automations, payments, posts, deploys or mutations performed. Recorded limit and pending production status derive from handover.'],
   ['Screenshots','Fixture browser only. A missing screenshot is noted in the associated chapter; state-dependent dialogs require matching fixture data.'],
   ['Counting limits','Source labels and checked mappings. Conditional controls, reused instances, generated strings and backend-only options may affect counts. End-to-end coverage of every conditional state is not asserted.'],
   ['Regression','ExamEngineX smoke/parser, AdsManagerX config/GPT, FileCollectionsX, banner templates, Current Affairs, activity tests and production build.']
   ].map(row=>[esc(row[0]),row[0]==='Repository revision'?row[1]:esc(row[1])])));
  const toc='<section class="chapter toc" id="contents"><p class="eyebrow">NAVIGATION</p><h1>Contents</h1><p>Section name choose karke jump karein. Reference ke end se Contents par laut sakte hain.</p><ol>'+
   chapterList.map(ch=>'<li>'+tag(ch.key,ch.name)+'</li>').join('')+'</ol><h2>Reference appendices</h2><ol class="appendix-toc">'+appendices.map(([key,name])=>'<li>'+tag(key,name)+'</li>').join('')+'</ol></section>';
  const pageLink=assetUrl(fileURLToPath(new URL('../../../src/assets/logo.png',import.meta.url)));
  const cover='<section class="cover"><div class="brand"><img src="'+esc(pageLink)+'" alt="Onlibry logo"><span>ONLIBRY</span></div><div class="cover-rule"></div><div class="cover-title">Complete Admin User Manual<br>&amp; Template JSON Reference</div><p class="subtitle">Administration, Configuration, Template Creation, Automation, Operations and Troubleshooting</p><div class="identity"><strong>Version 1.0</strong><br>9 December 2026 · IST<br>Git '+esc(revision.slice(0,12))+'</div><p class="cover-note">Owner handbook · Roman Hinglish · Local source and fixture edition</p>'+tag('contents','Open contents')+'</section>';
  const css=`
  @page{size:A4;margin:19mm 16mm 18mm}
  :root{--ink:#142a43;--blue:#124888;--deep:#0b315f;--pale:#eef5fc;--line:#d8e4f1;}
  *{box-sizing:border-box}
  body{margin:0;color:var(--ink);font:10.7pt/1.48 'Segoe UI',Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  h1,h2,h3{font-family:'Segoe UI',Arial,sans-serif;color:var(--deep);margin:0;break-after:avoid-page;line-height:1.23}
  h1{font-size:24pt;margin-bottom:8pt}h2{font-size:16pt;margin:18pt 0 7pt}
  h3{font-size:12pt;margin:12pt 0 5pt}p{margin:0 0 8pt;orphans:2;widows:2}
  p,li,td{overflow-wrap:anywhere}
  a{color:#07569e;text-underline-offset:2pt}
  .row,.route,.field-detail{color:#2b5877}.route{font-size:9.5pt}
  .muted{font-size:8.6pt;color:#465a71}.eyebrow{font-size:8pt;font-weight:700;color:var(--blue);letter-spacing:.11em;text-transform:uppercase;margin:0 0 5pt}
  ul,ol{padding-left:20pt;margin:4pt 0 10pt}li{margin-bottom:4pt}
  .cover{min-height:247mm;break-after:page;padding:15mm 5mm 12mm 10mm;border-left:5mm solid #145997}
  .brand{display:flex;align-items:center;gap:12pt;font-size:21pt;font-weight:800;letter-spacing:.11em;color:var(--deep)}
  .brand img{width:48pt;height:48pt;object-fit:contain}.cover-rule{background:#1671bd;height:2pt;width:95pt;margin:27pt 0}
  .cover-title{font-size:33pt;font-weight:780;line-height:1.14;max-width:450pt;color:#102d55;letter-spacing:-.025em}
  .subtitle{font-size:15pt;margin:24pt 0 42pt;max-width:375pt;color:#315b88}
  .identity{border-top:1px solid var(--line);padding-top:16pt;font-size:11pt}
  .cover-note{margin:33pt 0 16pt;color:#466174}
  .chapter{break-before:page}
  .toc{break-before:auto}
  .toc ol{margin-top:12pt;columns:2;column-gap:26pt}.toc li{break-inside:avoid;margin:0 0 9pt}
  .toc .appendix-toc{list-style-type:upper-alpha}
  .steps{display:flex;gap:6pt;align-items:center;justify-content:space-between;break-inside:avoid;margin:10pt 0;padding:6pt;background:var(--pale);color:var(--blue);font-size:9pt;font-weight:700}
  .steps span{padding:4pt;border:1px solid var(--line);background:white;border-radius:3pt}
  .metrics{display:flex;gap:5pt;flex-wrap:wrap;margin:9pt 0 7pt;padding:8pt;background:var(--pale);border-radius:6pt}
  .metrics span{font-size:9pt;font-weight:650;white-space:nowrap;padding:2pt 4pt}
  table{border-collapse:collapse;width:100%;margin:8pt 0 14pt;table-layout:fixed;font-size:9pt;line-height:1.32}
  thead{display:table-header-group}
  th{background:#123e71;color:#fff;text-align:left;padding:6pt 7pt;font-weight:650}
  td{padding:5pt 7pt;border-bottom:1px solid var(--line);vertical-align:top}
  tr:nth-child(even) td{background:#f3f7fb}
  tr{break-inside:avoid}small{color:#4d657d}
  figure{margin:10pt 0 12pt;break-inside:avoid}figure img{display:block;width:100%;max-height:155mm;object-fit:contain;object-position:left center;background:#f6f9fd;border:1px solid var(--line)}
  figcaption{font-size:8.5pt;color:#435c75;margin-top:4pt}
  .example{margin-top:16pt}.example figure img{max-height:89mm;max-width:100%;width:auto;margin:0}
  code,pre{font-family:Consolas,'Courier New',monospace}
  code{font-size:.93em;color:#123e71;word-break:break-word}
  pre{font-size:8.3pt;line-height:1.34;white-space:pre;overflow:visible;margin:0 0 7pt;background:#f1f6fc;border-left:3px solid #2774b8;padding:8pt;tab-size:2}
  .json-boundary{font-size:8pt;letter-spacing:.055em;color:#355b83;font-weight:600;break-after:avoid-page}
  `;
  const templateReport='# Local template validation\n\n'+meta.results.map(entry=>'- '+entry.id+' — '+entry.note+' Rendered: '+(entry.rendered?'yes':'not a visual pack')+'. Direct UI JSON import: '+(entry.importable?'yes':'no')+'.').join('\n')+'\n';

  const content=cover+toc+base+dictionary+settings+examples+validation;
  const html='<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>Onlibry Complete Admin User Manual &amp; Template JSON Reference</title><style>'+css+'</style><main>'+content+'</main></html>';
  const outHtml=resolve(source,'handbook.print.html');
  const pdfPath=resolve(root,'Onlibry_Complete_Admin_User_Manual.pdf');
  const coverage=['# Onlibry documentation coverage','', 'Revision '+revision, '',
   'Counts reflect unique labelled or source-mapped controls, where independently identifiable. Parent routes and aliases are counted once by URL. A field may influence the feature or be a search/filter; the complete appendix distinguishes them. A live walkthrough of every conditional control was not performed.', '',
   '| Chapter | Module | Routes | Sections | Declared tabs | Controls | Fields |','|---|---|---:|---:|---:|---:|---:|',
   ...chapterList.map(c=>'| '+[c.n,c.name,c.routes.length,c.subsections,c.tabs,c.controls,c.settings].join(' | ')+' |'),
   '',...Object.entries(counts).map(([key,value])=>'- '+human(key)+': '+value), '',
   'Screenshots with no successful fixture capture:',
   ...shots.filter(x=>x.issue).map(x=>'- '+x.id+' · '+x.issue), '',
   'Automated source inventory and normalized template metadata remain in source/. Current production state was not queried.'
  ].join('\n');
  return {root,source,outHtml,pdfPath,content,html,coverage,templateReport,igSchema,pdfSchema,counts,revision,chapterList};
}
