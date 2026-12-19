import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from './worker.js';
import {parseGeminiJson} from './mockcreator.js';
import {gradePaper} from './scoring.js';
import {checkedAnswerKey,officialKeyDifferences,reconcileExtraction} from './answer-review.js';
import {extractionFlags,sourceDifferences} from './source-audit.js';

assert.deepEqual(parseGeminiJson(String.raw`{"formula":"$a \times \frac{1}{2} \cdot b$","line":"a\nb","quoted":"\u0041"}`),
  {formula:String.raw`$a \times \frac{1}{2} \cdot b$`,line:'a\nb',quoted:'A'});
assert.throws(()=>parseGeminiJson('{"unfinished":'),SyntaxError);

const sql=new DatabaseSync(':memory:');
for(const file of ['0001_exams.sql','0002_mockcreator.sql','0003_explanation_batches.sql','0004_legacy_result_guard.sql','0005_ondemand_explanations.sql','0006_explanation_run_claim.sql'])sql.exec(readFileSync(new URL('./migrations/'+file,import.meta.url),'utf8').replace(/^\uFEFF/,''));
sql.exec(readFileSync(new URL('./migrations/0008_exam_archives.sql',import.meta.url),'utf8'));
sql.exec(readFileSync(new URL('./migrations/0009_published_question_counts.sql',import.meta.url),'utf8'));
sql.exec(readFileSync(new URL('./migrations/0010_deleted_drafts.sql',import.meta.url),'utf8'));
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
const owner='firebase:'+'1'.repeat(64);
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
for(const kind of ['mock','quiz']){
  const unused={...draft,kind,paperId:'unused-'+kind,slug:'unused-'+kind};
  const created=await (await request('/admin/drafts','POST',unused)).json();
  assert.equal((await request('/admin/drafts/'+created.versionId,'POST')).status,200);
  assert.equal((await request('/admin/drafts/'+created.versionId,'POST')).status,200);
  assert.equal((await request('/admin/drafts','POST',unused)).status,410);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM exam_papers WHERE id=?').get(unused.paperId).n,0);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM exam_questions WHERE version_id=?').get(created.versionId).n,0);
}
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
assert.equal((await request('/admin/legacy-results','POST',{apply:true,rows:[]})).status,404);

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

const trusted={...editableDraft,paperId:'trusted-demo',slug:'trusted-demo',origin:'ai',title:'ICET|2022',
  scheme:{...editableDraft.scheme,metadata:{sourceTrust:'google-sheet'}},
  questions:editableDraft.questions.map(q=>({...q,reviewStatus:undefined,conflicts:undefined}))};
const createTrusted=async payload=>{
  const response=await request('/admin/drafts','POST',payload);
  assert.equal(response.status,200);
  return (await response.json()).versionId;
};
const trustedId=await createTrusted(trusted);
assert.equal((await request('/admin/publish','POST',{versionId:trustedId,approved:true})).status,200);
const trustedAttempt='9c224eda-9e27-42fb-984a-d63bf93d07a9';
const started=await request('/attempts','POST',{kind:'mock',paperId:trusted.paperId,attemptId:trustedAttempt});
assert.equal(started.status,200);
const updated=await createTrusted({...trusted,identityKind:'mock',kind:'quiz',title:'ICET|2022 corrected',
  questions:trusted.questions.map((q,index)=>index===0?{...q,text:'Updated stem'}:q)});
