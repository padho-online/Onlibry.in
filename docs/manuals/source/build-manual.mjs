import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';
import { createManual } from './render-manual.mjs';

const {root,source,outHtml,pdfPath,html,coverage,templateReport,igSchema,pdfSchema,counts,revision,chapterList} =
  createManual({ revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() });
fs.writeFileSync(resolve(root,'examples/instagram-template.schema.json'),JSON.stringify(igSchema,null,2)+'\n');
fs.writeFileSync(resolve(root,'examples/pdf-design.schema.json'),JSON.stringify(pdfSchema,null,2)+'\n');
fs.writeFileSync(resolve(root,'template-validation.md'),templateReport);
fs.writeFileSync(outHtml,html);
fs.writeFileSync(resolve(root,'coverage-inventory.md'),coverage+'\n');
fs.writeFileSync(resolve(source,'verification-counts.json'),JSON.stringify({...counts,revision,chapterList},null,2));

const browser=await puppeteer.launch({executablePath:process.env.ONLIBRY_MANUAL_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,
 args:['--no-sandbox','--disable-gpu','--allow-file-access-from-files']});
try{
 const page=await browser.newPage();
 await page.setRequestInterception(true);
 page.on('request',request=>/^(file|data):/.test(request.url())?request.continue():request.abort());
 await page.goto(pathToFileURL(outHtml).href,{waitUntil:'load',timeout:30000});
 const invalid=await page.evaluate(()=>{
   const broken=[...document.images].filter(x=>!x.complete||!x.naturalWidth).map(x=>x.alt);
   return {broken,codes:[...document.querySelectorAll('pre')].filter(x=>x.textContent.split('\n').some(line=>line.length>105)).map(x=>x.previousElementSibling?.innerText)};
 });
 if(invalid.broken.length)throw Error('Broken preview images '+invalid.broken.join('; '));
 if(invalid.codes.length)console.warn('Inspect long code lines:',invalid.codes.join(', '));
 await page.pdf({path:pdfPath,format:'A4',preferCSSPageSize:true,printBackground:true,displayHeaderFooter:true,
  outline:true,tagged:true,timeout:90000,
  headerTemplate:'<div style="font:8px Arial;color:#536d88;width:100%;margin:0 16mm 0 16mm;border-bottom:0.5pt solid #d8e4f1;padding:0 0 4px">ONLIBRY &nbsp; / &nbsp; ADMIN HANDBOOK</div>',
  footerTemplate:'<div style="font:8.5px Arial;color:#536d88;width:100%;margin:0 16mm;display:flex;justify-content:space-between;border-top:0.5pt solid #d8e4f1;padding-top:4px"><span>v1.0 &nbsp; · &nbsp; 9 December 2026</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>'});
 console.log(JSON.stringify({pdf:pdfPath,bytes:fs.statSync(pdfPath).size,...counts},null,2));
}finally{await browser.close();}
