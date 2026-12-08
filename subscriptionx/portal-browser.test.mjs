import assert from 'node:assert/strict';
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
let browser;
let created = false;
try {
  await auth.createUser({uid});
  created = true;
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
      await page.waitForFunction(()=>document.body.innerText.includes('No independent benefits are active.'));
      console.log(width+'px authenticated portal passed');
    } finally { await context.close(); }
  }
} finally {
  await browser?.close();
  if (created) await auth.deleteUser(uid);
}
