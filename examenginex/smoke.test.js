import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from './worker.js';
import {gradePaper} from './scoring.js';
import {checkedAnswerKey,officialKeyDifferences,reconcileExtraction} from './answer-review.js';
import {checkedExplanations,planExplanationBatches} from './explanations.js';
import {extractionFlags,sourceDifferences} from './source-audit.js';

const sql=new DatabaseSync(':memory:');
for(const file of ['0001_exams.sql','0002_mockcreator.sql','0003_explanation_batches.sql','0004_legacy_result_guard.sql'])sql.exec(readFileSync(new URL('./migrations/'+file,import.meta.url),'utf8').replace(/^\uFEFF/,''));
const prepare=query=>({bind:(...params)=>({
  first:async()=>sql.prepare(query).get(...params)||null,
  all:async()=>({results:sql.prepare(query).all(...params)}),
  run:()=>({meta:{changes:sql.prepare(query).run(...params).changes}})
})});
const EXAMS={prepare,batch:async statements=>{
  sql.exec('BEGIN');
  try{const result=statements.map(s=>s.run());sql.exec('COMMIT');return result;}
  catch(e){sql.exec('ROLLBACK');throw e;}
}};
const EXAM_GATEWAY_SECRET='local-smoke-test-only-secret-0000000';
const env={EXAMS,EXAM_GATEWAY_SECRET};
const owner='guest:'+'1'.repeat(64);
const request=(path,method='GET',body,actingOwner=owner)=>{
  return worker.fetch(new Request('https://examenginex.test'+path,{
    method,headers:{Authorization:'Bearer '+EXAM_GATEWAY_SECRET,'X-Exam-Owner':actingOwner},
    ...(body?{body:JSON.stringify(body)}:{})
  }),env);
};

const scheme={scoreFloor:'none',default:{correct:2,incorrect:'1/3',unanswered:0},sections:[
  {id:'math',title:'Mathematics',marking:{correct:3,incorrect:1}},
  {id:'general',title:'General',marking:{unanswered:'1/4'}}
]};
const options=[{id:'A',text:'One'},{id:'B',text:'Two'}];
const question=(id,sectionId,extra={})=>({id,sectionId,text:'Example '+id,options,correctOptionId:'A',explanation:'Show why the answer is one.',reviewStatus:'approved',...extra});
const questions=[question('m1','math'),question('m2','math',{marking:{correct:4,incorrect:2}}),question('g1','general'),question('g2','general')];
const markedPdf={questions:[
  {number:1,id:'10',options:['1','2','3','4'],answer:'2'},
  {number:2,id:'11',options:['1','2','3','4'],answer:'1'}
]};
const mistakenExtraction=[
  {id:'11',options:['1','2','3','4'].map(id=>({id})),proposedCorrectOptionId:'2'},
  {id:'11',options:['1','2','3'].map(id=>({id})),proposedCorrectOptionId:'1'}
];
assert.match(extractionFlags(mistakenExtraction,2).join(' '),/Duplicate/);
const mismatches=sourceDifferences(markedPdf,mistakenExtraction);
assert.ok(mismatches.includes('Question 1 has a different source ID'));
assert.ok(mismatches.includes('Question 2 has missing or reordered options'));
assert.ok(sourceDifferences(markedPdf,[{...mistakenExtraction[0],id:'10',proposedCorrectOptionId:'4'},mistakenExtraction[1]])
  .includes('Question 1 differs from the printed answer key'));

const reference=gradePaper(scheme,questions,{m1:'A',m2:'B',g1:'B'});
assert.equal(reference.maxMarks,11);
assert.equal(reference.sections[0].netMarks,1);
assert.equal(reference.sections[1].netMarks,-0.58333333);
assert.equal(reference.score,0.41666667);
assert.equal(gradePaper({...scheme,scoreFloor:'zero'},questions,{m2:'B'}).score,0);
assert.throws(()=>gradePaper(scheme,questions,{m1:'unknown'}),/Invalid answer/);

const draft={kind:'mock',paperId:'demo',slug:'demo',title:'Demo exam',free:true,durationSeconds:120,
  origin:'ai',expectedQuestions:4,scheme,questions};
