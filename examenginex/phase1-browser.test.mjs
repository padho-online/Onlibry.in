import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import puppeteer from 'puppeteer-core';
import candidate from './worker.js';

const base = new URL('./', import.meta.url);
const oldSource = execFileSync('git',['show','a214d9a:examenginex/worker.js'],{encoding:'utf8'})
  .replace(/from '([.][^']+)'/g, (_,path)=>'from '+JSON.stringify(new URL(path,base).href));
const previous = (await import('data:text/javascript;base64,'+Buffer.from(oldSource).toString('base64'))).default;
const sql = new DatabaseSync(':memory:');
for(const name of readdirSync(new URL('migrations/',base)).filter(n=>n.endsWith('.sql')).sort())
  sql.exec(readFileSync(new URL('migrations/'+name,base),'utf8'));
const db = {prepare:query=>({bind:(...params)=>({
  first:async()=>sql.prepare(query).get(...params)??null,
  all:async()=>({results:sql.prepare(query).all(...params)}),
  run:()=>({meta:{changes:sql.prepare(query).run(...params).changes}})
})}),batch:async statements=>{
  sql.exec('BEGIN');
  try{const results=statements.map(s=>s.run());sql.exec('COMMIT');return results;}
  catch(e){sql.exec('ROLLBACK');throw e;}
}};
const secret='browser-local-fixture-000000000000';
const env={EXAMS:db,EXAM_GATEWAY_SECRET:secret};
const host='https://examenginex-verification.mdhabibul12212141.workers.dev';
Object.assign(process.env,{VERCEL_ENV:'preview',ONLIBRY_FRESH_COMMERCIAL:'true',
 EXAM_ENGINE_URL:host,VERIFICATION_EXAM_GATEWAY_SECRET:secret});
const {default:gateway}=await import('../lib/examenginex-public.js');
let active=candidate;
globalThis.fetch=async(url,init)=>{
  assert.equal(new URL(url).origin,host);
  return active.fetch(new Request(url,init),env);
};
for(const kind of ['mock','quiz']){
  const paper={kind,paperId:kind,slug:kind,title:'Browser '+kind,free:true,origin:'ai',expectedQuestions:1,durationSeconds:600,
   scheme:{scoreFloor:'none',default:{correct:1,incorrect:0,unanswered:0},sections:[{id:'s',title:'Section'}]},
   questions:[{id:'q',sectionId:'s',text:'Browser fixture question',options:[{id:'A',text:'Fixture option one'},{id:'B',text:'Fixture option two'}],correctOptionId:'A',reviewStatus:'approved'}]};
  const post=async(path,body)=>candidate.fetch(new Request(host+path,{method:'POST',headers:{Authorization:'Bearer '+secret},body:JSON.stringify(body)}),env);
  const draft=await post('/admin/drafts',paper);
  const data=await draft.json();assert.equal(draft.status,200,JSON.stringify(data));
  assert.equal((await post('/admin/publish',{versionId:data.versionId,approved:true})).status,200);
}
const browser=await puppeteer.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true,args:['--disable-gpu']});
try {
 for (const [kind,width] of [['mock',1366],['quiz',390]]) {
  const page=await browser.newPage();await page.setViewport({width,height:850,isMobile:width<600});
  await page.setRequestInterception(true);
  page.on('request',async req=>{
    const u=new URL(req.url());
    if(u.origin!=='http://localhost:18457') return req.abort();
    if(u.pathname==='/api/exam-engine'){
      let status=200,payload;
      const res={setHeader(){},status(n){status=n;return this},json(x){payload=x;return this}};
      await gateway({method:req.method(),query:Object.fromEntries(u.searchParams),body:JSON.parse(req.postData()||'{}'),headers:req.headers()},res);
      return req.respond({status,contentType:'application/json',body:JSON.stringify(payload)});
    }
    if(u.pathname.startsWith('/api/'))return req.respond({contentType:'application/json',body:'{}'});
    const path=u.pathname.startsWith('/assets/')?u.pathname.slice(1):'renderx-template.html';
    const type=path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.html')?'text/html':'application/octet-stream';
    return req.respond({contentType:type,body:readFileSync(new URL('../dist/'+path,base))});
  });
  await page.goto('http://localhost:18457/'+(kind==='mock'?'mock-test':'quiz')+'/'+kind);
  try {await page.waitForFunction(()=>document.body.innerText.includes('Fixture option one'),{timeout:20000});}
  catch(e){console.error((await page.evaluate(()=>document.body.innerText)).slice(-800));throw e;}
  await page.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Fixture option one')).click());
  for(let n=0;n<30&&!sql.prepare("SELECT id FROM exam_attempts WHERE json_extract(answers,'$.q')='A' AND submitted_at IS NULL").get();n++)
    await new Promise(r=>setTimeout(r,200));
  const attempt=sql.prepare('SELECT * FROM exam_attempts WHERE submitted_at IS NULL ORDER BY started_at DESC LIMIT 1').get();
  assert.equal(JSON.parse(attempt.answers).q,'A');
  for(const version of [previous,candidate]){
    active=version;await page.reload();
    await page.waitForFunction(()=>document.body.innerText.includes('Fixture option one'));
    const resumed=sql.prepare('SELECT * FROM exam_attempts WHERE id=?').get(attempt.id);
    assert.equal(resumed.expires_at,attempt.expires_at);assert.equal(resumed.answers,attempt.answers);
    assert.equal(sql.prepare('SELECT COUNT(*) n FROM exam_attempts WHERE submitted_at IS NULL').get().n,1);
  }
  const clickButton = label => page.evaluate(text=>{
    const button=[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===text);
    if (!button) throw Error('Missing button '+text);
    button.click();
  },label);
  await clickButton(kind==='mock'?'Submit Exam':'Submit Quiz');
  await page.waitForFunction(()=>document.body.innerText.includes('Confirm Submit'));
  await clickButton('Confirm Submit');
  await page.waitForFunction(()=>location.pathname.endsWith('-results'));
  const submitted=sql.prepare('SELECT submitted_at,score FROM exam_attempts WHERE id=?').get(attempt.id);
  assert.ok(submitted.submitted_at);
  assert.equal(JSON.parse(submitted.score).score,1);
  console.log(kind,width,'autosave, reload, previous Worker, candidate resume and submission passed');
  await page.close();
 }
} finally {await browser.close();sql.close();}

