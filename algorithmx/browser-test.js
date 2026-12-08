import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

let mode='enabled';
const item={id:'sample',type:'file',name:'AlgorithmX fixture file',path:'/viewer/sample',category:'Math'};
const payload={success:true,enabled:true,recommended:[item],reading:[{...item,page:2,total:5}],recent:[],
  trending:[item],latest:[item],exams:[],categories:['Math'],sections:['learning','recommended','trending','latest']};
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    res.setHeader('Content-Type','application/json');
    if (url.searchParams.get('action')==='algorithm_discover') {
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
  await page.setRequestInterception(true);
  page.on('request',request=>request.url().startsWith(origin)?request.continue():request.abort());
  for (const width of [390,1366]) {
    await page.setViewport({width,height:850});
    await page.goto(origin);
    await page.waitForFunction(()=>document.body.innerText.includes('Recommended for You'));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.goto(origin+'/files');
    await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.innerText==='For You'));
    await page.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.innerText==='For You').click());
    await page.waitForFunction(()=>document.body.innerText.includes('Resume reading'));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  for (mode of ['disabled','failure']) {
    await page.goto(origin+'/files');
    await page.waitForFunction(()=>document.querySelector('input[type=search]'));
    assert.ok(await page.evaluate(()=>!document.body.innerText.includes('For You')));
  }
  console.log('Desktop, mobile, continue-reading shelf, and disabled/503 catalogue fallback passed.');
} finally {
  await browser?.close();
  server.close();
}