let res=await request('/admin/drafts','POST',draft);
assert.equal(res.status,200);
const {versionId}=await res.json();
const audit=await (await request('/admin/audit?version='+versionId)).json();
assert.equal(audit.versionId,versionId);
assert.equal(audit.questionCount,4);
assert.equal(audit.bySeverity.error,0);
assert.equal(audit.bySeverity.warning,4);
assert.equal((await request('/admin/audit?version=bad')).status,400);
assert.equal((await request('/admin/audit?version='+'0'.repeat(64))).status,404);
const duplicate=await request('/admin/drafts','POST',draft);
assert.equal((await duplicate.json()).versionId,versionId);
assert.equal((await request('/admin/publish','POST',{versionId})).status,400);
assert.equal((await request('/admin/publish','POST',{approved:true,versionId})).status,200);
assert.throws(()=>sql.prepare("UPDATE exam_questions SET position=4 WHERE version_id=? AND position=0").run(versionId),/immutable/);

const attemptId=crypto.randomUUID();
res=await request('/attempts','POST',{kind:'mock',paperId:'demo',attemptId});
assert.equal(res.status,200);
const candidate=await res.json();
assert.equal(candidate.questions[1].marking.correct,4);
assert.ok(!JSON.stringify(candidate).includes('correctOptionId'));
assert.ok(!JSON.stringify(candidate).includes('explanation'));
assert.equal((await request('/attempts/'+attemptId,'GET',undefined,'guest:'+'2'.repeat(64))).status,404);
const choices={m1:'A',m2:'B',g1:'B'};
res=await request('/attempts/'+attemptId+'/answers','PUT',{revision:0,answers:choices});
assert.equal((await res.json()).revision,1);
assert.equal((await request('/attempts/'+attemptId+'/answers','PUT',{revision:0,answers:{}})).status,409);
const completed=await (await request('/attempts/'+attemptId+'/submit','POST',{revision:1,answers:choices})).json();
assert.deepEqual(completed.score,reference);
assert.equal(completed.questions[0].correctOptionId,'A');
const repeated=await (await request('/attempts/'+attemptId+'/submit','POST',{})).json();
assert.deepEqual(repeated,completed);
assert.equal((await request('/attempts/'+attemptId+'/answers','PUT',{revision:2,answers:{}})).status,409);
const t=crypto.randomUUID();
await request('/attempts','POST',{kind:'mock',paperId:'demo',attemptId:t});
sql.prepare('UPDATE exam_attempts SET expires_at=? WHERE id=?').run(Date.now()-1,t);
const expired=await (await request('/attempts/'+t+'/submit','POST',{revision:0,answers:{m1:'A'}})).json();
assert.equal(expired.score.correct,0);
assert.equal(expired.score.unanswered,4);
const finalKey=checkedAnswerKey({reference:'Synthetic final-key example',answers:[{questionId:'m1',optionId:'B'}]});
const reconciled=reconcileExtraction([{...questions[0],proposedCorrectOptionId:'A'}],null,finalKey);
assert.equal(reconciled.questions[0].correctOptionId,'B');
assert.match(reconciled.questions[0].conflicts[0],/differs/);
assert.equal(officialKeyDifferences(finalKey,[questions[0]]).length,1);
assert.equal(officialKeyDifferences(finalKey,reconciled.questions).length,0);
const repaired=reconcileExtraction(['a','c','c'].map(id=>({id,options:[{id:'1'},{id:'2'}],proposedCorrectOptionId:'1'})),{
 questions:['a','b','c'].map((id,index)=>({id,number:index+1,options:['1','2'],answer:'1'}))
});
assert.equal(repaired.questions[1].id,'b');
assert.equal(repaired.repairs.length,1);
assert.equal(repaired.questions[1].reviewStatus,'pending');
assert.equal(planExplanationBatches(questions).length,0);
assert.deepEqual(planExplanationBatches([{...questions[0],explanation:''}]),[['m1']]);
assert.equal(checkedExplanations({explanations:[{id:'m1',text:'Reasoning',independentAnswer:'B'}]},[questions[0]])[0].conflicts.length,1);
assert.throws(()=>checkedExplanations({explanations:[]},[questions[0]]),/incomplete/);
const historic={sourceId:'sheet:sample:1',kind:'mock',paperId:'demo',userId:'legacy-uid',loggedAt:'2025-01-01',original:{score:7,total_questions:10}};
const historyRequest=async (row,apply)=>(await request('/admin/legacy-results','POST',{apply,rows:[row]})).json();
assert.equal((await historyRequest(historic,false)).rows[0].state,'new');
assert.equal((await historyRequest(historic,true)).rows[0].state,'matched');
assert.equal((await historyRequest(historic,true)).rows[0].state,'matched');
assert.equal((await historyRequest({...historic,original:{score:99}},true)).rows[0].state,'conflict');
assert.equal(JSON.parse(sql.prepare('SELECT original FROM exam_legacy_results WHERE source_id=?').get(historic.sourceId).original).score,7);
const missingDraft={...draft,paperId:'missing',slug:'missing',expectedQuestions:2,
  questions:[{...questions[0],explanation:''},questions[2]]};
