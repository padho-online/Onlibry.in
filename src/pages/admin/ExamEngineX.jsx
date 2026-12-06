import {useEffect,useState} from 'react';
import {auth} from '../../config/firebase';
import ExamContent from '../../components/ExamContent';
import SectionMarks from '../../components/SectionMarks';

const button='rounded bg-emerald-800 px-3 py-2 text-white disabled:opacity-50';
const input='w-full rounded border border-slate-300 px-2 py-1.5';
async function request(action,fields={}){
  const token=await auth.currentUser?.getIdToken();
  if(!token)throw Error('Admin session required');
  const response=await fetch('/api/examenginex',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({action,...fields})});
  const result=await response.json();
  if(!response.ok)throw Error(result.error||'Exam request failed');
  return result;
}
const loadCrop=id=>request('crop',{id});
function encode(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result).split(',')[1]);
    reader.onerror=()=>reject(Error('Source could not be read'));
    reader.readAsDataURL(file);
  });
}

export default function ExamEngineX(){
  const [tab,setTab]=useState('MockCreatorX');
  const [source,setSource]=useState(null);
  const [sourceUrl,setSourceUrl]=useState('');
  const [jobId,setJobId]=useState('');
  const [job,setJob]=useState(null);
  const [draft,setDraft]=useState('');
  const [review,setReview]=useState(null);
  const [reviewIndex,setReviewIndex]=useState(0);
  const [keyInput,setKeyInput]=useState('');
  const [explanationBatches,setExplanationBatches]=useState(null);
  const [bankItems,setBankItems]=useState([]);
  const [bankSearch,setBankSearch]=useState('');
  const [bankVersion,setBankVersion]=useState('');
  const [bankNext,setBankNext]=useState(null);
  const [version,setVersion]=useState('');
  const [kind,setKind]=useState('mock');
  const [paperId,setPaperId]=useState('');
  const [attempt,setAttempt]=useState(null);
  const [answers,setAnswers]=useState({});
  const [activeExplanation,setActiveExplanation]=useState(null);
  const [reviewTab,setReviewTab]=useState('incorrect');
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState('');
  const attemptKey='examenginex-staging-attempt';
  useEffect(()=>{
    if(!sourceUrl)return;
    return ()=>URL.revokeObjectURL(sourceUrl);
  },[sourceUrl]);
  useEffect(()=>{
    if(!attempt||attempt.submittedAt||busy||status||JSON.stringify(attempt.answers)===JSON.stringify(answers))return;
    const timer=setTimeout(async()=>{
      setBusy(true);
      try{
        const data=await request('save',{id:attempt.id,data:{revision:attempt.revision,answers}});
        setAttempt(old=>old?.id===attempt.id?{...old,answers,revision:data.revision}:old);
      }catch(e){setStatus(e.message);}
      finally{setBusy(false);}
    },1000);
    return ()=>clearTimeout(timer);
  },[attempt,answers,busy,status]);
  function applyAttempt(data){
    setAttempt(data);setAnswers(data.answers||{});
    localStorage.setItem(attemptKey,data.id);
  }
  async function work(operation){
    setBusy(true);setStatus('');
    try{await operation();}
    catch(e){setStatus(e.message);}
    finally{setBusy(false);}
  }
  async function upload(){
    if(!source||source.size>3_000_000)throw Error('Select a source under 3 MB');
    const result=await request('source',{mime:source.type,base64:await encode(source)});
    setJobId(result.id);
    setJob(result);
  }
  async function loadVersion(id){
    const result=await request('loadDraft',{id});
    setVersion(id);setReview(result.draft);setReviewIndex(0);
    setDraft(JSON.stringify(result.draft,null,2));
    setTab('Review drafts');
    setStatus('Loaded '+result.state+' version.');
  }
  function editQuestion(changes){
    setReview(prev=>({...prev,questions:prev.questions.map((q,i)=>i===reviewIndex?{...q,...changes}:q)}));
  }
  async function listBank(version='',after=''){
    const result=await request('bank',{version,after,q:bankSearch});
    setBankVersion(version);setBankItems(result.items);setBankNext(result.next);
  }
  const selected=review?.questions[reviewIndex];
  async function submit(){
    const result=await request('submit',{id:attempt.id,data:{revision:attempt.revision,answers}});
    applyAttempt(result);
  }
  return <section className="space-y-4 text-slate-800">
    <header><h1 className="text-2xl font-bold">ExamEngineX</h1><p className="text-sm text-slate-600">Staging</p></header>
    <nav className="flex flex-wrap gap-2" aria-label="ExamEngineX">
      {['MockCreatorX','Question Bank','Review drafts','Test an attempt'].map(label=><button key={label} className={tab===label?button:'rounded border px-3 py-2'} onClick={()=>setTab(label)}>{label}</button>)}
    </nav>
    {status&&<p role="status" className="rounded border px-3 py-2">{status}</p>}
    {tab==='MockCreatorX'&&<div className="space-y-3">
      <label className="block">Source PDF, image or text<input className={input} type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt" onChange={e=>{
        const file=e.target.files?.[0];
        setSource(file);
        setSourceUrl(file?URL.createObjectURL(file):'');
      }}/></label>
      <button className={button} disabled={busy||!source} onClick={()=>work(upload)}>Queue extraction</button>
      <div className="flex flex-wrap gap-2">
        <input aria-label="Processing job ID" className={input+' flex-1'} value={jobId} onChange={e=>setJobId(e.target.value)}/>
        <button className={button} disabled={busy||!jobId} onClick={()=>work(async()=>setJob(await request('job',{id:jobId})))}>Check job</button>
      </div>
      {job&&<p role="status">{job.state}{job.last_error?' · '+job.last_error:''}</p>}
      {job?.state==='review'&&<details className="rounded border p-3">
        <summary>Attach verified official final answer key</summary>
        <label className="block">JSON with a source reference and question ID / option ID pairs
          <textarea className={input} rows={4} value={keyInput} onChange={e=>setKeyInput(e.target.value)} placeholder='{"reference":"Official final key, notice identifier","answers":[{"questionId":"10","optionId":"2"}]}'/>
        </label>
        <button className={button} disabled={busy||!keyInput} onClick={()=>work(async()=>{
          await request('finalKey',{id:job.id,data:JSON.parse(keyInput)});
          setJob(await request('job',{id:job.id}));
        })}>Attach final key</button>
      </details>}
      {!!job?.repairs?.length&&<ul className="list-disc rounded border px-7 py-3 text-sm">{job.repairs.map(flag=><li key={flag}>{flag}</li>)}</ul>}
      {!!job?.draft?.reviewFlags?.length&&<ul className="list-disc rounded border border-amber-400 bg-amber-50 p-3 pl-7 text-sm">
        {job.draft.reviewFlags.map(flag=><li key={String(flag)}>{String(flag)}</li>)}
      </ul>}
      <div className="grid gap-3 lg:grid-cols-2">
        {sourceUrl&&source?.type==='application/pdf'&&<iframe title="Original source PDF" className="h-[560px] w-full rounded border" src={sourceUrl}/>}
        {sourceUrl&&source?.type.startsWith('image/')&&<img className="max-h-[560px] rounded border object-contain" alt="Original source" src={sourceUrl}/>}
        {job?.draft&&<pre className="max-h-[560px] overflow-auto whitespace-pre-wrap rounded border p-3 text-xs">{JSON.stringify(job.draft,null,2)}</pre>}
      </div>
    </div>}
    {tab==='Question Bank'&&<div className="space-y-3">
      <label>Search {bankVersion?'questions':'paper titles'} <input className={input} value={bankSearch} onChange={e=>setBankSearch(e.target.value)}/></label>
      <div className="flex flex-wrap gap-2">
        <button className={button} disabled={busy} onClick={()=>work(()=>listBank(bankVersion))}>Search</button>
        {bankVersion&&<button className={button} disabled={busy} onClick={()=>work(()=>listBank())}>Back to papers</button>}
        {bankNext!==null&&<button className={button} disabled={busy} onClick={()=>work(()=>listBank(bankVersion,bankNext))}>Next page</button>}
      </div>
      {bankItems.map(item=><article key={item.id} className="rounded border p-3">
        {item.question?<ExamContent text={item.question.text}/>:
          <><p className="font-semibold">{item.title}</p><p className="text-sm">{item.kind} · {item.state} · {item.questionCount} questions</p></>}
        {!bankVersion&&<div className="mt-2 flex flex-wrap gap-2">
          <button className="rounded border px-2 py-1" disabled={busy} onClick={()=>work(()=>listBank(item.id))}>Browse questions</button>
          <button className="rounded border px-2 py-1" disabled={busy} onClick={()=>work(()=>loadVersion(item.id))}>Review</button>
        </div>}
      </article>)}
    </div>}
    {tab==='Review drafts'&&<div className="space-y-3">
      {review&&<div className="space-y-2 rounded border p-3">
        <div className="flex flex-wrap gap-2">
          <button className={button} disabled={busy||!version} onClick={()=>work(async()=>{
            setExplanationBatches(await request('explain',{id:version}));
          })}>Queue missing AI explanations</button>
          <button className="rounded border px-3 py-2" disabled={busy||!version} onClick={()=>work(async()=>{
            setExplanationBatches(await request('explanationStatus',{id:version}));
          })}>Check explanation jobs</button>
        </div>
        {explanationBatches?.version===version&&<>
          <p className="text-sm">{explanationBatches.batches.length} batches · {explanationBatches.batches.filter(b=>b.state==='review').length} ready for review</p>
          {explanationBatches.batches.filter(b=>b.error).map(b=><p key={b.id} className="text-sm text-red-700">{b.error}</p>)}
          <button className="rounded border px-3 py-2" disabled={busy} onClick={()=>{
            const results=new Map(explanationBatches.batches.flatMap(b=>b.explanations).map(e=>[e.id,e]));
            setReview(prev=>({...prev,questions:prev.questions.map(q=>{
              const value=results.get(q.id);
              return value&&!q.explanation?.trim()?{...q,explanation:value.explanation,conflicts:[...(q.conflicts||[]),...value.conflicts],reviewStatus:'pending'}:q;
            })}));
          }}>Apply completed suggestions for review</button>
        </>}
      </div>}
      {selected&&<div className="space-y-2 rounded border p-3">
        <label className="block">Question<select className={input} value={reviewIndex} onChange={e=>setReviewIndex(Number(e.target.value))}>
          {review.questions.map((q,i)=><option key={q.id} value={i}>{i+1} · {q.id} · {q.reviewStatus||'pending'}</option>)}
        </select></label>
        <label className="block">Question text<textarea className={input} value={selected.text} onChange={e=>editQuestion({text:e.target.value,reviewStatus:'pending'})}/></label>
        <label className="block">Original question crop ID
          <input className={input} value={selected.sourceAsset||''} onChange={e=>editQuestion({sourceAsset:e.target.value||null,reviewStatus:'pending'})}/>
        </label>
        <ExamContent text={selected.text} sourceAsset={selected.sourceAsset} loadCrop={loadCrop}/>
        {selected.options.map((option,i)=><label className="block" key={option.id}>Option {option.id}
          <input className={input} value={option.text} onChange={e=>editQuestion({options:selected.options.map((o,j)=>i===j?{...o,text:e.target.value}:o),reviewStatus:'pending'})}/>
          <input aria-label={'Original crop ID for option '+option.id} className={input} placeholder="Original option crop ID" value={option.sourceAsset||''} onChange={e=>editQuestion({options:selected.options.map((o,j)=>i===j?{...o,sourceAsset:e.target.value||null}:o),reviewStatus:'pending'})}/>
          <ExamContent text={option.text} sourceAsset={option.sourceAsset} loadCrop={loadCrop}/>
        </label>)}
        <label className="block">Correct option<select className={input} value={selected.correctOptionId} onChange={e=>editQuestion({correctOptionId:e.target.value,reviewStatus:'pending'})}>
          {selected.options.map(o=><option key={o.id}>{o.id}</option>)}
        </select></label>
        <label className="block">Explanation<textarea className={input} value={selected.explanation||''} onChange={e=>editQuestion({explanation:e.target.value,reviewStatus:'pending'})}/></label>
        <ExamContent text={selected.explanation}/>
        {!!selected.conflicts?.length&&<ul className="list-disc pl-5 text-sm">{selected.conflicts.map(c=><li key={c}>{c}</li>)}</ul>}
        <label className="block"><input type="checkbox" checked={selected.reviewStatus==='approved'} disabled={!selected.explanation?.trim()||!!selected.conflicts?.length} onChange={e=>editQuestion({reviewStatus:e.target.checked?'approved':'pending'})}/> Wording, options and explanation reviewed</label>
        {!!selected.conflicts?.length&&<button className="rounded border px-2 py-1" onClick={()=>editQuestion({conflicts:[],reviewStatus:'pending'})}>Mark conflicts reviewed</button>}
        <button className={button} disabled={busy} onClick={()=>work(async()=>{
          const result=await request('draft',{data:review});setVersion(result.versionId);setDraft(JSON.stringify(review,null,2));setStatus('Reviewed version saved.');
        })}>Save review as a new version</button>
      </div>}
      <label className="block">Reviewed exam JSON<textarea className={input+' font-mono text-sm'} rows="15" value={draft} onChange={e=>setDraft(e.target.value)}/></label>
      <button className={button} disabled={busy||!draft} onClick={()=>work(async()=>{const data=await request('draft',{data:JSON.parse(draft)});setVersion(data.versionId);setStatus('Draft saved.');})}>Save draft</button>
      <label className="block">Version ID<input className={input} value={version} onChange={e=>setVersion(e.target.value)}/></label>
      <button className="rounded border px-3 py-2" disabled={busy||!version} onClick={()=>work(async()=>{
        await loadVersion(version);
      })}>Load version for review</button>{' '}
      <button className={button} disabled={busy||!version} onClick={()=>work(async()=>{await request('publish',{data:{versionId:version,approved:true}});setStatus('Published in staging.');})}>Approve and publish to staging</button>
    </div>}
    {tab==='Test an attempt'&&<div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label>Type<select className={input} value={kind} onChange={e=>setKind(e.target.value)}><option value="mock">Mock test</option><option value="quiz">Quiz</option></select></label>
        <label>Paper ID<input className={input} value={paperId} onChange={e=>setPaperId(e.target.value)}/></label>
        <button className={button} disabled={busy||!paperId} onClick={()=>work(async()=>{applyAttempt(await request('start',{data:{kind,paperId,attemptId:crypto.randomUUID()}}));})}>Start staging attempt</button>
        <button className={button} disabled={busy} onClick={()=>work(async()=>{const id=localStorage.getItem(attemptKey);if(!id)throw Error('No staging attempt on this device');applyAttempt(await request('attempt',{id}));})}>Resume saved attempt</button>
      </div>
      {attempt&&!attempt.submittedAt&&<>
        <p className="text-sm">Deadline {new Date(attempt.expiresAt).toLocaleTimeString()}</p>
        {attempt.questions.map(q=><fieldset key={q.id} className="space-y-1 rounded border p-3">
          <legend className="px-1 font-semibold">Question</legend>
          <ExamContent text={q.passage}/>
          <ExamContent text={q.text} sourceAsset={q.sourceAsset} loadCrop={loadCrop}/>
          <p className="text-sm">Correct +{q.marking.correct} · Incorrect −{q.marking.incorrect} · Unanswered −{q.marking.unanswered}</p>
          {q.options.map(o=><label key={o.id} className="flex items-start gap-2"><input type="radio" name={q.id} disabled={busy} checked={answers[q.id]===o.id} onChange={()=>{setStatus('');setAnswers({...answers,[q.id]:o.id});}}/><ExamContent text={o.text} sourceAsset={o.sourceAsset} loadCrop={loadCrop}/></label>)}
        </fieldset>)}
        <button className={button} disabled={busy} onClick={()=>work(async()=>{const data=await request('save',{id:attempt.id,data:{revision:attempt.revision,answers}});setAttempt({...attempt,answers,revision:data.revision});})}>Save answers</button>
        {' '}<button className={button} disabled={busy} onClick={()=>work(submit)}>Submit</button>
      </>}
      {attempt?.submittedAt&&<>
        <p className="text-lg font-semibold">Score {attempt.score.score} / {attempt.score.maxMarks}</p>
        <SectionMarks sections={attempt.score.sections}/>
        <div className="flex gap-2">{['incorrect','correct','unanswered'].map(value=><button key={value} className={reviewTab===value?button:'rounded border px-3 py-2'} onClick={()=>{setReviewTab(value);setActiveExplanation(null);}}>{value}</button>)}</div>
        {attempt.questions.filter(q=>(answers[q.id]==null?'unanswered':answers[q.id]===q.correctOptionId?'correct':'incorrect')===reviewTab).map(q=><article key={q.id} className="rounded border p-3">
          <ExamContent text={q.text} sourceAsset={q.sourceAsset} loadCrop={loadCrop}/>
          <button className="rounded border px-2 py-1" aria-label="Show explanation" aria-expanded={activeExplanation===q.id} onClick={()=>setActiveExplanation(activeExplanation===q.id?null:q.id)}>ⓘ Explanation</button>
          {activeExplanation===q.id&&<div className="mt-2"><ExamContent text={q.explanation} sourceAsset={q.sourceAsset} loadCrop={loadCrop}/></div>}
        </article>)}
      </>}
    </div>}
  </section>;
}
