import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import puppeteer from 'puppeteer-core';
import deliveryWorker from '../file-worker/worker.js';
import { DEFAULT_CONFIG } from '../src/adsmanagerx/config.js';
import { auth, firestore } from '../lib/firebase-admin.js';

const staging='https://onlibry-algorithmx-staging.mdhabibul12212141.workers.dev';
assert.equal(process.env.SUBSCRIPTION_WORKER_URL,staging);
assert.ok(process.env.SUBSCRIPTION_GATEWAY_SECRET && process.env.VITE_FIREBASE_API_KEY);
const fixtureSecret='local-pdf-fixture-'+randomUUID();
process.env.FILE_DELIVERY_SECRET=fixtureSecret;
process.env.INDEXX_ADMIN_UIDS='algorithmx-stage-admin-20261208';
process.env.ONLIBRY_FRESH_COMMERCIAL='false';
const {default:gateway}=await import('../lib/subscriptionx-core.js');
const pdf=await PDFDocument.create();
for (let i=0;i<11;i++) pdf.addPage().drawText('AlgorithmX acceptance page '+(i+1));
const bytes=await pdf.save();
const fileOrigin='https://onlibry.mdhabibul12212141.workers.dev';
const paid={id:'algorithmx-paid-fixture',price:10,is_premium:1,show_on_website:1,name:'Staging paid PDF'};
const free={id:'algorithmx-free-fixture',price:0,is_premium:0,show_on_website:1,name:'Staging free PDF'};
const object={size:bytes.length,etag:'fixture',httpEtag:'"fixture"'};
const deliveryEnv={
  FILE_ADMIN_DISABLED:'true',FILE_FOLDER_SCOPES:'false',FILE_DELIVERY_SECRET:fixtureSecret,
  CATALOG:{prepare:()=>({bind:id=>({all:async()=>({results:[paid,free].filter(f=>f.id===id).map(f=>({...f,objectKey:f.id}))})})})},
  MY_BUCKET:{head:async()=>object,get:async(_key,opts)=>({body:opts.range?bytes.slice(opts.range.offset,opts.range.offset+opts.range.length):bytes})}
};
const actualFetch=globalThis.fetch;
globalThis.fetch=(input,init)=>{
  const url=new URL(input instanceof Request?input.url:input);
  return url.origin===fileOrigin ? deliveryWorker.fetch(new Request(input,init),deliveryEnv) : actualFetch(input,init);
};
const dist=resolve('dist');
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  const write=payload=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(payload));};
  if (['/api/subscriptionx','/api/loggerx'].includes(url.pathname)) {
    try {
      req.query=Object.fromEntries(url.searchParams);
      const chunks=[];
      for await(const chunk of req) chunks.push(chunk);
      req.body=chunks.length?JSON.parse(Buffer.concat(chunks)):undefined;
      res.status=code=>{res.statusCode=code;return res;};
      res.json=write;res.send=body=>res.end(body);
      await gateway(req,res);
    } catch {res.statusCode=500;write({error:'Acceptance gateway failed'});}
    return;
  }
  if (url.pathname==='/api/adsmanagerx') return write({...DEFAULT_CONFIG,enabled:true,
    placements:Object.fromEntries(Object.keys(DEFAULT_CONFIG.placements).map(key=>[key,key==='pdf_reader_inline']))});
  if (url.pathname.startsWith('/api/')) return write([]);
  const requested=resolve(dist,'.'+url.pathname);
  const path=requested.startsWith(dist+sep)&&existsSync(requested)&&statSync(requested).isFile()
    ? requested : resolve(dist,'renderx-template.html');
  const mime={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html'};
  res.setHeader('Content-Type',mime[extname(path)]||'application/octet-stream');
  createReadStream(path).pipe(res);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const owner='algorithmx-stage-admin-20261208';
const reader='algorithmx-stage-reader-'+randomUUID();
const second='algorithmx-stage-reader-'+randomUUID();
const users=[];
const createdProfiles=[];
const profile=firestore.collection('users').doc(owner);
const base='/api/subscriptionx';

async function sign(uid) {
  const authToken=await auth.createCustomToken(uid);
  const res=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key='+
    encodeURIComponent(process.env.VITE_FIREBASE_API_KEY.trim()),{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({token:authToken,returnSecureToken:true}),signal:AbortSignal.timeout(12000)});
  assert.ok(res.ok,'Firebase test sign-in failed with '+res.status);
  return (await res.json()).idToken;
}