assert.notEqual(updated,trustedId);
assert.equal((await request('/admin/publish','POST',{versionId:updated,approved:true})).status,200);
const row=sql.prepare('SELECT version_id FROM exam_attempts WHERE id=?').get(trustedAttempt);
assert.equal(row.version_id,trustedId);
const items=(await (await request('/admin/exams')).json()).items;
assert.equal(items.find(item=>item.paperId===trusted.paperId).title,'ICET|2022 corrected');
assert.equal(items.find(item=>item.paperId===trusted.paperId).kind,'quiz');
assert.equal(items.find(item=>item.paperId===trusted.paperId).identityKind,'mock');
assert.equal((await (await request('/catalog?kind=mock')).json()).items.some(item=>item.id===trusted.paperId),false);
assert.equal((await (await request('/catalog?kind=quiz')).json()).items.find(item=>item.id===trusted.paperId).kind,'quiz');
assert.equal((await (await request('/attempts/'+trustedAttempt)).json()).exam.kind,'mock');
const reclassifiedAttempt='8f10db1b-51bc-49cd-9290-a9d6dd983013';
assert.equal((await request('/attempts','POST',{kind:'mock',paperId:trusted.paperId,attemptId:reclassifiedAttempt})).status,404);
assert.equal((await request('/attempts','POST',{kind:'quiz',paperId:trusted.paperId,attemptId:reclassifiedAttempt})).status,200);
assert.equal(sql.prepare('SELECT version_id FROM exam_attempts WHERE id=?').get(reclassifiedAttempt).version_id,updated);
const guestOwner='guest:'+'3'.repeat(64);
const guestStart=(kind,paperId,attemptId=crypto.randomUUID())=>request('/attempts','POST',{kind,paperId,attemptId},guestOwner);
const race=await Promise.all([guestStart('mock','demo'),guestStart('mock','demo')]);
assert.deepEqual(race.map(response=>response.status).sort(),[200,403]);
assert.equal((await race.find(response=>response.status===403).json()).code,'GUEST_SAMPLE_USED');
const guestMock=await race.find(response=>response.ok).json();
assert.equal((await guestStart('mock','demo',guestMock.id)).status,200);
assert.equal((await guestStart('quiz',trusted.paperId)).status,200);
assert.equal((await (await guestStart('quiz',trusted.paperId)).json()).code,'GUEST_SAMPLE_USED');
const collision=await createTrusted({...trusted,kind:'quiz',paperId:'another-quiz'});
assert.equal((await request('/admin/publish','POST',{versionId:collision,approved:true})).status,409);

assert.equal((await request('/admin/unpublish','POST',{kind:'mock',paperId:trusted.paperId,versionId:updated})).status,200);
assert.equal((await request('/admin/archive','POST',{kind:'mock',paperId:trusted.paperId,archived:true})).status,200);
assert.equal((await request('/admin/publish','POST',{versionId:updated,approved:true})).status,409);
assert.equal((await request('/admin/archive','POST',{kind:'mock',paperId:trusted.paperId,archived:false})).status,200);
assert.equal((await request('/admin/publish','POST',{versionId:updated,approved:true})).status,200);
assert.equal(sql.prepare('SELECT version_id FROM exam_attempts WHERE id=?').get(trustedAttempt).version_id,trustedId);

const examAnalytics=await (await request('/admin/analytics')).json();
assert.equal(examAnalytics.source,'examenginex');
assert.ok(examAnalytics.starts>=2);
assert.ok(examAnalytics.completions>=1);
assert.ok(examAnalytics.kinds.some(row=>row.kind==='mock'));
const accessPaper=await (await request('/access/paper?kind=quiz&id=trusted-demo')).json();
assert.equal(accessPaper.versionId,updated);
assert.equal(accessPaper.identityKind,'mock');
const paid=await createTrusted({...trusted,free:false,scheme:{...trusted.scheme,metadata:{...trusted.scheme.metadata,price:149}},paperId:'paid-regression',slug:'paid-regression'});
assert.equal((await request('/admin/publish','POST',{versionId:paid,approved:true})).status,200);
const quotedPaper=await (await request('/access/paper?kind=mock&id=paid-regression')).json();
assert.equal(quotedPaper.free,false);
assert.equal(Number(quotedPaper.price),149);
const paidStart={kind:'mock',paperId:'paid-regression',attemptId:'c777a863-3a4f-4eae-82c9-475022d3ad3e'};
const startPaid=header=>worker.fetch(new Request('https://examenginex.test/attempts',{
  method:'POST',headers:{Authorization:'Bearer '+EXAM_GATEWAY_SECRET,'X-Exam-Owner':'firebase:'+'9'.repeat(64),
    'X-Exam-Entitled-Version':header},body:JSON.stringify(paidStart)
}),env);
assert.equal((await startPaid('0'.repeat(64))).status,403);
assert.equal((await startPaid(paid)).status,200);
const paidOwner='firebase:'+'9'.repeat(64);
assert.equal((await request('/attempts','POST',paidStart,paidOwner)).status,200);
assert.equal((await request('/attempts','POST',{...paidStart,attemptId:crypto.randomUUID()},paidOwner)).status,403);
const explanationUrl='/attempts/'+paidStart.attemptId+'/explanations?questionId='+encodeURIComponent(trusted.questions[0].id);
assert.equal((await request(explanationUrl,'GET',undefined,paidOwner)).status,409);
const paidResult=await (await request('/attempts/'+paidStart.attemptId+'/submit','POST',{revision:0,answers:{}},paidOwner)).json();
assert.ok(paidResult.submittedAt);
assert.ok(paidResult.questions.every(q=>!Object.hasOwn(q,'explanation')));
assert.equal((await request(explanationUrl,'GET',undefined,paidOwner)).status,403);
assert.equal((await request(explanationUrl,'GET',undefined,'firebase:'+'8'.repeat(64))).status,404);
assert.equal((await worker.fetch(new Request('https://examenginex.test'+explanationUrl,{
  headers:{Authorization:'Bearer '+EXAM_GATEWAY_SECRET,'X-Exam-Owner':paidOwner,'X-Explanation-Attempt':paidStart.attemptId}
}),env)).status,200);