const missingVersion=(await (await request('/admin/drafts','POST',missingDraft)).json()).versionId;
const sent=[];
env.EXAM_QUEUE={sendBatch:async messages=>sent.push(...messages)};
env.GEMINI_MODEL='gemini-test';
env.GEMINI_API_KEY='fake-test-key';
assert.equal((await request('/admin/explanations/'+missingVersion,'POST',{})).status,202);
assert.equal(sent.length,1);
const realFetch=globalThis.fetch;
let providerCalls=0,acks=0;
try{
  globalThis.fetch=async (_endpoint,options)=>{
    providerCalls++;
    assert.ok(!options.body.includes('correctOptionId'));
    const text=JSON.stringify({explanations:[{id:'m1',text:'One follows from the reviewed reasoning.',independentAnswer:'A'}]});
    return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text}]}}]});
  };
  const message={...sent[0],ack:()=>acks++,retry:()=>{throw Error('unexpected retry');}};
  await worker.queue({messages:[message]},env);
  await worker.queue({messages:[message]},env);
}finally{globalThis.fetch=realFetch;}
assert.equal(providerCalls,1);
assert.equal(acks,2);
const explanationState=await (await request('/admin/explanations/'+missingVersion)).json();
assert.equal(explanationState.batches[0].state,'review');
assert.equal(explanationState.batches[0].explanations[0].reviewStatus,'pending');
assert.equal((await (await request('/admin/bank?version='+missingVersion)).json()).items[0].question.explanation,'');

// Optional sections, per-section selection limit & bilingual translations
const optionalScheme={
  scoreFloor:'zero',
  sectionSelection:{mode:'choose',count:1},
  default:{correct:2,incorrect:0.5,unanswered:0},
  sections:[
    {id:'core',title:'Core',optional:false,selectionLimit:1},
    {id:'opt-a',title:'Optional A',optional:true},
    {id:'opt-b',title:'Optional B',optional:true}
  ]
};
const optQuestions=[
  {...question('c1','core',{translations:{hi:{text:'उदाहरण c1',options:[{id:'A',text:'एक'},{id:'B',text:'दो'}]}}})},
  question('c2','core'),
  question('oa1','opt-a'),
  question('ob1','opt-b')
];
const optGrade=gradePaper(optionalScheme,optQuestions,{c1:'A',ob1:'A'});
assert.equal(optGrade.maxMarks,4);
assert.equal(optGrade.score,4);
assert.throws(()=>gradePaper(optionalScheme,optQuestions,{c1:'A',c2:'A'}),/Attempt at most 1/);
assert.throws(()=>gradePaper(optionalScheme,optQuestions,{c1:'A',oa1:'A',ob1:'A'}),/Select at most 1 optional/);

// Draft metadata update allowed before publish, blocked after publish
const editableDraft={...draft,paperId:'editable-meta',slug:'editable-meta',title:'Initial Draft Title',free:true,expectedQuestions:2,questions:[questions[0],questions[2]]};
assert.equal((await request('/admin/drafts','POST',editableDraft)).status,200);
assert.equal((await request('/admin/drafts','POST',{...editableDraft,title:'Updated Draft Title',free:false})).status,200);
const catalog=await (await request('/catalog?kind=mock')).json();
assert.ok(catalog.items.some(item=>item.id==='demo'&&item.title==='Demo exam'));

console.log('ExamEngineX smoke passed');
