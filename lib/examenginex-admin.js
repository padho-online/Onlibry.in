import {verifyIndexXAdmin} from './indexx-auth.js';
import {createHash} from 'node:crypto';

const WORKER_HOST = /^examenginex(?:-staging)?\.[a-z0-9-]+\.workers\.dev$/;

function engineUrl() {
  return process.env.EXAM_STUDENT_CUTOVER === 'true' ? process.env.EXAM_ENGINE_URL : process.env.EXAM_STAGING_URL;
}

export default async function handler(req,res){
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
  const {EXAM_GATEWAY_SECRET}=process.env;
  const endpoint=engineUrl();
  if(!endpoint||!EXAM_GATEWAY_SECRET)return res.status(503).json({error:'ExamEngineX connection is disabled'});
  const admin=await verifyIndexXAdmin(req);
  if(!admin.allowed)return res.status(admin.status).json({error:'ExamEngineX admin access required'});
  const input=req.body||{};
  const versionOk=/^[a-f0-9]{64}$/.test(input.id||'');
  const pathFor={
    crop:()=>/^crop\/[a-f0-9]{64}\/[a-f0-9]{64}$/.test(input.id)?'/admin/assets/'+input.id:null,
    explanation:()=>'/admin/explanations',
    attemptExplanation:()=>/^[a-f0-9-]{36}$/i.test(input.id)?'/attempts/'+input.id+'/explanations':null,
    attemptExplanationStatus:()=>/^[a-f0-9-]{36}$/i.test(input.id)?'/attempts/'+input.id+'/explanations?'+new URLSearchParams({questionId:String(input.data?.questionId||''),language:String(input.data?.language||'en')}):null,
    explanationList:()=>'/admin/explanations?'+new URLSearchParams({version:String(input.version||input.id||'')}),
    bank:()=>'/admin/bank?'+new URLSearchParams({version:String(input.version||''),after:String(input.after||''),q:String(input.q||''),kind:String(input.kind||''),state:String(input.state||'')}),
    audit:()=>versionOk?'/admin/audit?'+new URLSearchParams({version:input.id}):null,
    finalKey:()=>versionOk?'/admin/jobs/'+input.id+'/official-key':null,
    source:()=>'/admin/sources',
    job:()=>versionOk?'/admin/jobs/'+input.id:null,
    draft:()=>'/admin/drafts',
    loadDraft:()=>versionOk?'/admin/drafts/'+input.id:null,
    publish:()=>'/admin/publish',
    start:()=>'/attempts',
    attempt:()=>/^[a-f0-9-]{36}$/i.test(input.id)?'/attempts/'+input.id:null,
    save:()=>/^[a-f0-9-]{36}$/i.test(input.id)?'/attempts/'+input.id+'/answers':null,
    submit:()=>/^[a-f0-9-]{36}$/i.test(input.id)?'/attempts/'+input.id+'/submit':null
  };
  if(!Object.hasOwn(pathFor,input.action))return res.status(400).json({error:'Unsupported operation'});
  const path=pathFor[input.action]();
  if(!path)return res.status(400).json({error:'Invalid ID'});
  const method=['job','attempt','loadDraft','bank','explanationList','attemptExplanationStatus','crop','audit'].includes(input.action)?'GET':['save','finalKey'].includes(input.action)?'PUT':'POST';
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
    const target=new URL(endpoint);
    if(target.protocol!=='https:'||target.username||target.password||target.port||!WORKER_HOST.test(target.hostname)){
      return res.status(503).json({error:'Invalid ExamEngineX endpoint'});
    }
    const response=await fetch(new URL(path,target),{
      method,body,redirect:'error',signal:AbortSignal.timeout(18000),
      headers:{Authorization:'Bearer '+EXAM_GATEWAY_SECRET,'Content-Type':contentType,
        'X-Exam-Owner':'firebase:'+createHash('sha256').update(admin.uid).digest('hex')}
    });
    return res.status(response.status).json(await response.json());
  }catch{
    return res.status(502).json({error:'ExamEngineX did not respond'});
  }
}
