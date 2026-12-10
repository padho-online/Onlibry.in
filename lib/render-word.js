import {fetchPdf} from './render-pdf.js';
import * as runtime from '#document-render-runtime';
import {load} from 'cheerio';
// Validate the archive before handing it to the Word parser. No files are extracted to disk.
async function checkDocx(bytes){
 const {default:yauzl}=await import('yauzl');
 return await new Promise((resolve,reject)=>{
  yauzl.fromBuffer(bytes,{lazyEntries:true,validateEntrySizes:true},(err,zip)=>{
   if(err)return reject(err);
   let count=0,total=0,document=false,types=false;
   const parts={};
   const fail=e=>{zip.close();reject(e);};
   zip.on('error',fail);
   zip.on('entry',e=>{
    total+=e.uncompressedSize;
    if(++count>1500||total>32*1024*1024||e.uncompressedSize>12*1024*1024||(e.generalPurposeBitFlag&1))return fail(Error('Word archive exceeds safe limits or is encrypted'));
    if(e.fileName==='word/document.xml')document=true;
    if(e.fileName==='[Content_Types].xml')types=true;
    if(/(^|\/)(vbaProject\.bin|embeddings\/|activeX\/)/i.test(e.fileName))return fail(Error('Embedded Office objects are not supported'));
    if(/^word\/(?:header|footer)\d+\.xml$/i.test(e.fileName)){
     return zip.openReadStream(e,(err,stream)=>{
      if(err)return fail(err);
      const chunks=[];let size=0;
      stream.on('error',fail);
      stream.on('data',chunk=>{size+=chunk.length;if(size>e.uncompressedSize||size>12*1024*1024){stream.destroy(Error('Word XML exceeds safe limits'));return;}chunks.push(chunk);});
      stream.on('end',()=>{parts[e.fileName]=Buffer.concat(chunks).toString('utf8');zip.readEntry();});
     });
    }
    zip.readEntry();
   });
   zip.on('end',()=>document&&types?resolve(parts):reject(Error('ZIP bundles are not supported; expected a DOCX document')));
   zip.readEntry();
  });
 });
}
export async function fetchDocumentPdf(url){
 return documentBufferPdf(await fetchPdf(url,{raw:true}));
}
export async function documentBufferPdf(bytes){
 if(bytes.subarray(0,4).equals(Buffer.from('504b0304','hex'))) {
  const entries=await bundleEntries(bytes);
  if(entries!==null)return mergeBundle(entries);
 }
 return documentPdf(bytes);
}
// Detect raster formats by signature, not URL or extension.
export function imageKind(b){
 if(b.length>=24&&b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))return 'png';
 if(b.length>=4&&b[0]===255&&b[1]===216&&b[2]===255)return 'jpeg';
 if(b.length>=16&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP')return 'webp';
 return null;
}
async function imagePdf(bytes){
 const {PDFDocument}=await import('pdf-lib');
 const {png,width:w,height:h}=await runtime.imageToPng(bytes,imageKind(bytes));
 const pdf=await PDFDocument.create();const embedded=await pdf.embedPng(png);
 const factor=720/Math.max(w,h);const width=w*factor,height=h*factor;
 const page=pdf.addPage([width,height]);page.drawImage(embedded,{x:0,y:0,width,height});
 return Buffer.from(await pdf.save());
}
async function documentPdf(bytes){
 if(imageKind(bytes))return imagePdf(bytes);
 if(bytes.subarray(0,1024).includes(Buffer.from('%PDF-')))return bytes;
 if(bytes.subarray(0,8).equals(Buffer.from('d0cf11e0a1b11ae1','hex')))throw Error('Legacy binary DOC is not supported by this runtime; convert to DOCX or PDF');
 if(!bytes.subarray(0,4).equals(Buffer.from('504b0304','hex')))throw Error('Source did not return PDF, DOCX or supported image');
 const parts=await checkDocx(bytes);
 const {default:mammoth}=await import('mammoth');
 const result=await mammoth.convertToHtml({buffer:bytes},{externalFileAccess:false,styleMap:["p[style-name='Table Paragraph'] => p:fresh"]});
 const unsafe=result.messages.filter(m=>m.type==='error'||(/unrecognised|unrecognized|unsupported|ignored|could not|not supported/i.test(m.message)&&!/^Unrecognised paragraph style: ['"]?Table Paragraph['"]?\s*\(Style ID: TableParagraph\)$/i.test(m.message)));
 if(unsafe.length)throw Error('Word document requires manual review: '+unsafe.map(m=>m.message).join('; ').slice(0,600));
 const escape=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
 const section=kind=>{
  const variants=new Set();
  for(const [name,xml] of Object.entries(parts)){
   if(!name.startsWith('word/'+kind))continue;
   const $=load(xml,{xmlMode:true});
   if($('w\\:drawing,w\\:pict,w\\:tbl,w\\:fldSimple,w\\:instrText,w\\:object').length)throw Error('Complex Word '+kind+' requires manual review');
   const lines=$('w\\:p').toArray().map(p=>$(p).find('w\\:t').toArray().map(t=>$(t).text()).join('').replace(/\uf0e0/g,' → ').trim()).filter(Boolean);
   if(lines.length)variants.add(lines.map(t=>'<p>'+escape(t)+'</p>').join(''));
  }
  if(variants.size>1)throw Error('Multiple distinct Word '+kind+' sections require manual review');
  return [...variants][0]||'';
 };
 const html='<div class="word-header">'+section('header')+'</div>'+result.value+'<div class="word-footer">'+section('footer')+'</div>';
 if(!result.value.trim())throw Error('Word document has no renderable content');
 return runtime.printWord(html);
}

// Inspect ZIP metadata before extracting. DOCX itself is a ZIP container.
async function bundleEntries(bytes){
 const {default:yauzl}=await import('yauzl');
 return new Promise((resolve,reject)=>{
  yauzl.fromBuffer(bytes,{lazyEntries:true,validateEntrySizes:true},(err,zip)=>{
   if(err)return reject(err);
   let count=0,total=0,docx=false,types=false;const entries=[];const names=new Set();
   const fail=e=>{zip.close();reject(e);};zip.on('error',fail);
   zip.on('entry',e=>{
    const name=e.fileName;
    if(++count>1500)return fail(Error('ZIP contains too many entries'));
    if(name==='word/document.xml')docx=true;
    if(name==='[Content_Types].xml')types=true;
    const segments=name.split('/');
    const basename=segments[segments.length-1];
    // Office owner/lock files and macOS metadata are not documents.
    if(name.endsWith('/')||segments.includes('__MACOSX')||basename.startsWith('._')||basename.startsWith('~$'))return zip.readEntry();
    if(!/\.(pdf|docx|doc|jpe?g|png|webp)$/i.test(name))return zip.readEntry();
    if(names.has(name)||e.generalPurposeBitFlag&1||e.uncompressedSize>12*1024*1024||(total+=e.uncompressedSize)>32*1024*1024||entries.length>=20)return fail(Error('ZIP exceeds document limits, contains duplicate names or is encrypted'));
    names.add(name);
    zip.openReadStream(e,(err,stream)=>{
     if(err)return fail(err);let size=0;const chunks=[];
     stream.on('error',fail);
     stream.on('data',chunk=>{size+=chunk.length;if(size>e.uncompressedSize){stream.destroy(Error('ZIP entry exceeds declared size'));return;}chunks.push(chunk);});
     stream.on('end',()=>{entries.push({name,bytes:Buffer.concat(chunks)});zip.readEntry();});
    });
   });
   zip.on('end',()=>{if(docx&&types)return resolve(null);if(!entries.length)return reject(Error('ZIP contains no supported PDF, Word or image files'));resolve(entries.sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true})||(a.name<b.name?-1:1)));});
   zip.readEntry();
  });
 });
}
async function mergeBundle(entries){
 const {PDFDocument}=await import('pdf-lib');
 const merged=await PDFDocument.create();
 for(const entry of entries){
  try{
   const bytes=await documentPdf(entry.bytes);
   const pdf=await PDFDocument.load(bytes,{updateMetadata:false});
   if(!pdf.getPageCount()||merged.getPageCount()+pdf.getPageCount()>60)throw Error('Combined PDF exceeds 60 pages or contains an empty document');
   for(const page of await merged.copyPages(pdf,pdf.getPageIndices()))merged.addPage(page);
  }catch(e){throw Error('ZIP document '+entry.name.slice(0,100)+': '+String(e.message).slice(0,160));}
 }
 const bytes=Buffer.from(await merged.save());
 if(bytes.length>48*1024*1024)throw Error('Combined PDF exceeds 48 MB');
 return bytes;
}
