import {verifyIndexXAdmin} from './indexx-auth.js';
import {createHash} from 'node:crypto';

export default async function handler(req,res){
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
  const {EXAM_STAGING_URL,EXAM_GATEWAY_SECRET}=process.env;
  if(!EXAM_STAGING_URL||!EXAM_GATEWAY_SECRET)return res.status(503).json({error:'ExamEngineX staging connection is disabled'});
  const admin=await verifyIndexXAdmin(req);
  if(!admin.allowed)return res.status(admin.status).json({error:'ExamEngineX admin access required'});
  const input=req.body||{};
  const pathFor={
    crop:()=>/^crop\/[a-f0-9]{64}\/[a-f0-9]{64}$/.test(input.id)?'/admin/assets/'+input.id:null,
    explain:()=>/^[a-f0-9]{64}$/.test(input.id)?'/admin/explanations/'+input.id:null,
    explanationStatus:()=>/^[a-f0-9]{64}$/.test(input.id)?'/admin/explanations/'+input.id:null,
    bank:()=>'/admin/bank?'+new URLSearchParams({version:String(input.version||''),after:String(input.after||''),q:String(input.q||''),kind:String(input.kind||''),state:String(input.state||'')}),
    audit:()=>/^[a-f0-9]{64}$/.test(input.id)?'/admin/audit?'+new URLSearchParams({version:input.id}):null,
    finalKey:()=>/^[a-f0-9]{64}$/.test(input.id)?'/admin/jobs/'+input.id+'/official-key':null,
    source:()=>'/admin/sources',
    job:()=>/^[a-f0-9]{64}$/.test(input.id)?'/admin/jobs/'+input.id:null,
    draft:()=>'/admin/drafts',
    loadDraft:()=>/^[a-f0-9]{64}$/.test(input.id)?'/admin/drafts/'+input.id:null,
    publish:()=>'/admin/publish',
    start:()=>'/attempts',
    attempt:()=>/^[a-f0-9-]{36}$/i.test(input.id)?'/attempts/'+input.id:null,
    save:()=>/^[a-f0-9-]{36}$/i.test(input.id)?'/attempts/'+input.id+'/answers':null,
    submit:()=>/^[a-f0-9-]{36}$/i.test(input.id)?'/attempts/'+input.id+'/submit':null
  };
  if(!Object.hasOwn(pathFor,input.action))return res.status(400).json({error:'Unsupported operation'});
  const path=pathFor[input.action]();
  if(!path)return res.status(400).json({error:'Invalid ID'});
  const method=['job','attempt','loadDraft','bank','explanationStatus','crop','audit'].includes(input.action)?'GET':['save','finalKey'].includes(input.action)?'PUT':'POST';
  let body=method==='GET'?undefined:JSON.stringify(input.data||{});
  let contentType='application/json';
  if(input.action==='source'){
    const textMimes=new Set(['text/plain','text/csv','text/tab-separated-values','text/markdown','application/json']);
    const allowedMimes=new Set(['application/pdf','image/jpeg','image/png','image/webp',...textMimes]);
    if(!allowedMimes.has(input.mime)||typeof input.base64!=='string'||input.base64.length>4_000_000||!/^[-+/a-zA-Z0-9=]+$/.test(input.base64)){
      return res.status(400).json({error:'Select PDF, image, CSV, JSON or text under 3 MB'});
    }
    body=Buffer.from(input.base64,'base64');
    contentType=textMimes.has(input.mime)?'text/plain':input.mime;
  }
  try{
    const target=new URL(EXAM_STAGING_URL);
    if(target.protocol!=='https:'||target.username||target.password||target.port||!/^examenginex-staging\.[a-z0-9-]+\.workers\.dev$/.test(target.hostname)){
      return res.status(503).json({error:'Invalid ExamEngineX staging endpoint'});
    }
    const response=await fetch(new URL(path,target),{
      method,body,redirect:'error',signal:AbortSignal.timeout(18000),
      headers:{Authorization:'Bearer '+EXAM_GATEWAY_SECRET,'Content-Type':contentType,
        'X-Exam-Owner':'firebase:'+createHash('sha256').update(admin.uid).digest('hex')}
    });
    return res.status(response.status).json(await response.json());
  }catch{
    return res.status(502).json({error:'ExamEngineX staging did not respond'});
  }
}