const staleFree=await createTrusted({...trusted,free:true,paperId:'stale-free-paid-regression',slug:'stale-free-paid-regression',
  scheme:{...trusted.scheme,metadata:{...trusted.scheme.metadata,price:250}}});
assert.equal((await request('/admin/publish','POST',{versionId:staleFree,approved:true})).status,200);
const staleFreeCatalog=(await (await request('/catalog?kind=mock')).json()).items.find(item=>item.id==='stale-free-paid-regression');
assert.equal(staleFreeCatalog.free,true);
const staleFreePaper=await (await request('/access/paper?kind=mock&id=stale-free-paid-regression')).json();
assert.equal(staleFreePaper.free,true);
assert.equal(Number(staleFreePaper.price),250);
const staleFreeStart={kind:'mock',paperId:'stale-free-paid-regression',attemptId:crypto.randomUUID()};
assert.equal((await request('/attempts','POST',staleFreeStart)).status,200);
const zeroPrice=await createTrusted({...trusted,free:false,paperId:'zero-price-regression',slug:'zero-price-regression',
  scheme:{...trusted.scheme,metadata:{...trusted.scheme.metadata,price:0}}});
assert.equal((await request('/admin/publish','POST',{versionId:zeroPrice,approved:true})).status,200);
assert.equal((await (await request('/catalog?kind=mock')).json()).items.find(item=>item.id==='zero-price-regression').free,false);
assert.equal((await (await request('/access/paper?kind=mock&id=zero-price-regression')).json()).free,false);
assert.equal((await request('/attempts','POST',{kind:'mock',paperId:'zero-price-regression',attemptId:crypto.randomUUID()})).status,403);

const legacyFree=await createTrusted({...trusted,free:false,paperId:'legacy-free-regression',slug:'legacy-free-regression',
  scheme:{...trusted.scheme,metadata:{sourceTrust:'google-sheet'}}});
assert.equal((await request('/admin/publish','POST',{versionId:legacyFree,approved:true})).status,200);
assert.equal((await (await request('/catalog?kind=mock')).json()).items.find(item=>item.id==='legacy-free-regression').free,false);
assert.equal((await request('/attempts','POST',{kind:'mock',paperId:'legacy-free-regression',attemptId:crypto.randomUUID()})).status,403);


const diagram='crop/'+'1'.repeat(64)+'/'+'2'.repeat(64);
const optionDiagram='crop/'+'1'.repeat(64)+'/'+'3'.repeat(64);
const foreignDiagram='crop/'+'1'.repeat(64)+'/'+'4'.repeat(64);
env.EXAM_ASSETS={get:async key=>[diagram,optionDiagram,foreignDiagram].includes(key)
  ?{arrayBuffer:async()=>new Uint8Array([1,2,3]).buffer,customMetadata:{}}:null};
const visualVersion=await createTrusted({...trusted,paperId:'visual-review',slug:'visual-review',
  questions:[{...trusted.questions[0],sourceAsset:diagram,options:[{id:'A',text:'',sourceAsset:optionDiagram},{id:'B',text:'Other option'}]},
    trusted.questions[1]]});
assert.equal((await request('/admin/publish','POST',{approved:true,versionId:visualVersion})).status,200);
const visualAttempt=crypto.randomUUID();
assert.equal((await request('/attempts','POST',{kind:'mock',paperId:'visual-review',attemptId:visualAttempt})).status,200);
const visualPath='/attempts/'+visualAttempt+'/assets/';
assert.equal((await request(visualPath+diagram)).status,409);
assert.equal((await request('/attempts/'+visualAttempt+'/submit','POST',{revision:0,answers:{}})).status,200);
assert.equal((await request(visualPath+diagram,'GET',undefined,'guest:'+'2'.repeat(64))).status,404);
assert.equal((await request(visualPath+foreignDiagram)).status,404);
assert.equal((await (await request(visualPath+diagram)).json()).base64,'AQID');
assert.equal((await (await request(visualPath+optionDiagram)).json()).base64,'AQID');

console.log('ExamEngineX smoke passed');
