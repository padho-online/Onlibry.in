import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from './worker.js';
import {gradePaper} from './scoring.js';
import {extractionFlags,sourceDifferences} from './source-audit.js';

const sql=new DatabaseSync(':memory:');
for(const file of ['0001_exams.sql','0002_mockcreator.sql'])sql.exec(readFileSync(new URL('./migrations/'+file,import.meta.url),'utf8').replace(/^\uFEFF/,''));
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
console.log('ExamEngineX smoke passed');
