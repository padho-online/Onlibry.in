import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {createBlogTemplate} from './blog-carousel-template.js';
import {createNoticeTemplate} from './notice-carousel-template.js';
const require=createRequire(import.meta.url);
export async function unifiedRender(kind,p,part=0,total=1){
 const {default:puppeteer}=await import('puppeteer-core');
 const {default:chromium}=await import('@sparticuz/chromium');
 const browser=await puppeteer.launch({args:chromium.args,executablePath:await chromium.executablePath(),headless:true});
 try{
 const page=await browser.newPage();await page.setViewport({width:1080,height:1350,deviceScaleFactor:1});
 await page.setRequestInterception(true);page.on('request',r=>{if(r.url().startsWith('data:')||r.url()==='about:blank')r.continue();else r.abort();});
 await page.setContent('<!doctype html><html><body style="margin:0"></body></html>');
 const logo='data:image/png;base64,'+(await readFile(require.resolve('../src/assets/logo.png'))).toString('base64');
 if(kind==='blog'){
 await page.addScriptTag({content:await readFile(require.resolve('dompurify').replace(/[^/\\]+$/,'purify.min.js'),'utf8')});
 await page.addScriptTag({content:await readFile(require.resolve('../src/vendor/html2canvas.min.js'),'utf8')});
 await page.addScriptTag({content:'window.makeTemplate='+createBlogTemplate.toString()});
 }else await page.addScriptTag({content:'window.makeTemplate='+createNoticeTemplate.toString()});
 const result=await page.evaluate(async ({kind,p,logo,part,total})=>{
 const encode=blob=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.onerror=reject;r.readAsDataURL(blob);});
 if(kind!=='blog'){
 const t=window.makeTemplate(logo);return [await encode(await t.cover(p,part,total)),await encode(await t.cover(p,part,total,true))];}
 const t=window.makeTemplate(window.DOMPurify,window.html2canvas,logo);
 const slides=[{kind:'cover',heading:t.plain(p.title),body:t.metadata(p)},...t.structured(p.content),t.endSlide];
 const candidates=[];for(const [index,s] of slides.slice(1,-1).entries()){const priority=/important dates|examination overview|eligibility|application|important links|how to/i.test(s.heading)?1:0;for(const [sub,page] of (await t.paginate(s)).entries())candidates.push({page,index,sub,priority});}
 const selected=candidates.slice().sort((a,b)=>b.priority-a.priority||a.index-b.index||a.sub-b.sub).slice(0,8).sort((a,b)=>a.index-b.index||a.sub-b.sub);
 const pages=[slides[0],...selected.map(x=>x.page),slides.at(-1)];const out=[];for(let i=0;i<pages.length;i++)out.push(await encode(await t.render(pages[i],i,pages.length)));return out;
 },{kind,p,logo,part,total});return result.map(s=>Buffer.from(s,'base64'));
 }finally{await browser.close();}
}
