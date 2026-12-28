import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import puppeteer from 'puppeteer-core';
import {auth} from '../lib/firebase-admin.js';

// A real Firebase sign-in and a read-only production portal visit. This fixture
// creates its own short-lived account and never opens checkout.
const origin = 'https://onlibry.in';
const uid = 'subscriptionx-audit-' + randomUUID();
const config = {apiKey:process.env.VITE_FIREBASE_API_KEY?.trim(),
  authDomain:process.env.VITE_FIREBASE_AUTH_DOMAIN, projectId:process.env.FIREBASE_PROJECT_ID};
assert.ok(config.apiKey && config.projectId && process.env.BROWSER_EXECUTABLE);
const liveGrant=process.env.SUBSCRIPTIONX_FIXTURE_GRANT==='1';
const paper='audit-'+randomUUID();
const fixtureId='audit_'+randomUUID();
function fixtureSql(sql) {
  execFileSync(process.execPath,[process.env.WRANGLER_CLI,'d1','execute','onlibry-subscriptionx-db',
    '--config','subscriptionx/wrangler.toml','--remote','--command',sql],{stdio:'pipe',timeout:90000});
}
let browser;
let created = false;
try {
  await auth.createUser({uid});
  created = true;
  if(liveGrant) fixtureSql(`INSERT INTO sub_explanation_permissions
    (id,user_id,resource_type,resource_id,source_id,starts_at,expires_at,status,created_at,updated_at)
    VALUES ('${fixtureId}','${uid}','mock_explanation','${paper}','portal-test',unixepoch()*1000,
      (unixepoch()+900)*1000,'active',unixepoch()*1000,unixepoch()*1000)`);
  browser = await puppeteer.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true});
  for (const width of [1366,390]) {
    const context = await browser.createBrowserContext();
    try {
      const page = await context.newPage();
      await page.setViewport({width,height:844,isMobile:width===390});
      await page.goto(origin,{waitUntil:'domcontentloaded'});
      assert.equal(new URL(page.url()).origin,origin);
      for (const module of ['app','auth']) {
        const path=fileURLToPath(new URL('../node_modules/firebase/firebase-'+module+'-compat.js',import.meta.url));
        await page.addScriptTag({path});
      }
      await page.evaluate(async (config,token) => {
        const app=window.firebase.initializeApp(config);
        await app.auth().signInWithCustomToken(token);
      },config,await auth.createCustomToken(uid));
      const response=page.waitForResponse(r=>r.url().startsWith(origin+'/api/subscriptionx?') &&
        new URL(r.url()).searchParams.get('action')==='my_subscriptions',{timeout:45000});
      await page.goto(origin+'/my-subscriptions',{waitUntil:'domcontentloaded'});
      assert.equal((await response).status(),200);
      await page.waitForFunction(text=>document.body.innerText.includes(text),{},
        liveGrant?'Included exam scopes: Mock tests':'No independent benefits are active.');
      if(liveGrant){
        const result=await (await response).request().headers();
        const decisions=await page.evaluate(async (authorization,paper)=>{
          const checks=[];
          for(const [kind,id] of [['mock',paper],['quiz',paper],['mock',paper+'-other']]){
            const url='/api/subscriptionx?'+new URLSearchParams({action:'explanation_status',kind,paperId:id});
            const response=await fetch(url,{headers:{Authorization:authorization},cache:'no-store'});
            const body=await response.json();
            checks.push([response.status,body.purchased]);
          }
          const denied=await fetch('/api/subscriptionx?action=my_subscriptions',{cache:'no-store'});
          return {checks,guest:denied.status};
        },result.authorization,paper);
        assert.deepEqual(decisions,{checks:[[200,true],[200,false],[200,false]],guest:401});
      }
      console.log(width+'px authenticated portal passed');
    } finally { await context.close(); }
  }
} finally {
  await browser?.close();
  try {
    if(created && liveGrant) fixtureSql(`DELETE FROM sub_explanation_permissions WHERE id='${fixtureId}' AND user_id='${uid}' AND source_id='portal-test'`);
  } finally { if (created) await auth.deleteUser(uid); }
}
