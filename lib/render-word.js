import {fetchPdf} from './render-pdf.js';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
const require=createRequire(import.meta.url);
// Validate the archive before handing it to the Word parser. No files are extracted to disk.
async function checkDocx(bytes){
 const {default:yauzl}=await import('yauzl');
 await new Promise((resolve,reject)=>{
  yauzl.fromBuffer(bytes,{lazyEntries:true,validateEntrySizes:true},(err,zip)=>{
   if(err)return reject(err);
   let count=0,total=0,document=false,types=false;
   const fail=e=>{zip.close();reject(e);};
   zip.on('error',fail);
   zip.on('entry',e=>{
    total+=e.uncompressedSize;
    if(++count>1500||total>32*1024*1024||e.uncompressedSize>12*1024*1024||(e.generalPurposeBitFlag&1))return fail(Error('Word archive exceeds safe limits or is encrypted'));
    if(e.fileName==='word/document.xml')document=true;
    if(e.fileName==='[Content_Types].xml')types=true;
    if(/(^|\/)(vbaProject\.bin|embeddings\/|activeX\/)/i.test(e.fileName))return fail(Error('Embedded Office objects are not supported'));
    zip.readEntry();
   });
   zip.on('end',()=>document&&types?resolve():reject(Error('ZIP bundles are not supported; expected a DOCX document')));
   zip.readEntry();
  });
 });
}
export async function fetchDocumentPdf(url){
 const bytes=await fetchPdf(url,{raw:true});
 if(bytes.subarray(0,1024).includes(Buffer.from('%PDF-')))return bytes;
 if(bytes.subarray(0,8).equals(Buffer.from('d0cf11e0a1b11ae1','hex')))throw Error('Legacy binary DOC is not supported by this runtime; convert to DOCX or PDF');
 if(!bytes.subarray(0,4).equals(Buffer.from('504b0304','hex')))throw Error('Source did not return PDF or DOCX');
 await checkDocx(bytes);
 const {default:mammoth}=await import('mammoth');
 const result=await mammoth.convertToHtml({buffer:bytes},{externalFileAccess:false});
 if(result.messages.some(m=>m.type==='error'||/unrecognised|unrecognized|unsupported|ignored|could not|not supported/i.test(m.message)))throw Error('Word document contains unsupported content; manual review required');
 if(!result.value.trim())throw Error('Word document has no renderable content');
 const {default:puppeteer}=await import('puppeteer-core');
 const {default:chromium}=await import('@sparticuz/chromium');
 const browser=await puppeteer.launch({args:chromium.args,executablePath:await chromium.executablePath(),headless:true});
 try{
  const page=await browser.newPage();
  await page.setRequestInterception(true);
  page.on('request',r=>{if(r.url().startsWith('data:')||r.url()==='about:blank')r.continue();else r.abort();});
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4 landscape;margin:12mm}body{font:12px Arial,sans-serif;color:#111}table{border-collapse:collapse;width:100%;table-layout:auto;margin:10px 0}td,th{border:1px solid #555;padding:5px;overflow-wrap:break-word;vertical-align:top}tr{break-inside:avoid}thead{display:table-header-group}p{margin:4px 0}img{max-width:100%;height:auto}h1,h2,h3{break-after:avoid}</style></head><body></body></html>`);
  await page.addScriptTag({content:await readFile(require.resolve('dompurify').replace(/[^/\\]+$/,'purify.min.js'),'utf8')});
  await page.evaluate(html=>{document.body.innerHTML=window.DOMPurify.sanitize(html,{FORBID_TAGS:['style','iframe','object','embed','form'],FORBID_ATTR:['style','srcset']});for(const img of document.images){if(!/^data:image\/(png|jpeg|gif|webp);base64,/i.test(img.getAttribute('src')||''))throw Error('Unsupported Word image');}},result.value);
  await page.evaluate(async()=>{await Promise.all(Array.from(document.images,i=>i.decode()));await document.fonts.ready;});
  const pdf=Buffer.from(await page.pdf({preferCSSPageSize:true,printBackground:true,timeout:30000}));
  if(!pdf.subarray(0,5).equals(Buffer.from('%PDF-')))throw Error('Word conversion failed');
  return pdf;
 }finally{await browser.close();}
}
