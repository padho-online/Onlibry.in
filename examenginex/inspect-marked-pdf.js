import {readFile} from 'node:fs/promises';
import {getDocument,OPS} from 'pdfjs-dist/legacy/build/pdf.mjs';

import {inspectMarkedPdfDocument} from './marked-pdf.js';

export const inspectMarkedPdf=bytes=>inspectMarkedPdfDocument(bytes,{getDocument,OPS});

if(process.argv[2]){
  const {createHash}=await import('node:crypto');
  const bytes=await readFile(process.argv[2]);
  const manifest=await inspectMarkedPdf(bytes);
  const id=createHash('sha256').update(bytes).digest('hex');
  if(process.argv[3]){
    const {default:dotenv}=await import('dotenv');
    dotenv.config({path:'examenginex/.env.local',quiet:true});
    const target=new URL(process.argv[3]);
    if(target.protocol!=='https:'||target.username||target.password||target.port||!/^examenginex-staging\.[a-z0-9-]+\.workers\.dev$/.test(target.hostname))throw Error('Use the ExamEngineX staging Worker');
    const response=await fetch(new URL('/admin/jobs/'+id+'/source-audit',target),{
      method:'PUT',headers:{Authorization:'Bearer '+process.env.EXAM_GATEWAY_SECRET,'Content-Type':'application/json'},body:JSON.stringify(manifest),signal:AbortSignal.timeout(20000)
    });
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'Source audit rejected');
    console.log(JSON.stringify(result));
  }else console.log(JSON.stringify({id,questions:manifest.questions.length,durationSeconds:manifest.durationSeconds,maxMarks:manifest.maxMarks}));
}