async function req(action,{authToken,body,query={},expected=200,path=base}={}) {
  const params=new URLSearchParams({action,...query});
  const response=await fetch(origin+path+'?'+params,{
    method:body?'POST':'GET',headers:{...(authToken?{Authorization:'Bearer '+authToken}:{}),'Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(18000)
  });
  const payload=await response.json();
  assert.equal(response.status,expected,action+' response status · '+String(payload.error||''));
  return payload;
}

try {
  assert.equal((await profile.get()).exists,false,'Fixture profile already exists');
  for (const uid of [owner,reader,second]) { await auth.createUser({uid});users.push(uid); }
  await profile.create({isAdmin:true,displayName:'AlgorithmX staging acceptance'});
  createdProfiles.push(profile);
  for (const uid of [reader,second]) {
    const row=firestore.collection('users').doc(uid);
    await row.create({isAdmin:false,subscription:{isActive:false}});
    createdProfiles.push(row);
  }
  const [admin,deviceA,deviceB,other]=await Promise.all([sign(owner),sign(reader),sign(reader),sign(second)]);
  await req('admin_algorithm_settings',{authToken:other,expected:403});
  const original=await req('admin_algorithm_settings',{authToken:admin});
  assert.equal(typeof original.config.enabled,'boolean');
  await req('admin_algorithm_settings',{authToken:admin,body:{...original.config,enabled:true,mode:'automatic'}});
  const preview=await req('admin_algorithm_preview',{authToken:admin,query:{profile:'ssc'}});
  assert.ok(preview.recommended.length>0);
  console.log('Authenticated admin read, save, preview and non-admin rejection passed.');
  const guest=await req('algorithm_discover',{query:{scope:'files'}});
  const file=guest.recommended.find(x=>x.type==='file') || guest.latest[0];
  assert.ok(file?.id,'Published file fixture missing');
  const event={event_id:randomUUID(),event_type:'file_view',module:'files',resource_type:'file',
    resource_id:file.id,timestamp:Date.now(),session_id:'algorithmx-staging-fixture'};
  await req('log_event',{authToken:deviceA,path:'/api/loggerx',body:[event]});
  const report=await req('admin_algorithm_settings',{authToken:admin});
  assert.ok(report.metrics.profiles>original.metrics.profiles,'LoggerX batch did not materialize an interest profile');
  const receipt=await req('log_event',{authToken:deviceA,path:'/api/loggerx',body:[event]});
  assert.equal(receipt.ingested,0);
  await req('algorithm_progress',{authToken:deviceA,body:{id:file.id,page:4,total:20}});
  const query={scope:'progress',id:file.id};
  assert.equal((await req('algorithm_discover',{authToken:deviceB,query})).progress.page,4);
  assert.equal((await req('algorithm_discover',{authToken:other,query})).progress,null);
  console.log('Separately signed-in sessions restored owned reading progress. LoggerX idempotence and cross-account isolation passed.');
  {
    const pre=await req('evaluate_access',{authToken:deviceA,body:{resourceType:'file',resourceId:paid.id}});
    assert.equal(pre.decision.allowed,false);
    await req('admin_grant_access',{authToken:admin,body:{userId:reader,resourceType:'file',resourceId:paid.id,days:1,adFree:true,downloadAllowed:true}});
    const decision=await req('evaluate_access',{authToken:deviceA,body:{resourceType:'file',resourceId:paid.id}});
    assert.equal(decision.decision.allowed,true);
    const unauthorized=await req('evaluate_access',{authToken:other,body:{resourceType:'file',resourceId:paid.id}});
    assert.equal(unauthorized.decision.allowed,false);
    console.log('Paid-file entitlement accepted only for its staged owner.');
    const delivery=await req('file_delivery',{authToken:deviceA,body:{id:paid.id,mode:'view'}});
    assert.ok(delivery.url);
    assert.equal((await fetch(delivery.url,{method:'HEAD'})).status,200);
    assert.equal((await fetch(fileOrigin+'/view/'+paid.id,{method:'HEAD'})).status,403);
    await req('file_delivery',{authToken:other,body:{id:paid.id,mode:'view'},expected:403});
    console.log('Paid delivery issued only for the account holding the staged entitlement.');
    if (process.env.ALGORITHMX_TEST_BROWSER) {
      const browser=await puppeteer.launch({executablePath:process.env.ALGORITHMX_TEST_BROWSER,headless:true});
      try {
        async function openSignedBrowser(width,uid) {
          const context=await browser.createBrowserContext();
          const page=await context.newPage();
          await page.setViewport({width,height:850});
          await page.setRequestInterception(true);
          page.on('request',async request=>{
            const url=new URL(request.url());
            if (url.origin===fileOrigin) {
              const r=await deliveryWorker.fetch(new Request(url,{method:request.method(),headers:request.headers()}),deliveryEnv);
              await request.respond({status:r.status,headers:Object.fromEntries(r.headers),body:Buffer.from(await r.arrayBuffer())});
            } else if (url.origin===origin || /(^|\.)googleapis\.com$/.test(url.hostname) && !url.hostname.includes('ads')) {
              await request.continue();
            } else await request.abort();
          });
          await page.goto(origin,{waitUntil:'domcontentloaded'});
          for (const mod of ['app','auth']) await page.addScriptTag({path:fileURLToPath(new URL('../node_modules/firebase/firebase-'+mod+'-compat.js',import.meta.url))});
          const firebase={apiKey:process.env.VITE_FIREBASE_API_KEY.trim(),authDomain:process.env.VITE_FIREBASE_AUTH_DOMAIN,
            projectId:process.env.VITE_FIREBASE_PROJECT_ID};
          await page.evaluate(async (config,token)=>{
            const app=window.firebase.initializeApp(config);
            await app.auth().signInWithCustomToken(token);
          },firebase,await auth.createCustomToken(uid));
          return {context,page};
        }
        const adminBrowser=await openSignedBrowser(1366,owner);
        await adminBrowser.page.goto(origin+'/admin/algorithmx',{waitUntil:'domcontentloaded'});
        await adminBrowser.page.waitForFunction(()=>[...document.querySelectorAll('h1')].some(element=>element.innerText==='AlgorithmX'),{timeout:20000});
        await adminBrowser.page.waitForFunction(()=>document.body.innerText.includes('Recommendation preview'));
        await adminBrowser.context.close();
        console.log('Authenticated Admin Dashboard loaded AlgorithmX settings.');
        for (const width of [1366,390]) {
          const {context,page}=await openSignedBrowser(width,reader);
          await page.goto(origin+'/viewer/'+paid.id,{waitUntil:'domcontentloaded'});
          await page.waitForFunction(()=>document.querySelector('.fixed canvas'),{timeout:20000});
          if (width===1366) {
            const saved=page.waitForResponse(r=>r.url().includes('action=algorithm_progress')&&r.status()===200,{timeout:12000});
            await page.$eval('input[aria-label="Page number"]',element=>{element.focus();element.select();});
            await page.keyboard.type('2');
            await page.keyboard.press('Enter');
            await saved;
          } else {
            await page.waitForFunction(()=>document.body.innerText.includes('Page 2 / 11'),{timeout:12000});
            console.log('A fresh browser context reopened the signed-in PDF on page 2.');
          }
          assert.equal(await page.$$eval('.fixed [data-ad-state]',rows=>rows.length),0);
          await page.goto(origin+'/viewer/'+free.id,{waitUntil:'domcontentloaded'});
          await page.waitForFunction(()=>document.querySelector('.fixed [data-ad-state]'),{timeout:18000});
          await context.close();
          console.log(width+'px signed-in paid PDF had no ads; free PDF mounted the configured ad slots.');
        }
      } finally { await browser.close(); }
    }
  }
} finally {
  try {
    await Promise.all(createdProfiles.map(row=>row.delete()));
    await Promise.all(users.map(uid=>auth.deleteUser(uid)));
  } finally { server.close(); }
}
