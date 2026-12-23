import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';
import { defaults } from '../../../algorithmx/rank.js';
import { DEFAULT_CONFIG } from '../../../src/adsmanagerx/config.js';
import { starters } from '../../../src/services/pdfBrandingDesign.js';
import { stock } from '../../../lib/instagram-template.js';
import {contentSections} from '../../../lib/instagram-section-plan.js';

const source='docs/manuals/source/';
const root='docs/manuals/screenshots/';
const pages=JSON.parse(fs.readFileSync(source+'fixture-pages.json','utf8').replace(/^\uFEFF/,''));
const list=[{id:'sample-collection',slug:'sample-collection',name:'Business Basics (fixture)',mode:'manual',category:'Business',total:3,paid:1,free:2,published:false,revision:1}];
const frontUser="export const user={uid:'fixture-admin',email:'admin@example.invalid',displayName:'Training Admin',getIdToken:async()=> 'fixture-only'};";
const firebaseMock=frontUser+"export const auth={currentUser:user};export const db={};export const functions={};export const app={};export default app;";
const authMock=frontUser+"export const useAuth=()=>({user,loading:false,isSubscribed:false,savedFiles:[],logout:async()=>{}});export const AuthProvider=({children})=>children;";
const dataMock=Object.fromEntries(Object.entries(starters).map(([id,record])=>[id,record]));
const studioMock=`export const readBrandingStudio=async()=>(${JSON.stringify({revision:0,active:'classic',templates:dataMock})});export const saveBrandingStudio=async()=>{throw Error('Fixture read only')};`;
const firestoreMock=`
const f=(...args)=>({id:String(args.at(-1)||'fixture'),data:()=>({}),exists:()=>true});
const result=()=>({docs:[],empty:true,exists:()=>true,data:()=>({isAdmin:true,savedFiles:[]}),forEach:()=>{}});
export {f as collection,f as doc,f as addDoc,f as query,f as where,f as limit,f as orderBy,f as startAfter,f as serverTimestamp,f as arrayUnion,f as arrayRemove,f as Timestamp,f as collectionGroup,f as increment};
export const getFirestore=()=>({});
export const getDoc=async()=>result(),getDocs=async()=>result(),getDocFromServer=getDoc,getDocsFromServer=getDocs;
export const onSnapshot=(first,next)=>{queueMicrotask(()=>next(result()));return ()=>{};};
export const setDoc=async()=>{},updateDoc=setDoc,deleteDoc=setDoc,runTransaction=setDoc,writeBatch=f,getCountFromServer=async()=>({data:()=>({count:0})});
`;
const stockLookup=Object.fromEntries(stock.map(item=>[item.id,item]));
function fixture(req) {
  const url=new URL(req.url,'http://localhost');
  const action=url.searchParams.get('action')||'';
  const empty={success:true,ok:true,files:[],items:[],accounts:[],buttons:[],cards:[],users:[],records:[],rows:[],logs:[],posts:[],orders:[],payments:[],plans:[],packages:[],total:0,results:[],pagination:{total:0,totalPages:1,hasNext:false},settings:{},metrics:{}};
  const templates={sections:contentSections,packs:stock.map(({id,name,maxSlides})=>({id,name,maxSlides})),selection:{mode:'global',global:'stock-1',categories:{},rotation:[]}};
  if (action==='templates'||/template/.test(url.pathname)) return {success:true,data:url.searchParams.has('id')?stockLookup[url.searchParams.get('id')]||stock[0]:templates,...templates};
  if (url.searchParams.get('engine')==='users-admin')return {...empty,accounts:[{uid:'fixture-reader',displayName:'Fixture reader',email:'reader@example.invalid',disabled:false}]};
  if (action==='admin_algorithm_settings') return {...empty,config:defaults,metrics:{profiles:12,checkpoints:8,trending:4,clicks:7}};
  if (/ads/.test(url.pathname)||url.searchParams.get('engine')==='adsmanagerx')return {success:true,config:DEFAULT_CONFIG,...DEFAULT_CONFIG};
  if (url.pathname.includes('currentaffairsx'))return {...empty,counts:{active:1,discovered:8,published:2},
    items:[{id:'fixture-release',title:'Water conservation initiative (fixture)',url:'#',release_status:'new',created:'2026-12-09',extracted:1}],
    settings:{engine:'false',auto_publish:'false',model:'Fixture model',daily_generation_limit:'10'},
    generation:{limit:10,generated:0,remaining:10,resetAt:Date.parse('2026-12-10T00:00:00+05:30'),status:'Automatic generation paused'}};
  if ((url.searchParams.get('route')||'').includes('collections'))return {...empty,collections:list,page:1,next:false};
  if (action==='admin_user_activity')return {...empty,total:1,items:[{id:'evt_fixture',kind:'visit',path:'/files',name:'Fixture reader',userId:'fixture-reader',createdAt:Date.parse('2026-12-09T09:20:00+05:30')}]};
  if (url.pathname.includes('instagram'))return {...empty,data:{...empty,items:[],queue:[],counts:{},rows:[],config:{},count:0,page:0,enabled:false}};
  if (url.pathname.startsWith('/api/render'))return [];
  return {...empty,data:{...empty},inbox:[],notifications:[],papers:[],jobs:[],unread:0,categories:[],drafts:[]};
}

