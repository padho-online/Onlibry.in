import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {PDFDocument} from 'pdf-lib';
import dotenv from 'dotenv';

const [file,pageValue,x,y,w,h,url]=process.argv.slice(2);
if(!file||!url)throw Error('Usage: node examenginex/crop-source.js <original.pdf> <page> <x> <y> <width> <height> <staging-url>. Coordinates are normalized from the top left.');
const base=new URL(url);
if(base.protocol!=='https:'||base.username||base.password||base.port||!/^examenginex-staging\.[a-z0-9-]+\.workers\.dev$/.test(base.hostname))throw Error('Use the staging Worker');
const page=Number(pageValue),box=[x,y,w,h].map(Number);
if(!Number.isInteger(page)||page<1||box.some(n=>!Number.isFinite(n)||n<0||n>1)||box[2]<=0||box[3]<=0||box[0]+box[2]>1||box[1]+box[3]>1)throw Error('Invalid crop coordinates');
const original=await readFile(file);
const sourceId=createHash('sha256').update(original).digest('hex');
const pdf=await PDFDocument.load(original);
if(page>pdf.getPageCount())throw Error('Page does not exist');
const target=pdf.getPage(page-1);
let {width,height}=target.getSize();
if(Math.abs(target.getRotation().angle)%180===90)[width,height]=[height,width];
const scale=1600/Math.max(width,height);
const pixels=box.map((n,i)=>Math.max(i<2?0:1,Math.floor(n*(i%2?height:width)*scale)));
const dir=await mkdtemp(join(tmpdir(),'examenginex-crop-'));
try{
  const output=join(dir,'crop');
  execFileSync('pdftoppm',['-f',String(page),'-l',String(page),'-scale-to','1600','-x',String(pixels[0]),'-y',String(pixels[1]),
    '-W',String(pixels[2]),'-H',String(pixels[3]),'-png','-singlefile',resolve(file),output],{stdio:'pipe'});
  const png=await readFile(output+'.png');
  dotenv.config({path:'examenginex/.env.local',quiet:true});
  if(!process.env.EXAM_GATEWAY_SECRET)throw Error('Staging secret is missing');
  const response=await fetch(new URL('/admin/jobs/'+sourceId+'/crops',base),{method:'POST',
    headers:{Authorization:'Bearer '+process.env.EXAM_GATEWAY_SECRET,'Content-Type':'application/json'},
    body:JSON.stringify({page,box,base64:png.toString('base64')}),signal:AbortSignal.timeout(20000)});
  const result=await response.json();
  if(!response.ok)throw Error(result.error||'Crop rejected');
  console.log(JSON.stringify(result));
}finally{
  await rm(join(dir,'crop.png'),{force:true});
  const {rmdir}=await import('node:fs/promises');
  await rmdir(dir);
}
