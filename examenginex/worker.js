import {validateExamDraft} from './trusted-import.js';
import {isRetiredExam} from './retired-papers.js';
import {uploadOrigin,verifyUploadGrant} from './source-upload.js';
import {missingSourceCrop,readCrop,uploadCrop} from './crops.js';
import {adminExplanationAction,adminExplanationList,consumeOnDemandExplanation,requestExplanation} from './ondemand.js';
import {officialKeyDifferences} from './answer-review.js';
import {sourceDifferences} from './source-audit.js';
import {consumeSources,processingStatus,readFinalKey,readSourceInventory,registerSource,saveSourceAudit,storeFinalKey} from './mockcreator.js';
import {candidatePaper,gradePaper,paperMarking,validateAnswers} from './scoring.js';
import {auditPaper} from './audit-rules.js';
import {deleteLegacyActivity,legacyActivityPage,readActivity,writeActivity} from './activity.js';
import {applyExamBulkBatch,buildSafeSheetExportRows,deleteExamTaxonomy,exportExamCatalog,getExamBulkHistory,getExamBulkSettings,listExamTaxonomy,previewExamBulkChanges,rollbackExamBackup,saveExamBulkSettings,upsertExamTaxonomy} from './bulk.js';

const NO_CACHE={'Cache-Control':'no-store'};
const json=(data,status=200)=>Response.json(data,{status,headers:NO_CACHE});
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const kindOk=kind=>kind==='mock'||kind==='quiz';
const markedFree = value => value === 1 || value === true;
function publishedMark(row) {
  if (row.free !== 0 && row.free !== 1) return null;
  if (row.versionMark != null && row.versionMark !== (row.free ? 'true' : 'false')) return null;
  return markedFree(row.free);
}
const idOk=id=>typeof id==='string'&&id.length>0&&id.length<=180;
const hash=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),x=>x.toString(16).padStart(2,'0')).join('');
const first=(db,sql,...params)=>db.prepare(sql).bind(...params).first();
const all=(db,sql,...params)=>db.prepare(sql).bind(...params).all().then(result=>result.results);
const run=(db,sql,...params)=>db.prepare(sql).bind(...params).run();
const summary=a=>({id:a.id,startedAt:a.started_at,expiresAt:a.expires_at,revision:a.revision,answers:JSON.parse(a.answers),submittedAt:a.submitted_at});
class RequestError extends Error {
  constructor(message,status=400,code){super(message);this.status=status;this.code=code;}
}

function secureEqual(a,b){
  if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;
  let mismatch=0;
  for(let i=0;i<a.length;i++)mismatch|=a.charCodeAt(i)^b.charCodeAt(i);
  return mismatch===0;
}

// The caller credential is rotated in place. Both the existing binding and the
// overlap binding are accepted so the previous caller keeps working until its
// signed links and upload grants have drained. See
// docs/CLOUDFLARE_MIGRATION.md#gateway-credential-recovery-and-rotation-plan.
function gatewayKeys(env){
  return [env.EXAM_GATEWAY_SECRET,env.EXAM_GATEWAY_SECRET_NEXT]
    .filter(key=>typeof key==='string'&&key.length>=32);
}

function gateway(request,env){
  // Cloudflare service-to-service calls from SubscriptionX use a dedicated
  // secret so the Vercel gateway credential never has to be shared with it.
  const internal=request.headers.get('X-Subscription-Service')||'';
  const internalKey=env.SUBSCRIPTION_INTERNAL_SECRET;
  if(typeof internalKey==='string'&&internalKey.length>=32&&secureEqual(internal,internalKey))return true;
  const provided=request.headers.get('Authorization')||'';
  return gatewayKeys(env).some(key=>secureEqual(provided,'Bearer '+key));
}

async function readBody(request){
  const body=await request.text();
  if(body.length>1_500_000)throw new RequestError('Request exceeds 1.5 MB',413);
  try{return JSON.parse(body);}
  catch{throw new RequestError('Invalid JSON');}
}

function ownerHeader(request){
  const owner=request.headers.get('X-Exam-Owner')||'';
  if(!/^(firebase|guest):[a-f0-9]{64}$/.test(owner))throw new RequestError('Session required',401);
  return owner;
}

async function loadQuestions(db,versionId){
  const rows=await all(db,'SELECT content FROM exam_questions WHERE version_id=? ORDER BY position',versionId);
  return rows.map(row=>JSON.parse(row.content));
}

async function getAttempt(db,id,owner){
  if(!uuid.test(id))throw new RequestError('Attempt not found',404);
  const row=await first(db,`SELECT a.*,v.scheme,p.id AS paperId,p.slug,p.free,v.duration_seconds AS durationSeconds,
    coalesce(json_extract(v.scheme,'$.examination.kind'),p.kind) AS examKind,coalesce(json_extract(v.scheme,'$.examination.title'),p.title) AS title FROM exam_attempts a JOIN exam_versions v ON v.id=a.version_id
    JOIN exam_papers p ON p.kind=v.kind AND p.id=v.paper_id WHERE a.id=? AND a.owner=?`,id,owner);
  if(!row)throw new RequestError('Attempt not found',404);
  return row;
}

function attemptExam(attempt){
  const scheme=JSON.parse(attempt.scheme);
  return {id:attempt.paperId,slug:attempt.slug,kind:attempt.examKind,title:attempt.title,
    durationSeconds:attempt.durationSeconds,free:markedFree(attempt.free),
    metadata:scheme.metadata,markingDefault:scheme.default};
}

async function result(db,attempt){
  const questions=await loadQuestions(db,attempt.version_id);
  return {
    ...summary(attempt),exam:attemptExam(attempt),title:attempt.title,score:JSON.parse(attempt.score),
    questions:questions.map(({id,sectionId,text,options,sourceAsset,passage,passageTitle,language,translations,correctOptionId})=>({
      id,sectionId,text,options:options.map(({id,text,sourceAsset})=>({id,text,sourceAsset})),
      sourceAsset,passage,passageTitle,language,translations,correctOptionId
    }))
  };
}

