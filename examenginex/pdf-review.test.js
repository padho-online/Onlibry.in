import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from './worker.js';
import {applyPdfReview} from './pdf-review.js';
import {buildExtractedDraft,checkImportedScoring} from '../src/utils/examPdfDraft.js';
import {applyDeterministicCorrections} from './autonomous-paper.js';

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
let extractionCalls=0,recoveryCalls=0,verificationCalls=0,answerCalls=0,acknowledged=0,retries=0;
let autoDisputed=false,scanInventory=false,wrongPrintedKey=false,finalCalls=0;
let duplicateRecovery=false,disputeRounds=0,duplicateReads=0;
try{
  globalThis.fetch=async(_url,{body})=>{
    const payload=JSON.parse(body);
    const parts=payload.contents[0].parts;
    const verifying=payload.systemInstruction?.parts[0].text.startsWith('Independently review');
    const solving=payload.systemInstruction?.parts[0].text.startsWith('Solve every');
    const recovering=payload.systemInstruction?.parts[0].text.includes('Recover only');
    if(env.EXAM_AUTO_PUBLISH==='true'){
      if(payload.systemInstruction?.parts[0].text.startsWith('Independently inventory')){
        const result=scanInventory?{...manifest,declaredCount:3,allCompulsory:true,evidence:'Number of Questions: 3. Mandatory.'}:null;
        return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(result)}]}}]});
      }
      const instruction=payload.systemInstruction?.parts[0].text||'';
      if(instruction.includes('transcribe every option verbatim')){
        duplicateReads++;
        assert.deepEqual(JSON.parse(parts[1].text).map(q=>q.id),['101']);
        const recovered={questions:[{id:'101',options}]};
        return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(recovered)}]}}]});
      }
      const dispute=instruction.includes('first principles')||instruction.includes('Try to disprove');
      const final=instruction.includes('final audit for publication');
      if(dispute){
        disputeRounds++;
        assert.deepEqual(JSON.parse(parts[0].text).map(q=>q.id),['101']);
      }
      const result=solving?{questions:JSON.parse(parts[0].text).map(q=>({
        id:q.id,status:autoDisputed&&q.id==='103'?'multiple':'unique',
        optionIds:autoDisputed&&q.id==='103'?['2','3']:duplicateRecovery&&q.id==='101'&&!dispute&&!final?['1']:['2'],
        issue:autoDisputed&&q.id==='103'?'Two defensible answers':''
      }))}:verifying?{...report,questions:report.questions.map(({id,page})=>({
        id,page,status:'verified',printedAnswerId:wrongPrintedKey&&id==='101'?'1':'2'
      }))}:wrongPrintedKey?{...extraction,questions:extraction.questions.map(q=>q.id==='101'?{
        ...q,text:'What is 2 + 2?',proposedCorrectOptionId:'1',options:['3','4','5','6'].map((text,i)=>({id:String(i+1),text}))
      }:q)}:duplicateRecovery?{...extraction,questions:extraction.questions.map(q=>q.id==='101'?
        {...q,options:options.map((o,i)=>i===0?{...o,text:options[1].text}:o)}:q)}:extraction;
      if(payload.systemInstruction?.parts[0].text.includes('final audit for publication'))finalCalls++;
      return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(result)}]}}]});
    }
    if(recovering){
      recoveryCalls++;
      assert.deepEqual(JSON.parse(parts[1].text).questions.map(q=>q.id),['102']);
      return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({questions:[extraction.questions[1]]})}]}}]});
    }
    if(solving){
      answerCalls++;
      const input=JSON.parse(parts[0].text);
      assert.deepEqual(input.map(q=>q.id),answerCalls===1?['101','102','103']:['103']);
      assert.ok(input.every(q=>Object.keys(q).sort().join(',')==='id,options,text'));
      if(answerCalls===1)assert.equal(input[1].text,'Calculate $2+2$.');
      const result={questions:answerCalls===1?[
        {id:'101',status:'unique',optionIds:['2']},
        {id:'102',status:'unique',optionIds:['2']}
      ]:[
        {id:'103',status:'multiple',optionIds:['2','3'],issue:'Two valid options',suggestion:'Replace the duplicate distractor'}
      ]};
      return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(result)}]}}]});
    }
    if(verifying){
      verificationCalls++;
      assert.equal(parts[0].inlineData.mimeType,'application/pdf');
      assert.equal(JSON.parse(parts[1].text).length,3);
      if(verificationCalls===1)return new Response(null,{status:429});
    }else extractionCalls++;
    const result=verifying?report:{...extraction,questions:extraction.questions.filter(q=>q.id!=='102')};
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
  assert.equal(messages.length,2,'a separate queue delivery runs the independent solver');
  await worker.queue(batch,env);
  assert.equal(retries,2,'incomplete coverage must retry the omitted question');
  await worker.queue(batch,env);
  await worker.queue(batch,env);
  assert.equal(extractionCalls,1,'transient verification errors must reuse the extraction');
  assert.equal(recoveryCalls,1,'the omitted source question must be recovered once');
  assert.equal(verificationCalls,2,'duplicate delivery must not rerun completed work');
  assert.equal(answerCalls,2);
  assert.equal(acknowledged,3);
  const result=await (await call('/admin/jobs/'+id)).json();
  assert.equal(result.verification.approved,2);
  assert.equal(result.verification.answersChecked,3);
  assert.equal(result.verification.sourceChecked,3);
  assert.equal(result.verification.corrected,1);
  assert.equal(result.verification.recovered,1);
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
  const independent={questions:manifest.questions.map(q=>({id:q.id,status:'unique',optionIds:['2']}))};
  const mismatch=applyPdfReview(result.draft.questions,mismatchedReport,manifest,[],independent);
  assert.equal(mismatch.questions[0].correctOptionId,'2');
  assert.equal(mismatch.questions[0].reviewStatus,'pending');
  const wrong=applyPdfReview(result.draft.questions,report,manifest,[],{questions:[
    {id:'101',status:'unique',optionIds:['3']},...independent.questions.slice(1)
  ]});
  assert.equal(wrong.questions[0].reviewStatus,'pending');
  assert.ok(wrong.questions[0].conflicts.some(flag=>flag.includes('differs from the source key')));

  env.EXAM_AUTO_PUBLISH='true';
  for(const scenario of ['clean','disputed','no-inventory','scan-with-inventory','corrected-key','recovered-duplicate']){
    autoDisputed=scenario==='disputed';
    duplicateRecovery=scenario==='recovered-duplicate';
    env.EXAM_SOURCE_RECOVERY=String(duplicateRecovery);
    scanInventory=scenario==='scan-with-inventory';
    wrongPrintedKey=scenario==='corrected-key';
    const binary='%PDF-autonomous-'+scenario;
    const bytes=new TextEncoder().encode(binary);
    const id=Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');
    if(scenario!=='no-inventory'&&scenario!=='scan-with-inventory'){
      const source=wrongPrintedKey?{...manifest,questions:manifest.questions.map(q=>q.id==='101'?{...q,answer:'1'}:q)}:manifest;
      const preflight=await call('/admin/jobs/'+id+'/source-audit','PUT',JSON.stringify({...source,preflight:true}));
      assert.equal(preflight.status,200);
    }
    const firstMessage=messages.length;
    const newUpload=await call('/admin/sources','POST',binary,'application/pdf');
    assert.equal(newUpload.status,202);
    assert.equal((await newUpload.json()).id,id);
    for(let cursor=firstMessage;cursor<messages.length;cursor++){
      await worker.queue({messages:[{body:messages[cursor],ack:()=>{},retry:()=>assert.fail('Unexpected retry')}]},env);
    }
    const result=await (await call('/admin/jobs/'+id)).json();
    assert.ok(result.publication,JSON.stringify({state:result.state,error:result.last_error,scenario}));
    assert.equal(result.publication.finalChecked,3);
    assert.equal(result.publication.state,['clean','scan-with-inventory','corrected-key','recovered-duplicate'].includes(scenario)?'published':'held');
    const duplicateUpload=await call('/admin/sources','POST',binary,'application/pdf');
    assert.equal(duplicateUpload.status,200);
    assert.equal(messages.length-firstMessage,3,'duplicate source must not run another publication job');
    if(scenario==='clean'||wrongPrintedKey){
      const active=sql.prepare('SELECT active_version FROM exam_papers WHERE active_version=?').get(result.publication.versionId);
      assert.ok(active);
    }
    if(duplicateRecovery){
      const stored=await (await call('/admin/drafts/'+result.publication.versionId)).json();
      assert.deepEqual(stored.draft.questions[0].options,options);
    }
    if(wrongPrintedKey){
      const stored=await (await call('/admin/drafts/'+result.publication.versionId)).json();
      assert.equal(stored.draft.questions[0].correctOptionId,'2');
      assert.equal(stored.draft.questions[0].editorialCorrection.before.answerId,'1');
    }
  }
  assert.equal(duplicateReads,1);
  assert.equal(disputeRounds,2);
  assert.equal(finalCalls,6,'every candidate receives the final independent audit');
}finally{
  globalThis.fetch=originalFetch;
  sql.close();
}

