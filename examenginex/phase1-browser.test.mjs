import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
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
const host='https://examenginex.mdhabibul12212141.workers.dev';
Object.assign(process.env,{EXAM_STUDENT_CUTOVER:'true',
 EXAM_ENGINE_URL:host,EXAM_GATEWAY_SECRET:secret,
 SUBSCRIPTION_GATEWAY_SECRET:'fixture-subscription-gateway',
 FIREBASE_PROJECT_ID:'examenginex-browser-fixture',
 FIREBASE_CLIENT_EMAIL:'fixture@examenginex-browser-fixture.iam.gserviceaccount.com',
 FIREBASE_PRIVATE_KEY:generateKeyPairSync('rsa',{modulusLength:2048,
  privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}}).privateKey});
const {default:gateway}=await import('../lib/examenginex-public.js');
const {auth,firestore}=await import('../lib/firebase-admin.js');
auth.verifyIdToken=async (token, checkRevoked)=>{
  assert.equal(checkRevoked,true);
  if (!['paid-owner','other-user'].includes(token)) throw Error('Invalid local identity');
  return {uid:token};
};
firestore.collection=name=>{
  assert.equal(name,'entitlementGrants');
  return {where:()=>({get:async()=>({docs:[]})})};
};
let active=candidate;
globalThis.fetch=async(url,init)=>{
  const target=new URL(url);
  if(target.origin==='https://onlibry-subscriptionx.mdhabibul12212141.workers.dev'){
    assert.equal(target.searchParams.get('action'),'evaluate_access');
    const body=JSON.parse(init.body);
    return Response.json({decision:{allowed:init.headers['X-User-Id']==='paid-owner'&&body.resourceId==='paid'}});
  }
  assert.equal(target.origin,host);
  return active.fetch(new Request(url,init),env);
};
for(const [kind,paperId,free] of [['mock','mock',true],['quiz','quiz',true],['mock','paid',false]]){
  const paper={kind,paperId,slug:paperId,title:'Browser '+paperId,free,origin:'ai',expectedQuestions:1,durationSeconds:600,
   metadata:free?{}:{price:30},
   scheme:{scoreFloor:'none',default:{correct:1,incorrect:0,unanswered:0},sections:[{id:'s',title:'Section'}]},
   questions:[{id:'q',sectionId:'s',text:'Browser fixture question',options:[{id:'A',text:'Fixture option one'},{id:'B',text:'Fixture option two'}],correctOptionId:'A',reviewStatus:'approved'}]};
  const post=async(path,body)=>candidate.fetch(new Request(host+path,{method:'POST',headers:{Authorization:'Bearer '+secret},body:JSON.stringify(body)}),env);
  const draft=await post('/admin/drafts',paper);
  const data=await draft.json();assert.equal(draft.status,200,JSON.stringify(data));
  assert.equal((await post('/admin/publish',{versionId:data.versionId,approved:true})).status,200);
}
async function invoke(body,headers={},method='POST',query={}){
  let status=200,payload;
  const res={setHeader(){},status(n){status=n;return this},json(x){payload=x;return this}};
  await gateway({method,query,body,headers},res);
  return {status,payload};
}
const startPaid={action:'start',data:{kind:'mock',paperId:'paid',attemptId:randomUUID()}};
assert.equal((await invoke(startPaid)).status,403);
assert.equal((await invoke(startPaid,{authorization:'Bearer other-user'})).status,403);
const owner={authorization:'Bearer paid-owner'};
const opened=await invoke(startPaid,owner);
assert.equal(opened.status,200,JSON.stringify(opened.payload));
assert.equal(opened.payload.id,startPaid.data.attemptId);
assert.equal(opened.payload.questions[0].correctOptionId,undefined);
const lookup={action:'attempt',id:opened.payload.id};
assert.equal((await invoke({}, {authorization:'Bearer other-user'},'GET',lookup)).status,404);
assert.equal((await invoke({},owner,'GET',lookup)).payload.id,opened.payload.id);
sql.prepare('DELETE FROM exam_attempts WHERE id=?').run(opened.payload.id);
console.log('Paid start requires the verified owner and exact entitlement; another account cannot resume it');
const browser=await puppeteer.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true,args:['--disable-gpu']});
try {
 for (const [kind,width] of [['mock',1366],['quiz',390]]) {
  const page=await browser.newPage();await page.setViewport({width,height:850,isMobile:width<600});
  let failNextCatalog=true;
  await page.setRequestInterception(true);
  page.on('request',async req=>{
    const u=new URL(req.url());
    if(u.origin!=='http://localhost:18457') return req.abort();
    if(u.pathname==='/api/exam-engine'){
      if(u.searchParams.get('action')==='catalog'&&failNextCatalog){
        failNextCatalog=false;
        return req.respond({status:502,contentType:'application/json',body:JSON.stringify({error:'Fixture outage'})});
      }
      const {status,payload}=await invoke(JSON.parse(req.postData()||'{}'),req.headers(),req.method(),Object.fromEntries(u.searchParams));
      return req.respond({status,contentType:'application/json',body:JSON.stringify(payload)});
    }
    if(u.pathname.startsWith('/api/'))return req.respond({contentType:'application/json',body:'{}'});
    const path=u.pathname.startsWith('/assets/')?u.pathname.slice(1):'renderx-template.html';
    const type=path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.html')?'text/html':'application/octet-stream';
    return req.respond({contentType:type,body:readFileSync(new URL('../dist/'+path,base))});
  });
  await page.goto('http://localhost:18457/'+(kind==='mock'?'mock-tests':'quizzes'));
  await page.waitForFunction(()=>document.querySelector('[role="alert"]')?.textContent.includes('Could not load'));
  await page.evaluate(()=>[...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='Retry').click());
  await page.waitForFunction(text=>document.body.innerText.toLowerCase().includes(text),{},'browser '+kind);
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
  console.log(kind,width,'catalog retry, autosave, Worker rollback, resume and submission passed');
  await page.close();
 }
} finally {await browser.close();sql.close();}