async function finish(db,attempt,provided){
  if(attempt.submitted_at!==null)return result(db,attempt);
  const questions=await loadQuestions(db,attempt.version_id);
  const scheme=JSON.parse(attempt.scheme);
  const now=Date.now();
  const answers=provided&&attempt.expires_at>now?provided.answers:JSON.parse(attempt.answers);
  if(provided&&attempt.expires_at>now&&provided.revision!==attempt.revision)throw new RequestError('Attempt was updated. Reload answers.',409);
  let score;
  try {score=gradePaper(scheme,questions,answers);}
  catch(e){throw new RequestError(e.message);}
  const update=await run(db,`UPDATE exam_attempts SET answers=?,score=?,submitted_at=?,revision=revision+1
    WHERE id=? AND owner=? AND revision=? AND submitted_at IS NULL`,JSON.stringify(answers),JSON.stringify(score),now,attempt.id,attempt.owner,attempt.revision);
  const latest=await getAttempt(db,attempt.id,attempt.owner);
  if(!update.meta.changes&&latest.submitted_at===null)throw new RequestError('Attempt was updated. Reload answers.',409);
  return result(db,latest);
}

async function start(db,body,request){
  const owner=ownerHeader(request);
  if(!kindOk(body.kind)||!idOk(body.paperId)||!uuid.test(body.attemptId))throw new RequestError('Invalid attempt request');
  const prior=await first(db,'SELECT owner,version_id FROM exam_attempts WHERE id=?',body.attemptId);
  if(prior){
    if(prior.owner!==owner)throw new RequestError('Attempt not found',404);
    return getAttempt(db,body.attemptId,owner);
  }
  const paper=await first(db,`SELECT p.id,p.free,json_type(v.scheme,'$.examination.free') AS versionMark,json_extract(v.scheme,'$.metadata.price') AS price,v.id AS version_id,v.duration_seconds FROM exam_papers p
    JOIN exam_versions v ON v.id=p.active_version AND v.state='published' WHERE coalesce(json_extract(v.scheme,'$.examination.kind'),p.kind)=? AND p.id=?`,body.kind,body.paperId);
  if(!paper)throw new RequestError('Paper not found',404);
  if (publishedMark(paper) === null) throw new RequestError('Administrator review required for exam marking',409);
  if(!markedFree(paper.free)&&(!owner.startsWith('firebase:')||(request.headers.get('X-Exam-Entitled')!=='yes'&&request.headers.get('X-Exam-Entitled-Version')!==paper.version_id)))throw new RequestError('Paper access required',403);
  const now=Date.now();
  const inserted = await run(db,`INSERT INTO exam_attempts(id,owner,version_id,started_at,expires_at)
    SELECT ?,?,?,?,?
    WHERE ? = 0 OR NOT EXISTS (
      SELECT 1 FROM exam_attempts a JOIN exam_versions v ON v.id=a.version_id
      WHERE a.owner=? AND coalesce(json_extract(v.scheme,'$.examination.kind'),v.kind)=?
    )
    ON CONFLICT(id) DO NOTHING`,body.attemptId,owner,paper.version_id,now,now+paper.duration_seconds*1000,
    Number(owner.startsWith('guest:')),owner,body.kind);
  if (!inserted.meta.changes && owner.startsWith('guest:')) {
    const existing = await first(db,'SELECT owner FROM exam_attempts WHERE id=?',body.attemptId);
    if (!existing) throw new RequestError('You have used your guest attempt. Sign in to start another.',403,'GUEST_SAMPLE_USED');
  }
  return getAttempt(db,body.attemptId,owner);
}

function publicationBody(body){
  if(isRetiredExam(body.kind,body.paperId))throw new RequestError('Paper is retired',410);
  if(!kindOk(body.kind)||!idOk(body.paperId)||!idOk(body.slug)||!idOk(body.title)||typeof body.free!=='boolean')throw new RequestError('Invalid paper metadata');
  if(!Number.isInteger(body.durationSeconds)||body.durationSeconds<1||body.durationSeconds>86400||!['legacy','original','ai'].includes(body.origin))throw new RequestError('Invalid exam metadata');
  if(!Number.isInteger(body.expectedQuestions)||body.expectedQuestions!==body.questions?.length)throw new RequestError('Question count must match the source');
  try{paperMarking(body.scheme,body.questions,{allowUnresolvedAnswers:body.origin==='original'});}
  catch(e){throw new RequestError(e.message);}
  for(const q of body.questions){
    if(typeof q.text!=='string'||(!q.text.trim()&&!q.sourceAsset)||q.options.some(o=>typeof o.text!=='string'||(!o.text.trim()&&!o.sourceAsset)))throw new RequestError('Incomplete question content');
    if(JSON.stringify(q).length>48_000)throw new RequestError('Individual question too large. Store binary assets in R2.');
  }
  if(body.origin==='original'&&!idOk(body.sourceKey))throw new RequestError('Original paper source required');
}