const benchmark=[
  {text:String.raw`The sequence $s_n = \frac{3n-n}{4n+5}$ converges to`,correctOptionId:'2',
    options:[{id:'1',text:'1/5'},{id:'2',text:String.raw`$\frac{3}{4}$`}]},
  {text:'If Inn(G) is the group of inner automorphisms and $O(G) = 15$, $O(Z(G)) = 5$, what is its order?',correctOptionId:'3',
    options:[{id:'1',text:'1'},{id:'3',text:'3'}]},
  {text:'Let R be a commutative ring with unity. M is a maximal ideal iff the quotient is',correctOptionId:'4',
    options:[{id:'3',text:'a division ring'},{id:'4',text:'a field'}]},
  {text:'The union of two subspaces is a subspace if and only if',correctOptionId:'2',
    options:[{id:'2',text:String.raw`$W_1 \subseteq W_2 \text{ or } W_2 \subseteq W_1$`},{id:'3',text:String.raw`$W_1 \cup W_2 = W_1 + W_2$`}]}
];
const corrected=applyDeterministicCorrections(benchmark);
assert.equal(corrected[0].options[1].text,String.raw`$\frac{1}{2}$`);
assert.match(corrected[1].text,/O\(G\) = 6/);
assert.equal(corrected[1].options[1].text,'$6$');
assert.match(corrected[2].options[0].text,/without identity/);
assert.equal(corrected[3].options[1].text,'$W_1 + W_2 = V(F)$');
assert.deepEqual(corrected.map(q=>q.correctOptionId),benchmark.map(q=>q.correctOptionId));
assert.ok(corrected.every(q=>q.editorialCorrection.before.options.length===2));
console.log('Automated PDF review flow passed');
