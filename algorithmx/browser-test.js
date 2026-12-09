import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

let mode='enabled';
const item={id:'sample',type:'file',name:'AlgorithmX fixture file',path:'/viewer/sample',category:'Math',price:29,is_premium:0};
const payload={success:true,enabled:true,recommended:[item],reading:[{...item,page:2,total:5}],recent:[],
  trending:[item],latest:[item],exams:[],categories:['Math'],sections:['learning','recommended','trending','latest'],collections:['fixture']};
const collection={id:'fixture',slug:'fixture',name:'Mathematics practice',category:'Math',total:1,free:1,paid:0};
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    res.setHeader('Content-Type','application/json');
    if (['algorithm_discover','algorithm_guest_discover'].includes(url.searchParams.get('action'))) {
      if (mode==='failure') res.statusCode=503;
      return res.end(JSON.stringify(mode==='enabled'?payload:{success:mode!=='failure',enabled:false}));
    }
    return res.end(JSON.stringify(url.pathname==='/api/render'?[]:{success:true,files:[],pagination:{}}));
  }
  const asset=path.resolve('dist','.'+url.pathname);
  const file=asset.startsWith(path.resolve('dist')+path.sep)&&fs.existsSync(asset)&&fs.statSync(asset).isFile()
    ? asset : 'dist/renderx-template.html';
  const types={'.js':'text/javascript','.css':'text/css','.mjs':'text/javascript','.html':'text/html','.woff2':'font/woff2'};
  res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});

let browser;
try {
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  browser=await puppeteer.launch({executablePath:process.env.ALGORITHMX_TEST_BROWSER,headless:true,args:['--no-sandbox']});
  const page=await browser.newPage();
  page.on('pageerror',error=>console.error('Browser fixture:',error.message));
  await page.setRequestInterception(true);
  page.on('request',request=>{
    const url=new URL(request.url());
    if(url.origin===origin)return request.continue();
    if(url.pathname.startsWith('/api/collections')){
      const data=url.pathname === '/api/collections/fixture'
        ? {collection,files:[{...item,price:0,tags:'Math'}],related:[],page:1,next:false}
        : {collections:[collection],standalone:[],page:1,next:false};
      return request.respond({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(data)});
    }
    if(url.pathname==='/api/files')return request.respond({
      status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},
      body:JSON.stringify({success:true,files:[],pagination:{total:0,totalPages:0}})
    });
    return request.abort();
  });
  for (const width of [390,1366]) {
    await page.setViewport({width,height:850});
    await page.goto(origin);
    await page.waitForFunction(()=>document.body.innerText.includes('Recommended for You'));
    assert.ok(await page.evaluate(()=>document.body.innerText.includes('Continue Learning') &&
      document.body.innerText.includes('Free') && !document.body.innerText.includes('₹29') &&
      !document.body.innerText.includes('Explore Your Interests')));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.goto(origin+'/files');
    await page.waitForFunction(()=>document.body.innerText.includes('Mathematics practice'));
    assert.ok(await page.$('button[aria-pressed="true"]'));
    await page.click('a[href="/files/collections/fixture"]');
    await page.waitForFunction(()=>document.body.innerText.includes('AlgorithmX fixture file'));
    await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.innerText==='Save collection'&&!b.disabled));
    await page.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.innerText==='Save collection').click());
    await page.waitForFunction(()=>document.body.innerText.includes('Remove from saved'));
    await page.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.innerText==='Remove from saved').click());
    await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.innerText==='Save collection'&&!b.disabled));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.goto(origin+'/files');
    await page.waitForFunction(()=>document.body.innerText.includes('All Files'));
    await page.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.innerText==='All Files').click());
    await page.waitForFunction(()=>document.body.innerText.includes('Browse folders'));
  }
  for (mode of ['disabled','failure']) {
    await page.goto(origin+'/files');
    await page.waitForFunction(()=>document.querySelector('input[type=search]'));
    await page.waitForFunction(()=>document.body.innerText.includes('Mathematics practice'));
  }
  console.log('Desktop and mobile homepage, library, collection detail, guest save and disabled/503 fallback passed.');
} finally {
  await browser?.close();
  server.close();
}
