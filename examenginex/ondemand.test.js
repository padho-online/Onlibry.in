// examenginex/ondemand.test.js
// Focused tests for the on-demand explanation lifecycle. The Gemini provider is
// replaced with a deterministic mock; these tests never call the network.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {
  adminExplanationAction,
  adminExplanationList,
  consumeOnDemandExplanation,
  contentHash,
  questionBlockReason,
  requestExplanation,
  validateExplanation
} from './ondemand.js';

const sql=new DatabaseSync(':memory:');
for(const file of ['0001_exams.sql','0002_mockcreator.sql','0003_explanation_batches.sql','0004_legacy_result_guard.sql','0005_ondemand_explanations.sql','0006_explanation_run_claim.sql']){
  sql.exec(readFileSync(new URL('./migrations/'+file,import.meta.url),'utf8').replace(/^\uFEFF/,''));
}
const prepare=query=>({bind:(...params)=>({
  first:async()=>sql.prepare(query).get(...params)||null,
  all:async()=>({results:sql.prepare(query).all(...params)}),
  run:()=>({meta:{changes:sql.prepare(query).run(...params).changes}})
})});
const db={prepare,batch:async statements=>statements.map(s=>s.run())};

const VERSION='a'.repeat(64);
const KIND='mock';
const scheme={scoreFloor:'none',default:{correct:1,incorrect:0,unanswered:0},sections:[{id:'s1',title:'Section'}]};
sql.prepare('INSERT INTO exam_papers (kind,id,slug,title,free) VALUES (?,?,?,?,?)').run(KIND,'paper-1','Paper|1','Paper One',1);
sql.prepare('INSERT INTO exam_versions (id,kind,paper_id,duration_seconds,scheme,origin,created_at) VALUES (?,?,?,?,?,?,?)')
  .run(VERSION,KIND,'paper-1',3600,JSON.stringify(scheme),'legacy',Date.now());

function baseQuestion(overrides={}){
  return {
    id:'q1',sectionId:'s1',text:'What is 2 + 2?',
    options:[{id:'A',text:'4'},{id:'B',text:'5'},{id:'C',text:'6'},{id:'D',text:'7'}],
    correctOptionId:'A',language:'en',reviewStatus:'approved',...overrides
  };
}
function seedQuestion(question){
  const existing=sql.prepare('SELECT 1 FROM exam_questions WHERE version_id=? AND id=?').get(VERSION,question.id);
  if(existing){
    sql.prepare('UPDATE exam_questions SET content=? WHERE version_id=? AND id=?').run(JSON.stringify(question),VERSION,question.id);
  }else{
    const position=sql.prepare('SELECT count(*) AS c FROM exam_questions WHERE version_id=?').get(VERSION).c;
    sql.prepare('INSERT INTO exam_questions (version_id,position,id,content) VALUES (?,?,?,?)').run(VERSION,position,question.id,JSON.stringify(question));
  }
}

const attempts={submitted:{version_id:VERSION,submitted_at:Date.now(),owner:'guest:'+'1'.repeat(64)},
  open:{version_id:VERSION,submitted_at:null,owner:'guest:'+'1'.repeat(64)}};

const queued=[];
const env={EXAMS:db,GEMINI_API_KEY:'test-key',GEMINI_MODEL:'gemini-2.5-flash',
  EXAM_QUEUE:{sendBatch:async messages=>{queued.push(...messages)}}};

function queueMessage(index){return {body:queued[index].body,acked:false,retried:null,
  ack(){this.acked=true;},retry(options){this.retried=options;}};}

// ---- Provider mock ----
const provider={mode:'ok',payload:{explanation:'Because 2 + 2 equals 4.',independentAnswer:'A',answerConflict:false,conflictReason:null},calls:0};
const realFetch=globalThis.fetch;
globalThis.fetch=async(url,options)=>{
  provider.calls++;
  if(provider.mode==='fail')return new Response('{}',{status:500,headers:{'Content-Type':'application/json'}});
  const body=provider.payload;
  return new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(body)}]}}]}),
    {status:200,headers:{'Content-Type':'application/json'}});
};

const question=baseQuestion();
seedQuestion(question);

// 1. Content hash identity
{
  const h1=await contentHash(question,'en');
  const h2=await contentHash({...question,text:'What is 3 + 3?'},'en');
  const h3=await contentHash({...question,legacyNotes:'metadata only'},'en');
  const h4=await contentHash({...question,options:[{id:'A',text:'4'},{id:'B',text:'Four'},{id:'C',text:'6'},{id:'D',text:'7'}]},'en');
  assert.notEqual(h1,h2,'question text edit must change the hash');
  assert.equal(h1,h3,'non-content metadata must not change the hash');
  assert.notEqual(h1,h4,'option edit must change the hash');
}

// 2. Unsubmitted attempts cannot request explanations
{
  const denied=await requestExplanation({db,env,attempt:attempts.open,questionId:'q1'});
  assert.equal(denied.status,409);
  assert.equal(queued.length,0);
}