async function saveDraft(db,body){
  publicationBody(body);
  const identityKind=body.identityKind??body.kind;
  if(!kindOk(identityKind)||isRetiredExam(identityKind,body.paperId))throw new RequestError('Invalid exam identity');
  const scheme={...body.scheme,examination:{title:body.title,expectedQuestions:body.expectedQuestions,free:body.free,
    ...(body.kind!==identityKind?{kind:body.kind}:{})}};
  const definition={kind:identityKind,paperId:body.paperId,slug:body.slug,title:body.title,free:body.free,durationSeconds:body.durationSeconds,
    origin:body.origin,sourceKey:body.sourceKey??null,scheme,questions:body.questions};
  const versionId=await hash(JSON.stringify(definition));
  if(await first(db,'SELECT 1 FROM exam_deleted_drafts WHERE version_id=?',versionId))
    throw new RequestError('This draft was permanently deleted',410);
  const existing=await first(db,'SELECT id,slug,title,free,active_version FROM exam_papers WHERE kind=? AND id=?',identityKind,body.paperId);
  if(body.identityKind&&!existing)throw new RequestError('Exam identity not found',404);
  if(existing&&existing.slug!==body.slug)throw new RequestError('Catalog link is fixed for an existing exam',409);
  const version=await first(db,'SELECT state FROM exam_versions WHERE id=?',versionId);
  if(version)return {versionId,state:version.state};
  const prepare=(sql,...params)=>db.prepare(sql).bind(...params);
  const chunks=[];
  let rows=[], bytes=0;
  for(const [position,q] of body.questions.entries()){
    const row=[position,q.id,q];
    const size=new TextEncoder().encode(JSON.stringify(row)).byteLength;
    if(rows.length&&bytes+size>80_000){chunks.push(rows);rows=[];bytes=0;}
    rows.push(row);bytes+=size;
  }
  if(rows.length)chunks.push(rows);
  const statements=[
    prepare('INSERT INTO exam_papers (kind,id,slug,title,free) SELECT ?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM exam_deleted_drafts WHERE version_id=?) ON CONFLICT(kind,id) DO NOTHING',identityKind,body.paperId,body.slug,body.title,body.free?1:0,versionId),
  ];
  statements.push(
    prepare('INSERT INTO exam_versions (id,kind,paper_id,duration_seconds,scheme,origin,source_key,created_at) SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM exam_deleted_drafts WHERE version_id=?) ON CONFLICT(id) DO NOTHING',
      versionId,identityKind,body.paperId,body.durationSeconds,JSON.stringify(scheme),body.origin,body.sourceKey??null,Date.now(),versionId),
    ...chunks.map(chunk=>prepare(`INSERT INTO exam_questions (version_id,position,id,content)
      SELECT ?,json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]')
      FROM json_each(?) WHERE EXISTS(SELECT 1 FROM exam_versions WHERE id=? AND state='draft')
      ON CONFLICT(version_id,position) DO NOTHING`,versionId,JSON.stringify(chunk),versionId))
  );
  const written=await db.batch(statements);
  const versionInsertResult=written[1];
  const state=versionInsertResult.meta.changes?'draft':(await first(db,'SELECT state FROM exam_versions WHERE id=?',versionId))?.state;
  if(!state)throw new RequestError('This draft was permanently deleted',410);
  return {versionId,state};
}

async function deleteDraft(db,versionId){
  const stmt=(sql,...values)=>db.prepare(sql).bind(...values);
  const marked='SELECT version_id FROM exam_deleted_drafts WHERE version_id=?';
  const parent=await first(db,'SELECT kind,paper_id FROM exam_versions WHERE id=?',versionId);
  await db.batch([
    stmt(`INSERT OR IGNORE INTO exam_deleted_drafts(version_id)
      SELECT v.id FROM exam_versions v JOIN exam_papers p ON p.kind=v.kind AND p.id=v.paper_id
      WHERE v.id=? AND v.state='draft' AND v.source_key IS NULL AND p.active_version IS NULL
        AND NOT EXISTS (SELECT 1 FROM exam_attempts a WHERE a.version_id=v.id)
        AND NOT EXISTS (SELECT 1 FROM exam_versions published
          WHERE published.kind=v.kind AND published.paper_id=v.paper_id AND published.state='published')
        AND NOT EXISTS (SELECT 1 FROM exam_explanation_batches b WHERE b.version_id=v.id AND b.state IN ('queued','processing'))
        AND NOT EXISTS (SELECT 1 FROM exam_explanations e WHERE e.version_id=v.id AND e.status='generating')`,versionId),
    ...['exam_questions','exam_explanations','exam_explanation_batches'].map(table=>
      stmt(`DELETE FROM ${table} WHERE version_id IN (${marked})`,versionId)),
    stmt(`DELETE FROM exam_archives WHERE (kind,paper_id) IN
      (SELECT kind,paper_id FROM exam_versions WHERE id IN (${marked}))
      AND NOT EXISTS (SELECT 1 FROM exam_versions other
        WHERE other.kind=exam_archives.kind AND other.paper_id=exam_archives.paper_id AND other.id<>?)`,versionId,versionId),
    stmt(`DELETE FROM exam_versions WHERE id IN (${marked})`,versionId),
    ...(parent?[stmt(`DELETE FROM exam_papers
      WHERE kind=? AND id=? AND active_version IS NULL AND EXISTS (${marked})
      AND NOT EXISTS (SELECT 1 FROM exam_versions WHERE kind=? AND paper_id=?)`,
      parent.kind,parent.paper_id,versionId,parent.kind,parent.paper_id)]:[])
  ]);
  if(!await first(db,marked,versionId))
    throw new RequestError('Only unused drafts without a source asset or publication history can be deleted',409);
  return {deleted:true};
}