const vite=await createServer({
 server:{host:'127.0.0.1',port:0,proxy:{},hmr:false},
 optimizeDeps:{exclude:['firebase/firestore']},
 plugins:[{name:'manual-offline-fixtures',enforce:'pre',
  resolveId(id){
    if(/(?:^|\/)config\/firebase(?:\.js)?$/.test(id))return '\0manual-firebase';
    if(/(?:^|\/)contexts\/AuthContext(?:\.jsx)?$/.test(id))return '\0manual-auth';
    if(/(?:^|\/)services\/pdfBranding(?:\.js)?$/.test(id))return '\0manual-pdf';
    if(id==='firebase/firestore')return '\0manual-firestore';
  },load(id){
    return {'\0manual-firebase':firebaseMock,'\0manual-auth':authMock,'\0manual-pdf':studioMock,'\0manual-firestore':firestoreMock}[id];
  },
  configureServer(server){server.middlewares.use((req,res,next)=>{
    if(!req.url.startsWith('/api/'))return next();
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify(fixture(req)));
  });}
 }]
});
await vite.listen();
const origin='http://127.0.0.1:'+vite.httpServer.address().port;
const browser=await puppeteer.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--no-sandbox','--disable-gpu']});
const evidence=[];
try{
  const page=await browser.newPage();
  await page.setViewport({width:1440,height:980});
  await page.setRequestInterception(true);
  page.on('request',request=>request.url().startsWith(origin+'/')||/^(blob|data):/.test(request.url())?request.continue():request.abort());
  const screenshot=async(id)=>{
    await page.evaluate(()=>{
      document.querySelectorAll('.manual-number').forEach(x=>x.remove());
      const labels=[...document.querySelectorAll('nav, h1, main h2, #root h2, #root form')].filter(el=>el.offsetWidth&&el.getBoundingClientRect().top>=10&&el.getBoundingClientRect().bottom<970);
      const markers=[...new Set([labels.find(x=>x.tagName==='NAV'),labels.find(x=>/^H[12]$/.test(x.tagName)),labels.find(x=>x.tagName==='FORM')].filter(Boolean))];
      markers.forEach((el,index)=>{
        const rect=el.getBoundingClientRect(), tag=document.createElement('span');
        tag.className='manual-number';tag.textContent=index+1;
        Object.assign(tag.style,{position:'fixed',zIndex:'999',left:Math.max(2,rect.left-15)+'px',top:Math.max(2,rect.top-18)+'px',background:'#123e79',color:'#fff',border:'2px solid #fff',borderRadius:'50%',height:'23px',width:'23px',textAlign:'center',font:'bold 14px/19px Arial',pointerEvents:'none'});
        tag.title=(el.tagName==='NAV'?'Admin navigation':el.tagName==='FORM'?'Visible settings form':el.innerText);
        document.body.append(tag);
      });
    });
    const issue=await page.$eval('#fixture-error',el=>el.textContent).catch(()=>null);
    const markers=await page.$$eval('.manual-number',els=>els.map(el=>el.title));
    if(issue||!markers.length) return evidence.push({id,issue:issue||'No ready view'});
    await page.screenshot({path:root+'admin-'+id+'.png',captureBeyondViewport:false});
    evidence.push({id,markers});
  };
  for(const [id,[component]] of Object.entries(pages)){
    if(process.argv.length>2&&!process.argv.slice(2).includes(id)) continue;
    try{
      await page.goto('about:blank');
      await page.goto(origin+'/docs/manuals/source/fixture.html?page='+id,{waitUntil:'domcontentloaded',timeout:10000});
      await page.waitForSelector('nav',{timeout:5000});
      await new Promise(r=>setTimeout(r,380));
      if(id==='manual'){
        const download = await page.waitForSelector('a.admin-manual-download');
        const href = await download.evaluate(link => link.href);
        assert.equal(await download.evaluate(link => link.download), 'Onlibry_Complete_Admin_User_Manual.pdf');
        const response = await fetch(href);
        assert.ok(response.ok);
        assert.deepEqual(Buffer.from(await response.arrayBuffer()), fs.readFileSync('docs/manuals/Onlibry_Complete_Admin_User_Manual.pdf'));
        assert.ok(await page.$$eval('.admin-manual-content pre', blocks => blocks.length >= 23));
        assert.equal(await page.$eval('#root nav > a:last-child', link => link.textContent.trim()), 'User Manual');
        await page.click('.admin-manual-index a[href="#chapter-3"]');
        await page.waitForFunction(() => new URL(location.href).hash === '#chapter-3'
          && document.querySelector('#chapter-3').getBoundingClientRect().top < 300);
        await page.evaluate(() => window.scrollTo(0, 0));
        await screenshot('manual');
        await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});
        await page.waitForSelector('a.admin-manual-download');
        const mobile = await page.evaluate(() => ({
          width: document.documentElement.clientWidth,
          scrollWidth: document.documentElement.scrollWidth,
          overflowing: [...document.querySelectorAll('#root *')]
            .filter(el => el.getBoundingClientRect().right > document.documentElement.clientWidth + 1
              && !el.closest('.manual-table, pre, [class*="-translate-x-full"]'))
            .slice(0, 8).map(el => [el.tagName, el.className, Math.round(el.getBoundingClientRect().right)])
        }));
        assert.ok(mobile.width === 390 && mobile.scrollWidth <= mobile.width + 1, JSON.stringify(mobile));
        await page.click('button[aria-label="Admin menu"]');
        assert.equal(await page.$eval('nav.p-2 > a:last-child', link => link.textContent.trim()), 'User Manual');
        await page.click('nav.p-2 > a:last-child');
        await screenshot('manual-mobile');
        await page.setViewport({width:1440,height:980});
        console.log('Manual desktop and mobile, chapter links and exact PDF bytes verified');
        continue;
      }
      await screenshot(id);
      const click = async text => {
        await page.evaluate(text=>[...document.querySelectorAll('button,summary')].find(el=>el.innerText.trim()===text)?.click(),text);
        await new Promise(r=>setTimeout(r,300));
      };
      if(id==='activity'){await click('Delete');await screenshot('activity-confirm');}
      if(id==='exam'){
        await click('Create New Exam');
        await screenshot('exam-create');
        const example=process.env.ONLIBRY_EXAM_JSON_FIXTURE || 'docs/manuals/examples/exam-full-draft.json';
        const expected=JSON.parse(fs.readFileSync(example,'utf8').replace(/^\uFEFF/,''));
        const picker=await page.waitForSelector('input[type="file"][accept=".json,application/json"]');
        const mutations=[];
        page.on('request',request=>{
          if(new URL(request.url()).pathname==='/api/examenginex' && request.method()==='POST'){
            mutations.push(JSON.parse(request.postData() || '{}').action);
          }
        });
        await picker.uploadFile(example);
        await page.waitForFunction(title=>[...document.querySelectorAll('main input, #root input')]
          .some(input=>input.value===title),{},expected.title);
        await click('Preview and Publish');
        await page.waitForFunction(count=>document.body.innerText.includes(count+' questions ·'),{},expected.questions.length);
        assert.deepEqual(mutations, [], 'Local exam import must not call the ExamEngineX API');
        console.log(`Imported ${expected.questions.length} questions from JSON into the exam editor.`);
      }
      if(id==='subscription'){await click('Plan Manager');await screenshot('subscription-plans');}
      if(id==='post-centric'){await click('Automation settings');await screenshot('insta-automation');}
      if(id==='current'){
        await page.evaluate(()=>[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='automation')?.click());
        await new Promise(r=>setTimeout(r,460));
        await screenshot('current-automation');
      }
      if(id==='studio'){
        await page.evaluate(()=>[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='New template')?.click());
        await new Promise(r=>setTimeout(r,400));
        await screenshot('studio-editor');
      }
      if(id==='pdf'){
        await page.evaluate(()=>document.querySelector('#root details')?.setAttribute('open',''));
        await screenshot('pdf-properties');
      }
    } catch(e){
      evidence.push({id,issue:e.name+': '+e.message.slice(0,180)});
      if (id === 'manual' || id === 'exam') process.exitCode = 1;
    }
    console.log(id, evidence.at(-1)?.issue||'captured');
  }
}finally{
  const old=fs.existsSync(source+'screenshot-evidence.json')?JSON.parse(fs.readFileSync(source+'screenshot-evidence.json','utf8')):[];
  const captures = new Map([...old,...evidence].map(item => [item.id,item]));
  fs.writeFileSync(source+'screenshot-evidence.json',JSON.stringify([...captures.values()],null,2));
  await browser.close();
  await vite.close();
}
