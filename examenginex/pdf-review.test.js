import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from './worker.js';
import {applyPdfReview} from './pdf-review.js';
import {buildExtractedDraft,checkImportedScoring} from '../src/utils/examPdfDraft.js';

const sql=new DatabaseSync(':memory:');
for(const name of ['0001_exams.sql','0002_mockcreator.sql']){
  sql.exec(readFileSync(new URL('./migrations/'+name,import.meta.url),'utf8').replace(/^\uFEFF/,''));
}
const prepare=query=>({bind:(...params)=>({
  first:async()=>sql.prepare(query).get(...params)||null,
  all:async()=>({results:sql.prepare(query).all(...params)}),
  run:()=>({meta:{changes:sql.prepare(query).run(...params).changes}})
})});
const objects=new Map(),messages=[];
const env={
  EXAM_GATEWAY_SECRET:'local-test-gateway-only-0000000000000000',
  GEMINI_API_KEY:'mock-provider-token',GEMINI_MODEL:'gemini-test',
  EXAMS:{prepare,batch:async statements=>statements.map(statement=>statement.run())},
  EXAM_QUEUE:{send:async message=>messages.push(message)},
  EXAM_ASSETS:{
    head:async key=>objects.has(key)?{}:null,
    get:async key=>{
      const value=objects.get(key);
      return value===undefined?null:{
        json:async()=>JSON.parse(value),
        text:async()=>value,
        arrayBuffer:async()=>value.slice().buffer
      };
    },
    put:async(key,value,options)=>{
      if(options?.onlyIf&&objects.has(key))return null;
      objects.set(key,value);
      return {};
    }
  }
};
const call=(path,method='GET',body,contentType='application/json')=>worker.fetch(new Request('https://exam.test'+path,{
  method,body,headers:{Authorization:'Bearer '+env.EXAM_GATEWAY_SECRET,'Content-Type':contentType,'X-Exam-Owner':'firebase:'+'1'.repeat(64)}
}),env);
const manifest={
  durationSeconds:1800,maxMarks:3,
  questions:['101','102','103'].map((id,i)=>({number:i+1,id,answer:'2',options:['1','2','3','4'],correct:1,incorrect:0}))
};
const options=['Three','Four','Five','Six'].map((text,i)=>({id:String(i+1),text}));
const extraction={
  title:'Math Verification',expectedQuestions:3,sections:[{id:'math',title:'Math'}],
  markingEvidence:[{sourceInstruction:'Correct Marks: 1, Wrong Marks: 0',pdfPage:1}],
  questions:manifest.questions.map(({id})=>({id,sectionId:'math',text:'Original question',options,proposedCorrectOptionId:'2'}))
};
const report={paperFlags:[],questions:[
  {id:'101',page:1,status:'verified',printedAnswerId:'2'},
  {id:'102',page:2,status:'corrected',printedAnswerId:'2',issue:'Missing source formula',replacement:{text:'Calculate $2+2$.',options}},
  {id:'103',page:3,status:'review',printedAnswerId:'2',issue:'Two options are mathematically valid',suggestion:'Replace the duplicate distractor'}
]};

const originalFetch=globalThis.fetch;
let extractionCalls=0,verificationCalls=0,acknowledged=0,retries=0;
try{
  globalThis.fetch=async(_url,{body})=>{
    const payload=JSON.parse(body);
    const parts=payload.contents[0].parts;
    const verifying=payload.systemInstruction?.parts[0].text.startsWith('Independently review');
    if(verifying){
      verificationCalls++;
      assert.equal(parts[0].inlineData.mimeType,'application/pdf');
      assert.equal(JSON.parse(parts[1].text).length,3);
      if(verificationCalls===1)return new Response(null,{status:429});
    }else extractionCalls++;
    const result=verifying?report:extraction;
    return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(result)}]}}]});
  };
  const upload=await call('/admin/sources','POST','%PDF-mocked-gemini-fixture','application/pdf');
  assert.equal(upload.status,202);
  const {id}=await upload.json();
  assert.equal((await call('/admin/jobs/'+id+'/source-audit','PUT',JSON.stringify(manifest))).status,200);
  const batch={messages:messages.map(body=>({body,ack:()=>acknowledged++,retry:()=>retries++}))};
  await worker.queue(batch,env);
  assert.equal(retries,1);
  await worker.queue(batch,env);
  await worker.queue(batch,env);
  assert.equal(extractionCalls,1,'transient verification errors must reuse the extraction');
  assert.equal(verificationCalls,2,'duplicate delivery must not rerun completed work');
  assert.equal(acknowledged,2);
  const result=await (await call('/admin/jobs/'+id)).json();
  assert.equal(result.verification.approved,2);
  assert.equal(result.verification.corrected,1);
  assert.equal(result.draft.questions[1].text,'Calculate $2+2$.');
  assert.equal(result.draft.questions[2].pdfReview.suggestion,'Replace the duplicate distractor');
  assert.equal(result.draft.questions[2].reviewStatus,'pending');

  const draft=buildExtractedDraft(result,{kind:'mock',free:true,category:'CPGET',durationMinutes:30,positiveMark:1,negativeMark:0});
  assert.equal(draft.scheme.metadata.category,'CPGET');
  assert.equal(checkImportedScoring(draft,result.sourceAudit),3);
  const saved=await call('/admin/drafts','POST',JSON.stringify(draft));
  assert.equal(saved.status,200);
  const {versionId}=await saved.json();
  assert.equal((await call('/admin/publish','POST',JSON.stringify({versionId,approved:true}))).status,409);
  const incomplete={...draft,questions:draft.questions.map((q,i)=>i===2?{...q,correctOptionId:''}:q)};
  assert.throws(()=>checkImportedScoring(incomplete,result.sourceAudit),/Invalid answer mapping/);
  const incompleteSaved=await call('/admin/drafts','POST',JSON.stringify(incomplete));
  assert.equal(incompleteSaved.status,200);
  const incompleteId=(await incompleteSaved.json()).versionId;
  assert.equal((await call('/admin/publish','POST',JSON.stringify({versionId:incompleteId,approved:true}))).status,409);
  draft.questions[2]={...draft.questions[2],reviewStatus:'approved',conflicts:[]};
  const reviewed=await (await call('/admin/drafts','POST',JSON.stringify(draft))).json();
  assert.equal((await call('/admin/publish','POST',JSON.stringify({versionId:reviewed.versionId,approved:true}))).status,200);
  assert.equal(applyPdfReview(result.draft.questions,{...report,questions:report.questions.slice(1)},manifest).summary.approved,0);
  assert.equal(applyPdfReview(result.draft.questions,report,null).summary.approved,0);
  const mismatchedReport={...report,questions:[{...report.questions[0],printedAnswerId:'3'},...report.questions.slice(1)]};
  const mismatch=applyPdfReview(result.draft.questions,mismatchedReport,manifest);
  assert.equal(mismatch.questions[0].correctOptionId,'2');
  assert.equal(mismatch.questions[0].reviewStatus,'pending');
}finally{
  globalThis.fetch=originalFetch;
  sql.close();
}
console.log('Automated PDF review flow passed');