async function publish(db,body,assets,{automatic=false,editorialAnswers=[]}={}){
  if(body.approved!==true||!/^[a-f0-9]{64}$/.test(body.versionId||''))throw new RequestError('Manual approval required');
  const v=await first(db,`SELECT v.*,p.slug,p.title FROM exam_versions v
    JOIN exam_papers p ON p.kind=v.kind AND p.id=v.paper_id WHERE v.id=?`,body.versionId);
  if(!v)throw new RequestError('Version not found',404);
  if(isRetiredExam(v.kind,v.paper_id))throw new RequestError('Paper is retired',410);
  if(await first(db,'SELECT 1 FROM exam_archives WHERE kind=? AND paper_id=?',v.kind,v.paper_id)){
    throw new RequestError('Restore the archived exam before publishing',409);
  }
  const scheme=JSON.parse(v.scheme);
  const free=typeof scheme.examination?.free==='boolean'?Number(scheme.examination.free):null;
  const displayKind=scheme.examination?.kind??v.kind;
  if(isRetiredExam(displayKind,v.paper_id))throw new RequestError('Paper is retired',410);
  const eligible=`NOT EXISTS(SELECT 1 FROM exam_archives WHERE kind=? AND paper_id=?)
    AND NOT EXISTS(SELECT 1 FROM exam_papers p JOIN exam_versions current ON current.id=p.active_version
      WHERE coalesce(json_extract(current.scheme,'$.examination.kind'),p.kind)=?
      AND (p.id=? OR p.slug=?) AND (p.kind<>? OR p.id<>?))`;
  const guard=[v.kind,v.paper_id,displayKind,v.paper_id,v.slug,v.kind,v.paper_id];
  if(v.state==='published'){
    if(!automatic){
      const changed=await run(db,`UPDATE exam_papers SET active_version=?,free=coalesce(?,free)
        WHERE kind=? AND id=? AND ${eligible}`,v.id,free,v.kind,v.paper_id,...guard);
      if(!changed.meta.changes)throw new RequestError('The destination exam type already uses this ID or link, or the exam is archived',409);
    }
    return {versionId:v.id,state:v.state};
  }
  const questions=await loadQuestions(db,v.id);
  const validation=validateExamDraft({scheme,title:scheme.examination?.title??v.title,durationSeconds:v.duration_seconds,
    expectedQuestions:scheme.examination?.expectedQuestions??questions.length,questions});
  if(validation.errors.length)throw new RequestError(validation.errors[0],409);
  if(v.origin==='original'){
    if(!/^source\/[a-f0-9]{64}$/.test(v.source_key||'')||!await assets?.head(v.source_key))throw new RequestError('Verified original source required',409);
    if(await missingSourceCrop(v.source_key,questions,assets))throw new RequestError('A referenced crop is missing or belongs to a different paper',409);
    if(automatic||body.acceptTrusted!==true){
    const officialKey=await readFinalKey(v.source_key.slice(7),{EXAM_ASSETS:assets});
    if(officialKey){
      const issues=officialKeyDifferences(officialKey,questions);
      if(issues.length)throw new RequestError(issues[0],409);
    }
    const manifest=await readSourceInventory(v.source_key.slice(7),{EXAM_ASSETS:assets});
    if(manifest){
      if(manifest.method==='official-documents'&&(scheme.sectionSelection!=='all'||scheme.scoreFloor!==manifest.scoreFloor)){
        throw new RequestError('Section or scoring rules differ from the official bulletin',409);
      }
      const differences=sourceDifferences(manifest,questions,scheme,officialKey||(automatic?{answers:editorialAnswers}:null));
      if(v.duration_seconds!==manifest.durationSeconds)differences.push('Duration differs from the printed paper');
      if(differences.length)throw new RequestError(differences[0],409);
    }
    const validSelection=scheme.sectionSelection==='all'||(scheme.sectionSelection?.mode==='choose'&&Number.isInteger(scheme.sectionSelection.count));
    if(!validSelection||typeof scheme.markingEvidence!=='string'||!scheme.markingEvidence.trim())throw new RequestError('Review the original marking evidence and section selection rules before publishing',409);
    }
  }
  // Explanations are generated on demand. They are no longer a publication gate.
  if(v.origin==='legacy')throw new RequestError('Legacy activation requires completed migration reconciliation',409);
  if(v.origin==='original'&&(automatic||body.acceptTrusted!==true)&&questions.some(q=>q.reviewStatus!=='approved'||q.conflicts?.length)){
    throw new RequestError('Resolve the PDF issues or accept the examination as trusted content',409);
  }
  const autoGuard=automatic?' AND active_version IS NULL':'';
  const updated=await db.batch([
    db.prepare(`UPDATE exam_versions SET state='published' WHERE id=? AND state='draft'
      AND EXISTS(SELECT 1 FROM exam_papers WHERE kind=? AND id=?${autoGuard}) AND ${eligible}`)
      .bind(v.id,v.kind,v.paper_id,...guard),
    db.prepare(`UPDATE exam_papers SET active_version=?,free=coalesce(?,free) WHERE kind=? AND id=?${autoGuard}
      AND EXISTS(SELECT 1 FROM exam_versions WHERE id=? AND state='published') AND ${eligible}`)
      .bind(v.id,free,v.kind,v.paper_id,v.id,...guard)
  ]);
  if(!updated[1].meta.changes){
    const active=automatic&&await first(db,'SELECT active_version FROM exam_papers WHERE kind=? AND id=?',v.kind,v.paper_id);
    if(active?.active_version!==v.id)throw new RequestError('The exam is archived, already active, or its destination type already uses this ID or link',409);
  }
  return {versionId:v.id,state:'published'};
}

async function attemptPayload(db,attempt){
  if(attempt.submitted_at!==null)return result(db,attempt);
  if(attempt.expires_at<=Date.now())return finish(db,attempt);
  const questions=await loadQuestions(db,attempt.version_id);
  return {...summary(attempt),exam:attemptExam(attempt),title:attempt.title,...candidatePaper(JSON.parse(attempt.scheme),questions),serverNow:Date.now()};
}

