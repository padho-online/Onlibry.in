export function createBlogTemplate(DOMPurify,html2canvas,logo){
const clean=s=>DOMPurify.sanitize(String(s||''),{ALLOWED_TAGS:['h1','h2','h3','h4','h5','h6','p','div','span','br','ul','ol','li','table','thead','tbody','tfoot','tr','th','td','caption','colgroup','col','strong','b','em','i','u','s','del','sub','sup','img','blockquote','a','hr','pre','code','dl','dt','dd','figure','figcaption'],ALLOWED_ATTR:['href','src','alt','colspan','rowspan','start','reversed','value','title','width']});
const esc=s=>{const d=document.createElement('div');d.textContent=String(s||'');return d.innerHTML;};
const doc=s=>new DOMParser().parseFromString(clean(s),'text/html').body;
const plain=s=>doc(s).textContent.trim();
function sections(html){const result=[];let heading='Introduction',blocks=[];const flush=()=>{if(blocks.length)result.push({heading,body:blocks.join('')});blocks=[];};function walk(n){if(n.nodeType===3){if(n.textContent.trim())blocks.push(`<p>${esc(n.textContent)}</p>`);return;}if(n.nodeType!==1)return;if(n.tagName==='H2'||n.tagName==='H1'){flush();heading=n.textContent.trim();return;}if(n.tagName==='DIV'&&n.querySelector('h1,h2')){Array.from(n.childNodes).forEach(walk);return;}blocks.push(n.outerHTML);}Array.from(doc(html).childNodes).forEach(walk);flush();return result;}
const labels=['Published','Category','Conducting Authority','Examination Level'];
function metadata(p){const d=doc(p.content);const walk=n=>n.nodeType===3?n.textContent:n.nodeType===1?Array.from(n.childNodes).map(walk).join('')+(['P','DIV','BR','LI','TR','H2','H3'].includes(n.tagName)?'\n':' '):'';const text=Array.from(d.childNodes).map(walk).join('');const result={};for(const label of labels){const m=text.match(new RegExp(label+'\\s*:\\s*([^\\n]+)','i'));if(m)result[label]=m[1].split(/(?:Published|Category|Conducting Authority|Examination Level)\s*:/i)[0].trim();}const date=result.Published?.match(/\d{1,2}\s+[A-Za-z]+\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{4}/);if(date)result.Published=date[0];else {delete result.Published;const raw=p.publishedAt||p.published_at||p.createdAt||p.created_at;if(raw){const dt=new Date(raw);if(!isNaN(dt))result.Published=dt.toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Kolkata'});}}return labels.filter(k=>result[k]).map(k=>`<p><strong>${k}:</strong> ${esc(result[k])}</p>`).join('');}
function structured(html){return sections(html).filter(s=>s.heading!=='Introduction'&&doc(s.body).querySelector('table,ul li,ol li')).map(s=>{const d=doc(s.body);for(const a of d.querySelectorAll('a[href]')){if(!a.closest('td,th'))continue;try{const u=new URL(a.getAttribute('href'),'https://onlibry.in/');if(['https:','http:'].includes(u.protocol))a.textContent=u.href;}catch{}}return {...s,body:d.innerHTML,kind:'content'};});}
const endSlide={kind:'end',heading:'Read the full article on Onlibry',body:'<p>(Link in the description)</p><h2>Visit Onlibry.in</h2><p>Follow @onlibry.in</p><ul><li>Educational Updates</li><li>University Updates</li><li>Educational Resources</li></ul>'};
const css=`*{box-sizing:border-box} h2,h3,h4,h5,h6{font-weight:700;margin:0 0 18px;line-height:1.2} p,ul,ol,blockquote,pre,dl,figure{margin:0 0 22px} ul,ol{padding-left:52px} ul{list-style:disc} ol{list-style:decimal} li{margin-bottom:12px} li ul,li ol{margin:10px 0} td a{overflow-wrap:anywhere;word-break:break-all} table{border-collapse:collapse;width:100%;table-layout:auto;margin:0 0 22px;font-size:30px} th,td{border:2px solid #b8c7d4;padding:12px;vertical-align:top;overflow-wrap:break-word;word-break:normal} table:has(>colgroup){table-layout:fixed} th{background:#102a43;color:white;font-weight:bold} tr:nth-child(even) td{background:#edf2f7} img{max-width:100%;max-height:550px;object-fit:contain;display:block;margin:12px auto} a{color:#075985;text-decoration:underline} blockquote{border-left:8px solid #087f5b;padding-left:20px} pre{white-space:pre-wrap} hr{border:0;border-top:2px solid #b8c7d4;margin:20px 0} strong,b{font-weight:700} em,i{font-style:italic} u{text-decoration:underline} s,del{text-decoration:line-through}`;
function stage(heading,body,kind){const host=document.createElement('div');host.style.cssText='position:fixed;left:-12000px;top:0;width:1080px;pointer-events:none';const root=document.createElement('div');root.style.cssText='width:1080px;height:1350px;background:white;color:#102a43;font:36px/1.35 Arial,sans-serif;position:relative;overflow:hidden';root.innerHTML=`<style>${css.replace(/(^|\})\s*([^{}]+)\{/g,(_,a,b)=>a+b.split(',').map(s=>'.onlibry-render '+s.trim()).join(',')+'{')}</style><div style="height:150px;background:#102a43;color:white;display:flex;align-items:center;padding:0 65px;gap:25px;font-size:46px;font-weight:bold;box-sizing:border-box"><img src="${logo}" style="width:80px;height:80px;margin:0;display:block;flex-shrink:0;object-fit:contain"><span style="display:block;line-height:80px;margin:0;padding:0;color:#fff;font-weight:700">ONLIBRY</span></div><div style="padding:42px 65px"><h1 style="font-size:52px;line-height:1.18;font-weight:bold;margin:0 0 30px;color:#087f5b;overflow-wrap:anywhere">${esc(heading)}</h1><div data-body style="overflow-wrap:anywhere">${clean(body)}</div></div><div data-footer style="position:absolute;bottom:0;height:90px;background:#087f5b;color:white;width:100%;padding:23px 65px;font-size:30px;font-weight:bold">onlibry.in</div>`;if(kind==='cover'||kind==='end'){root.style.background='#102a43';root.style.color='white';const panel=root.children[2];panel.style.padding='65px';const title=panel.querySelector('h1');title.style.color='white';title.style.fontSize=kind==='cover'?'64px':'72px';title.style.marginBottom='45px';const content=panel.querySelector('[data-body]');content.style.cssText='background:#fff;color:#102a43;border-radius:24px;padding:36px;font-size:36px;overflow-wrap:anywhere';if(kind==='cover'){const swipe=document.createElement('p');swipe.textContent='Swipe to know more →';swipe.style.cssText='color:#6ee7b7;font-weight:bold;margin-top:35px;font-size:40px';panel.append(swipe);}else{panel.style.textAlign='center';content.style.background='#173b50';content.style.color='white';content.style.fontSize='42px';content.style.padding='48px';content.querySelectorAll('*').forEach(el=>el.style.setProperty('color','#ffffff','important'));content.querySelectorAll('p').forEach(el=>{el.style.setProperty('color','#cbd5e1','important');el.style.marginBottom='28px';});content.querySelectorAll('h2').forEach(h=>{h.style.setProperty('color','#6ee7b7','important');h.style.fontSize='52px';h.style.margin='20px 0 28px';});content.querySelectorAll('ul').forEach(u=>{u.style.cssText='list-style:none;padding:0;margin:35px 0 0;text-align:left';});content.querySelectorAll('li').forEach(li=>{li.style.cssText='color:#ffffff !important;background:#102a43;border-radius:12px;padding:18px 24px;margin:0 0 14px;list-style:none;font-size:36px';li.textContent='✓  '+li.textContent;});}}root.className='onlibry-render';host.append(root);document.body.append(host);return {host,root,body:root.querySelector('[data-body]'),footer:root.querySelector('[data-footer]')};}
async function images(root){await Promise.all(Array.from(root.querySelectorAll('img')).map(async im=>{const src=im.getAttribute('src');if(!src)return;im.crossOrigin='anonymous';im.src=new URL(src,'https://onlibry.in/').href;try{await Promise.race([im.decode(),new Promise((_,reject)=>setTimeout(()=>reject(Error('timeout')),12000))]);}catch{throw Error('Image unavailable or CORS blocked: '+src);}}));}
// Keep rows from the same source table together on each page.
function units(html){
 const out=[];
 for(const n of doc(html).childNodes){
  if(n.nodeType!==1){if(n.textContent.trim())out.push(`<p>${esc(n.textContent)}</p>`);continue;}
  if(n.tagName==='TABLE'&&!n.querySelector('[rowspan]')){
   const rows=Array.from(n.rows),heads=Array.from(n.tHead?.rows||[]);
   if(!heads.length&&rows[0]?.querySelector('th'))heads.push(rows[0]);
   const rest=rows.filter(r=>!heads.includes(r));
   if(rest.length){
    const count=Math.max(...rows.map(r=>Array.from(r.cells).reduce((sum,c)=>sum+c.colSpan,0)));
    const widths=count===2?[40,60]:Array.from({length:count},()=>100/count);
    const cols='<colgroup>'+widths.map(w=>`<col width="${w}%">`).join('')+'</colgroup>';
    const header=heads.length?'<thead>'+heads.map(r=>r.outerHTML).join('')+'</thead>':'';
    out.push({table:true,original:n.outerHTML,caption:n.caption?.outerHTML||'',cols,header,rows:rest.map(r=>r.outerHTML)});continue;
   }
  }
  if(['UL','OL'].includes(n.tagName)){let k=Number(n.getAttribute('start')||1);for(const li of n.children){if(li.tagName!=='LI')continue;out.push(`<${n.tagName.toLowerCase()}${n.tagName==='OL'?` start="${k}"`:''}>${li.outerHTML}</${n.tagName.toLowerCase()}>`);k++;}continue;}
  out.push(n.outerHTML);
 }
 return out;
}
async function paginate(slide){
 const s=stage(slide.heading,slide.body,slide.kind);
 try{
  await images(s.root);
  const fits=()=>s.body.parentElement.getBoundingClientRect().bottom<=s.footer.getBoundingClientRect().top-25;
  if(fits())return [slide];
  const out=[];let current='';
  const heading=()=>out.length?`${slide.heading} (continued ${out.length+1})`:slide.heading;
  const test=async html=>{s.body.parentElement.querySelector('h1').textContent=heading();s.body.innerHTML=clean(html);await images(s.body);return fits();};
  const flush=()=>{if(current){out.push({...slide,heading:heading(),body:current});current='';}};
  const tooTall=()=>Error(`Section "${slide.heading}" contains a block too tall for one slide. Split that paragraph, table row or image in the editor.`);
  for(const block of units(slide.body)){
   if(typeof block==='string'){
    if(!await test(current+block)){flush();if(!await test(block))throw tooTall();}
    current+=block;continue;
   }
   if(await test(current+block.original)){current+=block.original;continue;}
   let chunk=[],first=true;
   const table=rows=>`<table>${first?block.caption:''}${block.cols}${block.header}<tbody>${rows.join('')}</tbody></table>`;
   for(const row of block.rows){
    if(await test(current+table([...chunk,row]))){chunk.push(row);continue;}
    if(chunk.length){current+=table(chunk);chunk=[];first=false;}
    flush();
    if(!await test(table([row])))throw tooTall();
    chunk.push(row);
   }
   if(chunk.length)current+=table(chunk);
  }
  flush();return out;
 }finally{s.host.remove();}
}
async function render(slide,i,total){const s=stage(slide.heading,slide.body,slide.kind);try{await images(s.root);s.footer.textContent=`onlibry.in  •  ${i+1}/${total}`;if(s.body.parentElement.getBoundingClientRect().bottom>s.footer.getBoundingClientRect().top-15)throw Error('Slide overflow: '+slide.heading);const canvas=await html2canvas(s.root,{scale:1,useCORS:true,allowTaint:false,backgroundColor:'#fff',width:1080,height:1350,logging:false});return await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('JPEG generation failed')),'image/jpeg',.94));}finally{s.host.remove();}}

return {clean,plain,metadata,structured,endSlide,paginate,render};
}