// 3. First request generates exactly one job, later requests reuse it
{
  const first=await requestExplanation({db,env,attempt:attempts.submitted,questionId:'q1'});
  assert.equal(first.status,'generating');
  assert.equal(queued.length,1);
  assert.equal(queued[0].body.kind,'explanation-ondemand');

  // repeated clicks / concurrent tabs while the lease is active
  const again=await requestExplanation({db,env,attempt:attempts.submitted,questionId:'q1'});
  assert.equal(again.status,'generating');
  const poll=await requestExplanation({db,env,attempt:attempts.submitted,questionId:'q1',method:'GET'});
  assert.equal(poll.status,'generating');
  assert.equal(queued.length,1,'duplicate requests must reuse the same job');

  const message=queueMessage(0);
  await Promise.all([consumeOnDemandExplanation(message,env),consumeOnDemandExplanation(queueMessage(0),env)]);
  assert.equal(message.acked,true);
  assert.equal(provider.calls,1);

  const cached=await requestExplanation({db,env,attempt:attempts.submitted,questionId:'q1'});
  assert.equal(cached.status,'ready');
  assert.match(cached.explanation,/2 \+ 2/);
  assert.equal(queued.length,1,'ready explanations must never be regenerated on demand');
}

// 4. Admin manual edit is reused by every student
{
  const saved=await adminExplanationAction(db,env,{versionId:VERSION,questionId:'q1',action:'save',text:'Manual explanation.'});
  assert.equal(saved.status,'ready');
  const student=await requestExplanation({db,env,attempt:attempts.submitted,questionId:'q1'});
  assert.equal(student.status,'ready');
  assert.equal(student.explanation,'Manual explanation.');
}

// 5. Editing the question invalidates the stored explanation for the new hash
{
  const edited=baseQuestion({text:'What is 4 + 4?',options:[{id:'A',text:'8'},{id:'B',text:'5'},{id:'C',text:'6'},{id:'D',text:'7'}]});
  seedQuestion(edited);
  const response=await requestExplanation({db,env,attempt:attempts.submitted,questionId:'q1'});
  assert.equal(response.status,'generating','edited content must not serve the old explanation');
  assert.equal(queued.length,2);
  const list=await adminExplanationList(db,VERSION);
  assert.equal(list.items[0].status,'generating');
  // old hash row is preserved for history
  const rows=sql.prepare('SELECT content_hash,status FROM exam_explanations WHERE version_id=? AND question_id=?').all(VERSION,'q1');
  assert.equal(rows.length,2);
}

// 6. Failure keeps the job retryable and a later click can reclaim it
{
  provider.mode='fail';
  const failed=queueMessage(1);
  await consumeOnDemandExplanation(failed,env);
  assert.equal(failed.retried,null);
  assert.equal(failed.acked,true);
  const row=sql.prepare('SELECT status,lease_until FROM exam_explanations WHERE version_id=? AND question_id=? ORDER BY updated_at DESC LIMIT 1').get(VERSION,'q1');
  assert.equal(row.status,'failed');
  assert.equal((await requestExplanation({db,env,attempt:attempts.submitted,questionId:'q1'})).status,'failed');
  sql.prepare("UPDATE exam_explanations SET updated_at=? WHERE status='failed'").run(Date.now()-31000);
  provider.mode='ok';
  const retry=await requestExplanation({db,env,attempt:attempts.submitted,questionId:'q1'});
  assert.equal(retry.status,'generating');
  assert.equal(queued.length,3);
}

// 7. Corrupted content is flagged, never explained
{
  const corrupted=baseQuestion({id:'q2',options:[{id:'A',text:'4'},{id:'B',text:'4'},{id:'C',text:'6'},{id:'D',text:'7'}]});
  seedQuestion(corrupted);
  assert.match(questionBlockReason(corrupted),/DUPLICATE_OPTIONS/);
  const response=await requestExplanation({db,env,attempt:attempts.submitted,questionId:'q2'});
  assert.equal(response.status,'needs_review');
  assert.equal(queued.length,3,'corrupted questions must not be queued');
  const list=await adminExplanationList(db,VERSION);
  const entry=list.items.find(item=>item.questionId==='q2');
  assert.equal(entry.status,'needs_review');
}

// 8. Model answer conflicts are routed to review
{
  assert.deepEqual(
    validateExplanation({explanation:'A is correct.',answerConflict:false,independentAnswer:'B'},question),
    {status:'needs_review',text:'A is correct.',validation:'conflict',failure:'Model answer disagrees with the stored key'}
  );
  assert.throws(()=>validateExplanation({explanation:'A is correct.',answerConflict:false},question),/Missing independent answer/);
}

// 9. Admin regenerate only affects one question
{
  const done=queueMessage(2);
  await consumeOnDemandExplanation(done,env);
  const row=sql.prepare('SELECT status FROM exam_explanations WHERE version_id=? AND question_id=? ORDER BY updated_at DESC LIMIT 1').get(VERSION,'q1');
  assert.equal(row.status,'ready');
  const regenerated=await adminExplanationAction(db,env,{versionId:VERSION,questionId:'q1',action:'regenerate'});
  assert.equal(regenerated.status,'generating');
  assert.equal(queued.length,4);
  const q2=await adminExplanationList(db,VERSION);
  assert.equal(q2.items.find(item=>item.questionId==='q2').status,'needs_review','other questions must be untouched');
}

const preset=baseQuestion({id:'preset',explanation:'Previously reviewed explanation'});
seedQuestion(preset);
const preexistingCalls=provider.calls;
assert.equal((await requestExplanation({db,env,attempt:attempts.submitted,questionId:'preset',method:'GET'})).explanation,preset.explanation);
assert.equal((await requestExplanation({db,env,attempt:attempts.submitted,questionId:'preset'})).status,'ready');
assert.equal(provider.calls,preexistingCalls);
assert.notEqual(await contentHash(question),await contentHash({...question,sourceAsset:'crop/revised'}));
assert.match(questionBlockReason({...question,conflicts:['Missing evidence']}),/review/);
globalThis.fetch=realFetch;
console.log('ondemand tests passed');