export default {
  async queue(batch,env){
    const extraction=[];
    for(const message of batch.messages){
      if(message.body?.kind==='explanation-ondemand')await consumeOnDemandExplanation(message,env);
      else extraction.push(message);
    }
    if(extraction.length)await consumeSources({messages:extraction},env,async (draft,editorialAnswers)=>{
      const saved=await saveDraft(env.EXAMS,draft);
      return publish(env.EXAMS,{versionId:saved.versionId,approved:true},env.EXAM_ASSETS,{automatic:true,editorialAnswers});
    });
  },
  async fetch(request,env){
    if(new URL(request.url).pathname==='/source-upload'){
      const origin=uploadOrigin(request.headers.get('Origin'));
      if(!origin)return json({error:'Upload origin not allowed'},403);
      const cors={'Access-Control-Allow-Origin':origin,'Vary':'Origin','Cache-Control':'no-store'};
      if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...cors,
        'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Content-Type,X-Exam-Upload','Access-Control-Max-Age':'600'}});
      if(request.method!=='POST')return Response.json({error:'Method not allowed'},{status:405,headers:cors});
      const mime=(request.headers.get('Content-Type')||'').split(';')[0].trim();
      const grant=await (async()=>{
        for(const key of gatewayKeys(env)){
          const verified=await verifyUploadGrant(key,request.headers.get('X-Exam-Upload'),origin,mime);
          if(verified)return verified;
        }
        return null;
      })();
      if(!grant)return Response.json({error:'Upload permission expired or invalid'},{status:401,headers:cors});
      try{
        const uploaded=await registerSource(request,env,grant);
        return new Response(uploaded.body,{status:uploaded.status,headers:{...cors,'Content-Type':'application/json'}});
      }catch{return Response.json({error:'Exam source could not be queued'},{status:503,headers:cors});}
    }
    if(!gateway(request,env))return json({error:'Unauthorized'},401);
    const {pathname}=new URL(request.url);
    const db=env.EXAMS;
    const {method}=request;
    try{
      if(method==='POST'&&pathname==='/activity'){
        const owner=ownerHeader(request);
        if(!owner.startsWith('firebase:'))return json({error:'Sign-in required'},401);
        return await writeActivity(db,owner,await readBody(request)) ? json({ok:true}) : json({error:'Invalid activity'},400);
      }
      if(method==='POST'&&pathname==='/admin/activity'){
        const page=await readActivity(db,await readBody(request));
        return page ? json(page) : json({error:'Invalid activity filter'},400);
      }
      if(method==='POST'&&pathname==='/admin/activity/legacy'){
        const input=await readBody(request);
        const result=input.delete===true?await deleteLegacyActivity(db,input):await legacyActivityPage(db,input);
        return result?json(result):json({error:'Invalid legacy activity request'},400);
      }
      if(method==='GET'&&pathname==='/admin/explanations'){
        const version=new URL(request.url).searchParams.get('version')||'';
        if(!/^[a-f0-9]{64}$/.test(version))throw new RequestError('Invalid explanation version');
        return json(await adminExplanationList(db,version));
      }
      if(method==='POST'&&pathname==='/admin/explanations')return json(await adminExplanationAction(db,env,await readBody(request)));
      if(method==='GET'&&pathname==='/access/paper'){
        const params=new URL(request.url).searchParams;
        const kind=params.get('kind'),paperId=params.get('id');
        if(!kindOk(kind)||!idOk(paperId))throw new RequestError('Invalid exam identity');
        const row=await first(db,`SELECT p.id,p.kind AS identityKind,v.id AS versionId,p.free,json_type(v.scheme,'$.examination.free') AS versionMark,
          coalesce(json_extract(v.scheme,'$.examination.title'),p.title) AS title,
          json_extract(v.scheme,'$.metadata.price') AS price,
          json_extract(v.scheme,'$.metadata.category') AS category,
          json_extract(v.scheme,'$.metadata.subject') AS subject,
          json_extract(v.scheme,'$.metadata') AS metadata
          FROM exam_papers p JOIN exam_versions v ON v.id=p.active_version AND v.state='published'
          WHERE p.id=? AND coalesce(json_extract(v.scheme,'$.examination.kind'),p.kind)=?`,paperId,kind);
        if(!row)throw new RequestError('Paper not found',404);
        if (publishedMark(row) === null) throw new RequestError('Administrator review required for exam marking',409);
        return json({...row,metadata:row.metadata?JSON.parse(row.metadata):null,free:publishedMark(row)});
      }
      if(method==='GET'&&pathname==='/catalog'){
        const params=new URL(request.url).searchParams;
        const kind=params.get('kind')||'';
        if(kind&&!kindOk(kind))throw new RequestError('Invalid catalog kind');
        const rows=await all(db,`SELECT coalesce(json_extract(v.scheme,'$.examination.kind'),p.kind) AS kind,p.id,p.slug,coalesce(json_extract(v.scheme,'$.examination.title'),p.title) AS title,p.free,json_type(v.scheme,'$.examination.free') AS versionMark,p.active_version AS versionId,v.duration_seconds AS durationSeconds,
          json_extract(v.scheme,'$.metadata') AS metadata,json_extract(v.scheme,'$.default') AS markingDefault,
          COALESCE(c.total,(SELECT count(*) FROM exam_questions q WHERE q.version_id=p.active_version)) AS questionCount
          FROM exam_papers p JOIN exam_versions v ON v.id=p.active_version AND v.state='published'
          LEFT JOIN exam_published_question_counts c ON c.version_id=v.id
          WHERE (?='' OR coalesce(json_extract(v.scheme,'$.examination.kind'),p.kind)=?)
            AND coalesce(json_extract(v.scheme,'$.metadata.visibility'),'visible')<>'hidden'
          ORDER BY kind,p.title`,kind,kind);
        return json({items:rows.map(r=>{
          const metadata=r.metadata?JSON.parse(r.metadata):null;
          return {...r,free:publishedMark(r),metadata,
            markingDefault:r.markingDefault?JSON.parse(r.markingDefault):null};
        })});
      }
      if(method==='GET'&&pathname==='/admin/analytics'){
        const since=Date.now()-60*86400000;
        const cohort=`WITH cohort AS (
          SELECT a.owner,a.submitted_at,coalesce(json_extract(v.scheme,'$.examination.kind'),v.kind) AS kind,
            coalesce(nullif(json_extract(v.scheme,'$.metadata.category'),''),'Uncategorized') AS category,
            CASE WHEN json_extract(a.score,'$.maxMarks')>0
              THEN 100.0*json_extract(a.score,'$.score')/json_extract(a.score,'$.maxMarks') END AS scorePercent
          FROM exam_attempts a JOIN exam_versions v ON v.id=a.version_id WHERE a.started_at>=?
        )`;
        const [kinds,byCategory,summary]=await Promise.all([
          all(db,cohort+` SELECT kind,count(*) AS starts,count(submitted_at) AS completions,
            count(DISTINCT owner) AS users FROM cohort GROUP BY kind`,since),
          all(db,cohort+` SELECT category,count(*) AS attempts,round(avg(scorePercent),2) AS averageScore
            FROM cohort WHERE submitted_at IS NOT NULL GROUP BY category ORDER BY attempts DESC,category`,since),
          first(db,cohort+` SELECT count(*) AS starts,count(submitted_at) AS completions,
            round(avg(scorePercent),2) AS averageScore FROM cohort`,since)
        ]);
        return json({source:'examenginex',days:60,kinds,byCategory,...summary});
      }
      if(method==='GET'&&pathname==='/admin/exams'){
        const rows=await all(db,`WITH versions AS (
          SELECT v.*, row_number() OVER(PARTITION BY kind,paper_id ORDER BY created_at DESC,id DESC) AS position
          FROM exam_versions v
        ) SELECT p.kind AS identityKind,coalesce(json_extract(v.scheme,'$.examination.kind'),p.kind) AS kind,p.id AS paperId,p.active_version AS activeVersion,v.id AS versionId,a.archived_at AS archivedAt,
          coalesce(json_extract(v.scheme,'$.examination.title'),p.title) AS title,
          json_extract(v.scheme,'$.metadata') AS metadata,v.duration_seconds AS durationSeconds,
          v.created_at AS updatedAt,v.state AS versionState,
          (SELECT count(*) FROM exam_questions q WHERE q.version_id=v.id) AS questionCount
          FROM exam_papers p JOIN versions v ON v.kind=p.kind AND v.paper_id=p.id AND v.position=1
          LEFT JOIN exam_archives a ON a.kind=p.kind AND a.paper_id=p.id
          ORDER BY v.created_at DESC`);
        return json({items:rows.filter(row=>!isRetiredExam(row.identityKind,row.paperId)).map(row=>({
          ...row,metadata:row.metadata?JSON.parse(row.metadata):null
        }))});
      }
      if(method==='POST'&&pathname==='/admin/archive'){
        const body=await readBody(request);
        if(!kindOk(body.kind)||!idOk(body.paperId)||typeof body.archived!=='boolean')throw new RequestError('Invalid archive action');
        if(isRetiredExam(body.kind,body.paperId))throw new RequestError('Paper is retired',410);
        if(!body.archived){
          await run(db,'DELETE FROM exam_archives WHERE kind=? AND paper_id=?',body.kind,body.paperId);
          return json({archived:false});
        }
        const changed=await run(db,`INSERT INTO exam_archives(kind,paper_id,archived_at)
          SELECT kind,id,? FROM exam_papers WHERE kind=? AND id=? AND active_version IS NULL
          ON CONFLICT(kind,paper_id) DO NOTHING`,Date.now(),body.kind,body.paperId);
        if(!changed.meta.changes)throw new RequestError('Unpublish the exam before archiving',409);
        return json({archived:true});
      }
      if(method==='POST'&&pathname==='/admin/unpublish'){
        const body=await readBody(request);
        if(!kindOk(body.kind)||!idOk(body.paperId)||!/^[a-f0-9]{64}$/.test(body.versionId||'')){
          throw new RequestError('Invalid publication');
        }
        const changed=await run(db,'UPDATE exam_papers SET active_version=NULL WHERE kind=? AND id=? AND active_version=?',
          body.kind,body.paperId,body.versionId);
        if(!changed.meta.changes)throw new RequestError('The active version changed. Refresh the list.',409);
        return json({state:'unpublished'});
      }
      if(method==='GET'&&pathname==='/admin/bank'){
        const params=new URL(request.url).searchParams;
        const after=params.get('after')||'';
        const version=params.get('version')||'';
        const search=(params.get('q')||'').trim();
        const kindFilter=params.get('kind')||'';
        const stateFilter=params.get('state')||'';
        if(search.length>120||after.length>128||(kindFilter&&!kindOk(kindFilter))||(stateFilter&&!['draft','published'].includes(stateFilter)))throw new RequestError('Invalid bank filter');
        if(version){
          if(!/^[a-f0-9]{64}$/.test(version)||after&&!/^\d{1,8}$/.test(after))throw new RequestError('Invalid bank cursor');
          const rows=await all(db,`SELECT id,position,content FROM exam_questions WHERE version_id=? AND position>?
            AND (?='' OR instr(lower(json_extract(content,'$.text')),lower(?))>0)
            ORDER BY position LIMIT 26`,version,after?Number(after):-1,search,search);
          return json({items:rows.slice(0,25).map(r=>({id:r.id,position:r.position,question:JSON.parse(r.content)})),next:rows.length>25?String(rows[24].position):null});
        }
        if(after&&!/^[a-f0-9]{64}$/.test(after))throw new RequestError('Invalid bank cursor');
        const rows=await all(db,`SELECT v.id,v.state,v.origin,v.duration_seconds AS durationSeconds,v.created_at AS createdAt,
          p.kind,p.id AS paperId,p.slug,p.title,p.free,p.active_version AS activeVersion,
          json_extract(v.scheme,'$.metadata') AS metadata,
          (SELECT count(*) FROM exam_questions q WHERE q.version_id=v.id) AS questionCount
          FROM exam_versions v JOIN exam_papers p ON v.kind=p.kind AND v.paper_id=p.id
          WHERE v.id>? AND (?='' OR p.kind=?) AND (?='' OR v.state=?)
            AND (?='' OR instr(lower(p.title),lower(?))>0 OR instr(lower(coalesce(json_extract(v.scheme,'$.metadata.category'),'')),lower(?))>0)
          ORDER BY v.id LIMIT 26`,after,kindFilter,kindFilter,stateFilter,stateFilter,search,search,search);
        return json({items:rows.slice(0,25).map(r=>{
          const metadata=r.metadata?JSON.parse(r.metadata):null;
          return {...r,free:markedFree(r.free),metadata};
        }),next:rows.length>25?rows[24].id:null});
      }
      if(method==='GET'&&pathname==='/admin/audit'){
        const version=new URL(request.url).searchParams.get('version')||'';
        if(!/^[a-f0-9]{64}$/.test(version))throw new RequestError('Invalid audit version');
        const row=await first(db,`SELECT v.state,v.kind,v.paper_id,v.duration_seconds,v.scheme,p.title
          FROM exam_versions v JOIN exam_papers p ON p.kind=v.kind AND p.id=v.paper_id WHERE v.id=?`,version);
        if(!row)throw new RequestError('Version not found',404);
        const questions=await loadQuestions(db,version);
        return json({
          versionId:version,state:row.state,
          ...auditPaper({kind:row.kind,paperId:row.paper_id,title:row.title,durationSeconds:row.duration_seconds,
            scheme:JSON.parse(row.scheme),expectedQuestions:questions.length,questions})
        });
      }
      if(method==='POST'&&pathname==='/admin/sources')return await registerSource(request,env);
      const cropWrite=/^\/admin\/jobs\/([a-f0-9]{64})\/crops$/.exec(pathname);
      if(method==='POST'&&cropWrite)return await uploadCrop(cropWrite[1],await readBody(request),env);
      const cropRead=/^\/admin\/assets\/(crop\/[a-f0-9]{64}\/[a-f0-9]{64})$/.exec(pathname);
      if(method==='GET'&&cropRead)return await readCrop(cropRead[1],env);
      const officialKeyPath=/^\/admin\/jobs\/([a-f0-9]{64})\/official-key$/.exec(pathname);
      if(method==='PUT'&&officialKeyPath)return await storeFinalKey(officialKeyPath[1],await readBody(request),env);
      const retrySource=/^\/admin\/jobs\/([a-f0-9]{64})\/retry$/.exec(pathname);
      if(method==='POST'&&retrySource){
        if(!env.EXAM_QUEUE)throw new RequestError('Processing queue unavailable',503);
        const id=retrySource[1],now=Date.now();
        const {verifyExisting=false}=request.body?await readBody(request):{};
        let prior=null;
        if(verifyExisting){
          const row=await first(db,"SELECT result_key FROM exam_processing_jobs WHERE id=? AND state='review' AND mime_type='application/pdf'",id);
          prior=row?.result_key;
          const checkpoint=prior&&await env.EXAM_ASSETS.get(prior);
          const result=checkpoint&&await checkpoint.json();
          if(!result)throw new RequestError('A saved PDF extraction is required',409);
        }
        const changed=await run(db,`UPDATE exam_processing_jobs SET state='queued',lease_token=NULL,lease_until=NULL,last_error=NULL,
          attempts=0,updated_at=? WHERE id=? AND (state='failed' OR (state='review' AND result_key=?))`,now,id,prior);
        if(!changed.meta.changes)throw new RequestError('This processing job is already running or cannot be retried',409);
        try{await env.EXAM_QUEUE.send({id});}
        catch{
          await run(db,"UPDATE exam_processing_jobs SET state=?,last_error='Queue unavailable' WHERE id=? AND state='queued' AND updated_at=?",prior?'review':'failed',id,now);
          throw new RequestError('Processing queue unavailable',503);
        }
        return json({id,state:'queued'},202);
      }
      const sourceAuditPath=/^\/admin\/jobs\/([a-f0-9]{64})\/source-audit$/.exec(pathname);
      if(method==='PUT'&&sourceAuditPath)return await saveSourceAudit(sourceAuditPath[1],await readBody(request),env);
      const draftMatch=/^\/admin\/drafts\/([a-f0-9]{64})$/.exec(pathname);
      if(method==='POST'&&draftMatch)return json(await deleteDraft(db,draftMatch[1]));
      if(method==='GET'&&draftMatch){
        const row=await first(db,`SELECT v.*,p.slug,p.title,p.free FROM exam_versions v
          JOIN exam_papers p ON p.kind=v.kind AND p.id=v.paper_id WHERE v.id=?`,draftMatch[1]);
        if(!row)return json({error:'Version not found'},404);
        const questions=await loadQuestions(db,row.id);
        return json({versionId:row.id,state:row.state,draft:{identityKind:row.kind,kind:JSON.parse(row.scheme).examination?.kind??row.kind,paperId:row.paper_id,slug:row.slug,title:JSON.parse(row.scheme).examination?.title??row.title,
          free:markedFree(row.free),durationSeconds:row.duration_seconds,scheme:JSON.parse(row.scheme),origin:row.origin,
          sourceKey:row.source_key,expectedQuestions:questions.length,questions}});
      }
      if(method==='GET'&&pathname.startsWith('/admin/jobs/'))return await processingStatus(pathname.split('/').at(-1),env);
      if(method==='GET'&&pathname==='/admin/jobs'){
        const jobs=await all(db,'SELECT id,state,mime_type AS mimeType,updated_at AS updatedAt FROM exam_processing_jobs ORDER BY updated_at DESC LIMIT 30');
        return json({jobs});
      }
      if(method==='POST'&&pathname==='/admin/drafts')return json(await saveDraft(db,await readBody(request)));
      if(method==='POST'&&pathname==='/admin/publish')return json(await publish(db,await readBody(request),env.EXAM_ASSETS));
      if(method==='GET'&&pathname==='/admin/bulk/export'){
        const exported=await exportExamCatalog(db);
        return json({...exported,sheetRows:buildSafeSheetExportRows(exported.items)});
      }
      if(method==='POST'&&pathname==='/admin/bulk/preview'){
        const body=await readBody(request);
        return json(await previewExamBulkChanges(db,body.rows||[]));
      }
      if(method==='POST'&&pathname==='/admin/bulk/apply'){
        const body=await readBody(request);
        const actor=ownerHeader(request);
        try{return json(await applyExamBulkBatch(db,{rows:body.rows||[],idempotencyKey:body.idempotencyKey||'',jobId:body.jobId||'',actor,batchSize:body.batchSize}));}
        catch(err){throw new RequestError(err.message,err.status||400);}
      }
      if(method==='POST'&&pathname==='/admin/bulk/rollback'){
        const body=await readBody(request);
        try{return json(await rollbackExamBackup(db,{backupId:body.backupId,actor:ownerHeader(request)}));}
        catch(err){throw new RequestError(err.message,err.status||400);}
      }
      if(method==='GET'&&pathname==='/admin/bulk/history')return json(await getExamBulkHistory(db));
      if(method==='GET'&&pathname==='/admin/bulk/settings')return json(await getExamBulkSettings(db));
      if(method==='POST'&&pathname==='/admin/bulk/settings'){
        try{return json(await saveExamBulkSettings(db,await readBody(request),ownerHeader(request)));}
        catch(err){throw new RequestError(err.message,err.status||400);}
      }
      if(method==='GET'&&pathname==='/admin/bulk/taxonomy')return json({taxonomy:await listExamTaxonomy(db)});
      if(method==='POST'&&pathname==='/admin/bulk/taxonomy'){
        try{return json({taxonomy:await upsertExamTaxonomy(db,await readBody(request))});}
        catch(err){throw new RequestError(err.message,err.status||400);}
      }
      if(method==='POST'&&pathname==='/admin/bulk/taxonomy/delete'){
        try{return json({taxonomy:await deleteExamTaxonomy(db,await readBody(request))});}
        catch(err){throw new RequestError(err.message,err.status||400);}
      }
      if(method==='POST'&&pathname==='/admin/bulk/gas'){
        const body=await readBody(request);
        const row=await first(db,'SELECT apps_script_url,gas_secret FROM exam_bulk_settings WHERE id=1');
        const targetUrl=body.appsScriptUrl||row?.apps_script_url||'';
        if(!targetUrl)throw new RequestError('Google Apps Script URL is not configured',400);
        let parsed;
        try{parsed=new URL(targetUrl);if(parsed.protocol!=='https:'||!parsed.hostname.endsWith('script.google.com'))throw Error();}
        catch{throw new RequestError('Apps Script URL must be an HTTPS script.google.com URL',400);}
        const gasRes=await fetch(parsed.href,{
          method:'POST',
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify({...body,secret:body.gasSecret||row?.gas_secret||''}),
          signal:AbortSignal.timeout(25000),
        });
        const text=await gasRes.text();
        let data;
        try{data=JSON.parse(text);}catch{throw new RequestError('Apps Script returned non-JSON response',502);}
        return json(data,gasRes.ok?200:502);
      }
      if(method==='POST'&&pathname==='/attempts')return json(await attemptPayload(db,await start(db,await readBody(request),request)));
      const resultAsset=/^\/attempts\/([a-f0-9-]{36})\/assets\/(crop\/[a-f0-9]{64}\/[a-f0-9]{64})$/i.exec(pathname);
      if(resultAsset&&method==='GET'){
        const attempt=await getAttempt(db,resultAsset[1],ownerHeader(request));
        if(attempt.submitted_at===null)return json({error:'Submit the paper first'},409);
        const key=resultAsset[2];
        const attached=await first(db,`SELECT 1 FROM exam_questions AS q
          WHERE q.version_id=? AND (json_extract(q.content,'$.sourceAsset')=?
            OR EXISTS(SELECT 1 FROM json_each(q.content,'$.options') AS opt WHERE json_extract(opt.value,'$.sourceAsset')=?))
          LIMIT 1`,attempt.version_id,key,key);
        return attached?readCrop(key,env):json({error:'Crop not found'},404);
      }
      const explanationPath=/^\/attempts\/([a-f0-9-]{36})\/explanations$/.exec(pathname);
      if(explanationPath&&['GET','POST'].includes(method)){
        const owner=ownerHeader(request);
        const attempt=await getAttempt(db,explanationPath[1],owner);
        if (attempt.submitted_at === null) return json({error:'Submit the paper first'},409);
        if (!owner.startsWith('firebase:') || request.headers.get('X-Explanation-Attempt') !== attempt.id)
          return json({error:'Explanation access required',kind:attempt.examKind,paperId:attempt.paperId},403);
        const params=new URL(request.url).searchParams;
        const body=method==='POST'?await readBody(request):{};
        const explanation=await requestExplanation({db,env,attempt,
          questionId:String(body.questionId||params.get('questionId')||''),
          language:String(body.language||params.get('language')||'en'),method});
        if(explanation.error)throw new RequestError(explanation.error,explanation.status||400);
        return json(explanation);
      }
      const match=/^\/attempts\/([^/]+)(?:\/(answers|submit))?$/.exec(pathname);
      if(!match)return json({error:'Not found'},404);
      const owner=ownerHeader(request);
      const attempt=await getAttempt(db,match[1],owner);
      if(method==='GET'&&!match[2])return json(await attemptPayload(db,attempt));
      if(method==='POST'&&match[2]==='submit')return json(await finish(db,attempt,await readBody(request)));
      if(method==='PUT'&&match[2]==='answers'){
        if(attempt.submitted_at!==null||attempt.expires_at<=Date.now())throw new RequestError('Attempt ended',409);
        const body=await readBody(request);
        if(body.revision!==attempt.revision)throw new RequestError('Attempt was updated. Reload answers.',409);
        const questions=await loadQuestions(db,attempt.version_id);
        try{validateAnswers(paperMarking(JSON.parse(attempt.scheme),questions),body.answers);}
        catch(e){throw new RequestError(e.message);}
        const update=await run(db,`UPDATE exam_attempts SET answers=?,revision=revision+1
          WHERE id=? AND owner=? AND revision=? AND submitted_at IS NULL AND expires_at>?`,
          JSON.stringify(body.answers),attempt.id,owner,attempt.revision,Date.now());
        if(!update.meta.changes)throw new RequestError('Attempt ended or changed',409);
        return json({revision:attempt.revision+1});
      }
      return json({error:'Not found'},404);
    }catch(e){
      if(e instanceof RequestError)return json({error:e.message,...(e.code ? {code:e.code} : {})},e.status);
      console.error('ExamEngineX request failed',e.message);
      return json({error:'Exam service temporarily unavailable'},503);
    }
  }
};
