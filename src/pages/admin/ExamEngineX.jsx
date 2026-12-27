import {approveExamQuestions,clearReviewedQuestionFlags,validateExamDraft} from '../../../examenginex/trusted-import.js';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { auth } from '../../config/firebase';
import { adminApiFetch } from '../../services/adminApiClient.js';
import { MAX_SOURCE_BYTES } from '../../../examenginex/source-upload.js';
import { inspectMarkedPdfDocument } from '../../../examenginex/marked-pdf.js';
import ExamContent from '../../components/ExamContent';
import SectionMarks from '../../components/SectionMarks';
import { generateSampleCsvTemplate, parseExamFile, prepareFullExamImport } from '../../utils/examImportParser';
import { detectExamMeta } from '../../utils/examMetaDetect';
import { buildExtractedDraft, checkImportedScoring } from '../../utils/examPdfDraft';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  FileText,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload
} from 'lucide-react';

const button = 'rounded-lg bg-emerald-800 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-900 disabled:opacity-50 inline-flex items-center gap-1.5';
const secondaryBtn = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1.5';
const input = 'w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm focus:border-emerald-600 focus:outline-none';
const pendingPdfKey = 'examenginex-pending-pdf';

function pendingPdfFromSession() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(pendingPdfKey));
    return /^[a-f0-9]{64}$/.test(saved?.id || '') && saved.meta ? saved : null;
  } catch {
    return null;
  }
}

async function request(action, fields = {}) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw Error('Admin session required');
  const response = await adminApiFetch('/api/examenginex', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...fields })
  }, { module: 'ExamEngineX' });
  const result = await readResponse(response, 'Exam Creator request');
  if (!response.ok) throw Error(result.error || 'Exam request failed');
  return result;
}

async function readResponse(response, operation) {
  try {
    return await response.json();
  } catch {
    throw Error(operation + ' did not return a valid response (HTTP ' + response.status + ').');
  }
}

const loadCrop = (id) => request('crop', { id });

function guessMime(file) {
  if (file.type&&file.type!=='application/octet-stream') return file.type;
  const ext = file.name?.split('.').pop()?.toLowerCase();
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'jpg'||ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png'||ext === 'webp') return 'image/'+ext;
  if (ext === 'csv') return 'text/csv';
  if (ext === 'tsv') return 'text/tab-separated-values';
  if (ext === 'md') return 'text/markdown';
  if (ext === 'json') return 'application/json';
  return 'text/plain';
}

// Read the first pages of a PDF in the browser (no AI cost) so the import form
// can auto-fill duration, marking scheme and subject from the actual paper.
async function loadPdfJs() {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  const lib = pdfjs.default ?? pdfjs;
  lib.GlobalWorkerOptions.workerSrc = worker.default;
  return lib;
}

async function readPdfText(file, maxPages = 2) {
  const lib = await loadPdfJs();
  const doc = await lib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
  try {
    const pages = [];
    for (let index = 1; index <= Math.min(doc.numPages, maxPages); index += 1) {
      const page = await doc.getPage(index);
      const content = await page.getTextContent();
      pages.push(content.items.map((item) => item.str || '').join(' '));
      page.cleanup();
    }
    return pages.join('\n');
  } finally {
    await doc.destroy?.();
  }
}

function PdfRegionPreview({ file, region }) {
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  async function openPreview() {
    const pdfjs = await loadPdfJs();
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
    try {
      const page = await doc.getPage(region.page);
      const original = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(2, 2000 / Math.max(original.width, original.height)) });
      const [left, top, width, height] = region.box;
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(width * viewport.width);
      canvas.height = Math.ceil(height * viewport.height);
      const canvasContext = canvas.getContext('2d');
      await page.render({ canvasContext, viewport, transform: [1, 0, 0, 1, -left * viewport.width, -top * viewport.height] }).promise;
      setPreview(canvas.toDataURL('image/png'));
    } finally {
      await doc.destroy();
    }
  }
  return <div className="mb-2">
    {preview ? <img src={preview} alt={`Source region suggested by Gemini, PDF page ${region.page}`} className="max-w-full rounded border" />
      : <button type="button" className={secondaryBtn} onClick={() => openPreview().catch(() => setError('Source region preview unavailable'))}>
        Preview original PDF region
      </button>}
    {error && <p role="status" className="text-sm">{error}</p>}
  </div>;
}

function makeBlankQuestion(sectionId = 'general', nextNum = 1) {
  return {
    id: `q${nextNum}-${Date.now().toString(36).slice(-4)}`,
    sectionId,
    text: 'New question text',
    options: [
      { id: '1', text: 'Option A' },
      { id: '2', text: 'Option B' },
      { id: '3', text: 'Option C' },
      { id: '4', text: 'Option D' }
    ],
    correctOptionId: '1',
    explanation: '',
    reviewStatus: 'pending',
    conflicts: []
  };
}

function QuestionEditorPanel({
  question,
  index,
  sections,
  onChange,
  onDelete,
  onMove,
  totalCount,
  onSaveDraft,
  busy
}) {
  const [showBilingual, setShowBilingual] = useState(Boolean(question.translations?.hi?.text));
  const hiEntry = question.translations?.hi || { text: '', options: [] };

  const updateHi = (patch) => {
    const nextHi = { ...hiEntry, ...patch };
    const hasContent = Boolean(nextHi.text?.trim() || nextHi.options?.some((o) => o.text?.trim()));
    const nextTranslations = { ...(question.translations || {}) };
    if (hasContent) nextTranslations.hi = nextHi;
    else delete nextTranslations.hi;
    onChange({
      translations: Object.keys(nextTranslations).length ? nextTranslations : undefined,
      reviewStatus: 'pending'
    });
  };

  return (
    <div className="space-y-3 rounded-xl border border-emerald-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
            Editing Question #{index + 1} (ID: {question.id})
          </span>
          <span className={`ml-2 rounded-full px-2 py-0.5 text-xs ${question.reviewStatus === 'approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
            {question.reviewStatus || 'pending'}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {onMove && (
            <>
              <button type="button" className={secondaryBtn} disabled={busy || index === 0} onClick={() => onMove(-1)} title="Move up">
                <ChevronUp size={14} />
              </button>
              <button type="button" className={secondaryBtn} disabled={busy || index >= totalCount - 1} onClick={() => onMove(1)} title="Move down">
                <ChevronDown size={14} />
              </button>
            </>
          )}
          {onDelete && totalCount > 1 && (
            <button type="button" className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100" disabled={busy} onClick={onDelete}>
              <Trash2 size={14} className="inline mr-1" /> Delete
            </button>
          )}
          {onSaveDraft && (
            <button type="button" className={button} disabled={busy} onClick={onSaveDraft}>
              <Save size={14} /> Save Draft
            </button>
          )}
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <label className="block text-xs font-medium text-slate-600">
          Section
          <select className={input + ' mt-1'} value={question.sectionId} onChange={(e) => onChange({ sectionId: e.target.value, reviewStatus: 'pending' })}>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>{s.title}</option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-medium text-slate-600">
          Language
          <input className={input + ' mt-1'} placeholder="e.g. en, hi, bilingual" value={question.language || ''} onChange={(e) => onChange({ language: e.target.value || undefined })} />
        </label>
        <label className="block text-xs font-medium text-slate-600">
          Original Crop ID / Image URL
          <input className={input + ' mt-1'} placeholder="crop/<hash>/<hash> or https://..." value={question.sourceAsset || ''} onChange={(e) => onChange({ sourceAsset: e.target.value || null, reviewStatus: 'pending' })} />
        </label>
      </div>

      <label className="block text-xs font-medium text-slate-600">
        Shared Passage / Comprehension Context (optional)
        <textarea className={input + ' mt-1'} rows={2} value={question.passage || ''} onChange={(e) => onChange({ passage: e.target.value || undefined })} placeholder="Optional reading comprehension passage..." />
      </label>

      <label className="block text-xs font-medium text-slate-600">
        Question Text (supports KaTeX `$...$` / `$$...$$` and `^sup^` / `^^sub^^`)
        <textarea className={input + ' mt-1'} rows={3} value={question.text} onChange={(e) => onChange({ text: e.target.value, reviewStatus: 'pending' })} />
      </label>
      <div className="rounded-lg bg-slate-50 p-2.5 text-sm border border-slate-200">
        <p className="text-[11px] font-semibold uppercase text-slate-400 mb-1">Live Preview</p>
        <ExamContent text={question.text} sourceAsset={question.sourceAsset} loadCrop={loadCrop} />
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-700">Options</span>
          {question.options.length < 8 && (
            <button
              type="button"
              className="text-xs font-medium text-emerald-800 hover:underline"
              onClick={() => {
                const nextId = String(question.options.length + 1);
                onChange({ options: [...question.options, { id: nextId, text: '' }], reviewStatus: 'pending' });
              }}
            >
              + Add Option
            </button>
          )}
        </div>
        {question.options.map((option, i) => (
          <div key={option.id} className="rounded-lg border border-slate-200 p-2.5 bg-slate-50/50 space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-700 w-16 shrink-0">Option {option.id}</span>
              <input
                className={input}
                value={option.text}
                onChange={(e) => onChange({ options: question.options.map((o, j) => (i === j ? { ...o, text: e.target.value } : o)), reviewStatus: 'pending' })}
              />
              {question.options.length > 2 && option.id !== question.correctOptionId && (
                <button
                  type="button"
                  className="text-xs text-red-600 px-2 py-1 hover:bg-red-50 rounded"
                  onClick={() => onChange({ options: question.options.filter((_, j) => j !== i), reviewStatus: 'pending' })}
                >
                  Remove
                </button>
              )}
            </div>
            <input
              aria-label={'Original crop ID for option ' + option.id}
              className={input + ' text-xs'}
              placeholder="Optional option crop ID"
              value={option.sourceAsset || ''}
              onChange={(e) => onChange({ options: question.options.map((o, j) => (i === j ? { ...o, sourceAsset: e.target.value || null } : o)), reviewStatus: 'pending' })}
            />
            <ExamContent text={option.text} sourceAsset={option.sourceAsset} loadCrop={loadCrop} className="text-xs text-slate-700" />
          </div>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <label className="block text-xs font-medium text-slate-600">
          Correct Option
          <select className={input + ' mt-1'} value={question.options.some((o) => o.id === question.correctOptionId) ? question.correctOptionId : ''} onChange={(e) => onChange({ correctOptionId: e.target.value, reviewStatus: 'pending' })}>
            <option value="" disabled>Select the verified answer</option>
            {question.options.map((o) => (
              <option key={o.id} value={o.id}>Option {o.id}</option>
            ))}
          </select>
          {question.answerEvidence && <span className="mt-1 block">{question.answerEvidence}</span>}
        </label>
        <label className="block text-xs font-medium text-slate-600">
          Override +Marks (optional)
          <input
            type="number"
            step="0.25"
            className={input + ' mt-1'}
            placeholder="Use section/default"
            value={question.marking?.correct ?? ''}
            onChange={(e) => {
              const val = e.target.value === '' ? undefined : Number(e.target.value);
              const nextMarking = { ...(question.marking || {}) };
              if (val === undefined) delete nextMarking.correct;
              else nextMarking.correct = val;
              onChange({ marking: Object.keys(nextMarking).length ? nextMarking : undefined });
            }}
          />
        </label>
        <label className="block text-xs font-medium text-slate-600">
          Override -Negative (optional)
          <input
            type="number"
            step="0.25"
            min="0"
            className={input + ' mt-1'}
            placeholder="Use section/default"
            value={question.marking?.incorrect ?? ''}
            onChange={(e) => {
              const val = e.target.value === '' ? undefined : Number(e.target.value);
              const nextMarking = { ...(question.marking || {}) };
              if (val === undefined) delete nextMarking.incorrect;
              else nextMarking.incorrect = val;
              onChange({ marking: Object.keys(nextMarking).length ? nextMarking : undefined });
            }}
          />
        </label>
      </div>

      <label className="block text-xs font-medium text-slate-600">
        Explanation / Solution
        <textarea className={input + ' mt-1'} rows={3} value={question.explanation || ''} onChange={(e) => onChange({ explanation: e.target.value, reviewStatus: 'pending' })} placeholder="Step-by-step explanation..." />
      </label>
      {question.explanation && (
        <div className="rounded-lg bg-emerald-50/60 p-2.5 text-sm border border-emerald-100">
          <p className="text-[11px] font-semibold uppercase text-emerald-700 mb-1">Explanation Preview</p>
          <ExamContent text={question.explanation} className="text-xs" />
        </div>
      )}

      <div>
        <button type="button" className="text-xs font-medium text-blue-700 hover:underline" onClick={() => setShowBilingual((v) => !v)}>
          {showBilingual ? 'Hide Hindi / Secondary Translation' : '+ Add / Edit Hindi Translation (Bilingual)'}
        </button>
        {showBilingual && (
          <div className="mt-2 space-y-2 rounded-lg border border-blue-200 bg-blue-50/40 p-3">
            <label className="block text-xs font-medium text-slate-700">
              Hindi Question Text
              <textarea className={input + ' mt-1'} rows={2} value={hiEntry.text || ''} onChange={(e) => updateHi({ text: e.target.value })} />
            </label>
            {question.options.map((opt, i) => {
              const hiOpts = hiEntry.options || [];
              const existing = hiOpts.find((o) => o.id === opt.id)?.text || '';
              return (
                <label key={opt.id} className="block text-xs text-slate-600">
                  Hindi Option {opt.id}
                  <input
                    className={input + ' mt-0.5'}
                    value={existing}
                    onChange={(e) => {
                      const nextOpts = question.options.map((o, j) => ({
                        id: o.id,
                        text: j === i ? e.target.value : hiOpts.find((h) => h.id === o.id)?.text || ''
                      }));
                      updateHi({ options: nextOpts });
                    }}
                  />
                </label>
              );
            })}
          </div>
        )}
      </div>

      {!!question.conflicts?.length && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">
          <ul className="list-disc pl-5 mb-2">
            {question.conflicts.map((c) => <li key={c}>{c}</li>)}
          </ul>
          <button type="button" className="rounded border border-amber-400 bg-white px-2 py-1 text-xs font-medium" onClick={() => onChange({...clearReviewedQuestionFlags(question),conflicts:[],reviewFlags:[]})}>
            Approve this question
          </button>
        </div>
      )}


    </div>
  );
}

function AttemptExplanation({attemptId,question}){
  const [result,setResult]=useState({status:'checking'});
  const details={id:attemptId,data:{questionId:question.id,language:'en'}};
  const waiting=['checking','generating'].includes(result.status);
  useEffect(()=>{
    if(!waiting)return;
    let alive=true,timer;
    let polls=0;
    async function refresh(action='attemptExplanationStatus'){
      try{
        const value=await request(action,{id:attemptId,data:{questionId:question.id,language:'en'}});
        if(!alive)return;
        if(value.status==='generating'&&++polls<80){
          setResult(value);timer=setTimeout(refresh,2500);
        }else setResult(value.status==='generating'?{status:'failed'}:value);
      }catch{if(alive)setResult({status:'failed'});}
    }
    timer=result.status==='checking'
      ? setTimeout(()=>refresh('attemptExplanation'),0)
      : setTimeout(refresh,2400);
    return ()=>{alive=false;clearTimeout(timer);};
  },[attemptId,question.id,waiting]);
  async function generate(){
    setResult({status:'generating'});
    try{setResult(await request('attemptExplanation',details));}
    catch{setResult({status:'failed'});}
  }
  if(result.status==='ready')return <ExamContent text={result.explanation} sourceAsset={question.sourceAsset} loadCrop={loadCrop}/>;
  if(result.status==='generating')return <p role="status">Generating explanation…</p>;
  if(result.status==='checking')return <p role="status">Loading explanation…</p>;
  if(result.status==='needs_review')return <p role="status">This question requires review.</p>;
  return <div>
    {result.status==='failed'&&<p role="status">Explanation is temporarily unavailable. Please try again.</p>}
    <button type="button" className="rounded border px-2 py-1" onClick={generate}>{result.status==='failed'?'Retry':'Generate explanation'}</button>
  </div>;
}

const EXPLANATION_TONE = {
  ready: 'bg-emerald-100 text-emerald-800',
  generating: 'bg-blue-100 text-blue-800',
  failed: 'bg-rose-100 text-rose-800',
  needs_review: 'bg-amber-100 text-amber-900',
  outdated: 'bg-slate-200 text-slate-700',
  not_generated: 'bg-slate-100 text-slate-600'
};

function ExplanationPanel({ versionId, questionId, entry, onRefresh }) {
  const [text, setText] = useState(entry?.explanation || '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  if (!versionId || !questionId) return null;
  const status = entry?.status || 'not_generated';

  const run = async (action, extra = {}) => {
    setBusy(true);
    setMessage('');
    try {
      await request('explanation', { data: { versionId, questionId, language: entry?.language || 'en', action, ...extra } });
      await onRefresh?.();
      setMessage(action === 'save' ? 'Saved manual explanation.' : action === 'approve' ? 'Approved.' : action === 'invalidate' ? 'Marked outdated.' : 'Queued for this question only.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-700">AI Explanation</span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${EXPLANATION_TONE[status] || EXPLANATION_TONE.not_generated}`}>
            {status.replace('_', ' ')}
          </span>
          {entry?.manual && <span className="text-[10px] text-slate-500">manual edit</span>}
          {entry?.attempts > 0 && <span className="text-[10px] text-slate-500">attempts: {entry.attempts}</span>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={secondaryBtn + ' !px-2 !py-1 !text-xs'} disabled={busy} onClick={() => run('regenerate')}>
            {status === 'ready' ? 'Regenerate' : 'Generate'}
          </button>
          {status === 'failed' && (
            <button type="button" className={secondaryBtn + ' !px-2 !py-1 !text-xs'} disabled={busy} onClick={() => run('regenerate')}>
              Retry
            </button>
          )}
          {entry?.explanation && status !== 'ready' && (
            <button type="button" className={secondaryBtn + ' !px-2 !py-1 !text-xs'} disabled={busy} onClick={() => run('approve')}>
              Approve
            </button>
          )}
          {entry?.explanation && (
            <button type="button" className={secondaryBtn + ' !px-2 !py-1 !text-xs'} disabled={busy} onClick={() => run('invalidate')}>
              Invalidate
            </button>
          )}
        </div>
      </div>

      {entry?.failure && (
        <p className="text-[11px] text-rose-700">Last issue: {entry.failure}</p>
      )}
      {status === 'needs_review' && (
        <p className="text-[11px] text-amber-800">
          The deterministic audit found a content/answer-key problem. No explanation is auto-generated until an admin fixes it.
        </p>
      )}

      <textarea
        className={input + ' min-h-[110px] font-mono !text-xs'}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="No explanation stored yet. Generate for this question, or write one manually."
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={button + ' !px-3 !py-1.5 !text-xs'} disabled={busy || !text.trim()} onClick={() => run('save', { text })}>
          <Save size={12} /> Save manual
        </button>
        {message && <span className="text-[11px] text-slate-600">{message}</span>}
      </div>
    </div>
  );
}

export default function ExamEngineX() {
  const [tab, setTab] = useState(pendingPdfFromSession() ? 'MockCreatorX' : 'Exams');
  const [exams, setExams] = useState([]);
  const [examSearch, setExamSearch] = useState('');
  const [examCategory, setExamCategory] = useState('');
  const [examStatus, setExamStatus] = useState('');
  const [sheet, setSheet] = useState('');
  const [creationMode, setCreationMode] = useState('');
  const [editorTab, setEditorTab] = useState('Configuration');
  const [questionFilter, setQuestionFilter] = useState('');
  const [questionSearch, setQuestionSearch] = useState('');
  const [importErrors, setImportErrors] = useState([]);
  const [acceptTrusted, setAcceptTrusted] = useState(false);
  const [source, setSource] = useState(null);
  const [sourceUrl, setSourceUrl] = useState('');
  const [importMeta, setImportMeta] = useState({ kind: 'mock', category: '', subCategory: '', durationMinutes: 90, positiveMark: 1, negativeMark: 0, free: true });
  const [autoFields, setAutoFields] = useState([]);
  const [parsedImport, setParsedImport] = useState(null);
  const [jobId, setJobId] = useState('');
  const [job, setJob] = useState(null);
  const [recentJobs, setRecentJobs] = useState([]);
  const [pendingImport, setPendingImport] = useState(pendingPdfFromSession);
  const [savedImport, setSavedImport] = useState(null);
  const [draft, setDraft] = useState('');
  const [review, setReview] = useState(null);
  const [reviewIndex, setReviewIndex] = useState(0);
  const [keyInput, setKeyInput] = useState('');

  const [bankItems, setBankItems] = useState([]);
  const [bankSearch, setBankSearch] = useState('');
  const [bankKind, setBankKind] = useState('');
  const [bankState, setBankState] = useState('');
  const [bankVersion, setBankVersion] = useState('');
  const [bankPaperTitle, setBankPaperTitle] = useState('');
  const [bankNext, setBankNext] = useState(null);
  const [bankDraft, setBankDraft] = useState(null);
  const [expandedBankQId, setExpandedBankQId] = useState(null);
  const [bankExplanations, setBankExplanations] = useState({});
  const [bankExplanationsVersion, setBankExplanationsVersion] = useState(null);

  const [version, setVersion] = useState('');
  const [kind, setKind] = useState('mock');
  const [paperId, setPaperId] = useState('');
  const [attempt, setAttempt] = useState(null);
  const [answers, setAnswers] = useState({});
  const [activeExplanation, setActiveExplanation] = useState(null);
  const [reviewTab, setReviewTab] = useState('incorrect');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const attemptKey = 'examenginex-staging-attempt';

  useEffect(() => {
    if (!sourceUrl) return;
    return () => URL.revokeObjectURL(sourceUrl);
  }, [sourceUrl]);

  useEffect(() => {
    if (pendingImport) sessionStorage.setItem(pendingPdfKey, JSON.stringify(pendingImport));
    else sessionStorage.removeItem(pendingPdfKey);
  }, [pendingImport]);

  useEffect(() => {
    if (!pendingImport || job?.id) return;
    let active = true;
    request('job', { id: pendingImport.id }).then((next) => {
      if (active) {
        setJob(next);
        setJobId(next.id);
        setImportMeta(pendingImport.meta);
      }
    }).catch((error) => {
      if (active) setStatus(error.message);
    });
    return () => { active = false; };
  }, [pendingImport, job?.id]);

  useEffect(() => {
    if (!job?.id || !['queued', 'processing'].includes(job.state)) return;
    let active = true;
    let timer;
    async function poll() {
      try {
        const next = await request('job', { id: job.id });
        if (!active) return;
        setJob((current) => current?.id === job.id ? next : current);
        if (!['queued', 'processing'].includes(next.state)) return;
      } catch {
        // Temporary gateway errors should not discard a processing job.
      }
      if (active) timer = setTimeout(poll, 3500);
    }
    timer = setTimeout(poll, 2500);
    return () => { active = false; clearTimeout(timer); };
  }, [job?.id, job?.state]);

  useEffect(() => {
    if (!pendingImport || job?.id !== pendingImport.id || job.state !== 'review') return;
    let active = true;
    async function saveProcessedPdf() {
      if (job.automatic) {
        setPendingImport(null);
        return;
      }
      const payload = buildExtractedDraft(job, pendingImport.meta);
      try {
        const saved = await request('draft', { data: payload });
        if (active) {
          setSavedImport({ id: job.id, versionId: saved.versionId, payload });
          try {
            const marks = checkImportedScoring(payload, job.sourceAudit);
            setStatus(`Draft saved. Scoring preview passed (all correct = ${marks}, unanswered = 0).`);
          } catch {
            setStatus('Draft saved. Complete the remaining answers and marking checks before publishing.');
          }
        }
      } catch (error) {
        if (active) setStatus(`Open the editor to fix the draft before saving. ${error.message}`);
      } finally {
        if (active) setPendingImport(null);
      }
    }
    saveProcessedPdf();
    return () => { active = false; };
  }, [job, pendingImport]);

  useEffect(() => {
    if (!attempt || attempt.submittedAt || busy || status || JSON.stringify(attempt.answers) === JSON.stringify(answers)) return;
    const timer = setTimeout(async () => {
      setBusy(true);
      try {
        const data = await request('save', { id: attempt.id, data: { revision: attempt.revision, answers } });
        setAttempt((old) => (old?.id === attempt.id ? { ...old, answers, revision: data.revision } : old));
      } catch (e) { setStatus(e.message); }
      finally { setBusy(false); }
    }, 1000);
    return () => clearTimeout(timer);
  }, [attempt, answers, busy, status]);

  useEffect(() => {
    if (tab !== 'Exams') return;
    let active = true;
    request('exams').then(data => { if (active) setExams(data.items); })
      .catch(error => { if (active) setStatus(error.message); });
    return () => { active = false; };
  }, [tab]);

  function createManual() {
    const id = 'exam-' + crypto.randomUUID();
    setVersion('');
    loadDraftIntoEditor({kind:'mock',paperId:id,slug:id,title:'',free:true,durationSeconds:5400,
      origin:'ai',expectedQuestions:1,questions:[makeBlankQuestion()],
      scheme:{scoreFloor:'zero',sectionSelection:'all',sections:[{id:'general',title:'General'}],
        default:{correct:1,incorrect:0,unanswered:0},metadata:{sourceTrust:'manual'}}}, 'New examination');
  }

  async function importJsonExam(file) {
    if (!/\.json$/i.test(file.name)) throw Error('Choose a .json file.');
    const result = prepareFullExamImport(await parseExamFile(file), 'exam-' + crypto.randomUUID());
    openParsedExam(result);
  }

  function openParsedExam(result) {
    setVersion('');
    loadDraftIntoEditor(result.draft,
      `Imported ${result.draft.questions.length} questions across ${result.draft.scheme.sections.length} sections. Review and save the draft.`);
    setImportErrors(result.warnings);
  }

  async function importSheet() {
    const data = await request('importSheet', { sheet });
    setVersion('');
    loadDraftIntoEditor(data.draft, 'Google Sheet imported.');
    setImportErrors(data.importErrors);
  }

  async function saveExam(publishNow = false, edited = review) {
    const checked = validateExamDraft(edited);
    if (checked.errors.length) throw Error(checked.errors[0]);
    const sourceTrust=edited.origin==='legacy'?'manual':edited.origin==='original'&&acceptTrusted?'trusted-pdf':null;
    const payload=sourceTrust?{...edited,origin:edited.origin==='legacy'?'ai':edited.origin,
      scheme:{...edited.scheme,metadata:{...edited.scheme.metadata,sourceTrust}}}:edited;
    const saved = await request('draft', { data: payload });
    setVersion(saved.versionId);
    setReview({...edited,identityKind:edited.identityKind??edited.kind});
    setDraft(JSON.stringify(edited, null, 2));
    if (publishNow) await request('publish', {data:{versionId:saved.versionId,approved:true,acceptTrusted}});
    setStatus(publishNow ? 'Exam published.' : 'Draft saved.');
  }

  function duplicateExam(draftObj) {
    const id = 'exam-' + crypto.randomUUID();
    setVersion('');
    loadDraftIntoEditor({...draftObj,identityKind:undefined,paperId:id,slug:id,title:draftObj.title+' (copy)',origin:'ai',
      scheme:{...draftObj.scheme,metadata:{...draftObj.scheme.metadata,sourceTrust:'manual'}}}, 'Exam copied. Save it as a new draft.');
  }

  function updateMetadata(name, value) {
    setReview(previous => ({...previous,scheme:{...previous.scheme,metadata:{...previous.scheme.metadata,[name]:value}}}));
  }

  function applyAttempt(data) {
    setAttempt(data);
    setAnswers(data.answers || {});
    localStorage.setItem(attemptKey, data.id);
  }

  async function work(operation) {
    setBusy(true);
    setStatus('');
    try { await operation(); }
    catch (e) { setStatus(e.message); }
    finally { setBusy(false); }
  }

  function metaFromJobDraft(draft) {
    if (!draft) return { meta: {}, fields: [] };
    const detected = detectExamMeta({
      fileName: source?.name || '',
      text: [draft.title, draft.markingEvidence].filter(Boolean).join('. ')
    });
    const meta = { ...detected.meta };
    const fields = [...detected.fields];
    if (Number.isFinite(draft.durationSeconds) && draft.durationSeconds > 0) {
      meta.durationMinutes = Math.round(draft.durationSeconds / 60);
      if (!fields.includes('Duration')) fields.push('Duration');
    }
    if (draft.kind === 'quiz' || draft.kind === 'mock') {
      meta.kind = draft.kind;
      if (!fields.includes('Type')) fields.push('Type');
    }
    return { meta, fields };
  }

  function applyJobMeta(jobData) {
    const { meta, fields } = metaFromJobDraft(jobData?.draft);
    if (!Object.keys(meta).length) return;
    setImportMeta((current) => ({ ...current, ...meta }));
    setAutoFields((current) => [...new Set([...current, ...fields])]);
  }

  async function handleFileSelect(file) {
    setSource(file);
    setJob(null);
    setJobId('');
    setSavedImport(null);
    setPendingImport(null);
    setParsedImport(null);
    setAutoFields([]);
    setSourceUrl(file && (file.type === 'application/pdf' || file.type.startsWith('image/')) ? URL.createObjectURL(file) : '');
    if (!file) return;
    const ext = file.name?.split('.').pop()?.toLowerCase() || '';

    // 1) Auto-detect Type/Category/Subject/Duration/Marks from the file itself.
    let detected = detectExamMeta({ fileName: file.name });
    let usedPdfText = false;
    try {
      if (ext === 'pdf') {
        detected = detectExamMeta({ fileName: file.name, text: await readPdfText(file) });
        usedPdfText = true;
      } else if (['csv', 'tsv', 'txt', 'md', 'json'].includes(ext)) {
        detected = detectExamMeta({ fileName: file.name, text: await file.slice(0, 200_000).text() });
      }
    } catch {
      // Scanned/image-only PDFs fall back to the file name; Gemini extraction runs later.
    }
    const nextMeta = { ...importMeta, ...detected.meta };
    setImportMeta(nextMeta);
    setAutoFields(detected.fields);
    const autoNote = detected.fields.length
      ? `Auto-filled ${detected.fields.join(', ')} from ${usedPdfText ? 'the PDF' : 'the file'} — edit if needed.`
      : '';
    if (guessMime(file) === 'application/pdf') {
      await uploadToGemini(file, nextMeta);
      return;
    }

    // 2) Structured files can be parsed instantly in the browser.
    if (['xlsx', 'xlsm', 'xls', 'csv', 'tsv', 'json', 'docx', 'txt', 'md'].includes(ext)) {
      try {
        const result = await parseExamFile(file, nextMeta);
        if (result.format === 'json-draft') {
          const fullExam = prepareFullExamImport(result, 'exam-' + crypto.randomUUID());
          setParsedImport(fullExam);
          openParsedExam(fullExam);
          return;
        }
        setParsedImport(result);
        if (result.draft) {
          const imported = result.draft;
          const id = 'exam-' + crypto.randomUUID();
          setVersion('');
          loadDraftIntoEditor({...imported,paperId:id,slug:id,origin:'ai',
            scheme:{...imported.scheme,metadata:{...imported.scheme.metadata,sourceTrust:'structured-file'}}},
            'Imported '+imported.questions.length+' questions from the file.');
          setImportErrors(result.warnings || []);
          const parsedNote = `Parsed ${result.draft.questions.length} questions (${result.format.toUpperCase()}) locally — ready to edit & save!`;
          setStatus(autoNote ? `${parsedNote} ${autoNote}` : parsedNote);
        } else if (result.warnings?.length) {
          setStatus(autoNote ? `${autoNote} ${result.warnings[0]}` : result.warnings[0]);
        } else if (autoNote) {
          setStatus(autoNote);
        }
      } catch (e) {
        setStatus(autoNote ? `${autoNote} ${e.message}` : e.message);
      }
    } else if (autoNote) {
      setStatus(autoNote);
    }
  }

  async function uploadToGemini(file = source, meta = importMeta) {
    if (!file) throw Error('Select a source file first');
    const ext = file.name?.split('.').pop()?.toLowerCase();
    const rawText = file === source ? parsedImport?.rawText : null;
    if (['xlsx', 'xlsm', 'xls', 'docx'].includes(ext) && !rawText) {
      throw Error('Spreadsheets should be opened directly in Question Editor (no Gemini upload needed).');
    }
    const body=rawText?new Blob([rawText],{type:'text/plain'}):file;
    const detected=guessMime(body);
    const mime=['text/csv','text/tab-separated-values','text/markdown','application/json'].includes(detected)?'text/plain':detected;
    if(body.size>MAX_SOURCE_BYTES)throw Error('This processing route supports a 14 MiB source. Split larger papers into smaller PDFs.');
    const bytes=await body.arrayBuffer();
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    const hash=Array.from(new Uint8Array(digest),value=>value.toString(16).padStart(2,'0')).join('');
    const examHint = /(?:\bcuet|common university entrance test).*2025/i.test(file.name || '') &&
      !/cuet[ _-]*pg/i.test(file.name || '') ? 'cuet-ug-2025' : undefined;
    const {url,grant}=await request('sourceGrant',{mime,size:body.size,hash,examHint});
    if(mime==='application/pdf'){
      let manifest;
      try {
        manifest=await inspectMarkedPdfDocument(bytes,await loadPdfJs());
      } catch {
        setStatus('No supported digital answer legend found. Gemini will extract the original PDF.');
      }
      if(manifest)await request('sourceAudit',{id:hash,data:{...manifest,preflight:true}});
    }
    const uploaded=await fetch(url,{method:'POST',headers:{'Content-Type':mime,'X-Exam-Upload':grant},body});
    const result=await readResponse(uploaded, 'PDF or source upload');
    const existingFailure=uploaded.status===409&&result.id===hash&&result.state==='failed';
    if(!uploaded.ok&&!existingFailure)throw Error(result.error||'Source upload failed');
    setJobId(result.id);
    setJob(result);
    let next=await request('job',{id:result.id});
    if(mime==='application/pdf'){
      if(next.canVerify)next=await request('retryJob',{id:result.id,data:{verifyExisting:true}});
      setPendingImport({id:result.id,meta});
    }else applyJobMeta(next);
    setJob(next);
  }

  function openImportedDraft() {
    const saved = savedImport?.id === job.id ? savedImport : null;
    setVersion(saved?.versionId || '');
    const payload = saved?.payload || buildExtractedDraft(job, importMeta);
    const needsReview = payload.questions.some((question) => question.reviewStatus !== 'approved' || question.conflicts?.length);
    loadDraftIntoEditor(payload, needsReview ? 'Review the flagged questions before publishing.' : 'Source checks complete. Review the paper details before publishing.');
    const firstPending = payload.questions.findIndex((q) => q.reviewStatus !== 'approved');
    if (firstPending >= 0) setReviewIndex(firstPending);
  }

  function loadDraftIntoEditor(draftObj, msg = 'Draft loaded into editor.') {
    setReview(draftObj);
    setReviewIndex(0);
    setEditorTab('Configuration');
    setQuestionSearch('');
    setQuestionFilter('');
    setImportErrors([]);
    setAcceptTrusted(false);
    setDraft(JSON.stringify(draftObj, null, 2));
    setTab('Review drafts');
    setStatus(msg);
  }

  async function loadVersion(id) {
    const result = await request('loadDraft', { id });
    setVersion(id);
    loadDraftIntoEditor(result.draft, `Loaded ${result.state} version.`);
  }

  function editReviewQuestion(index, changes) {
    setReview((prev) => ({
      ...prev,
      questions: prev.questions.map((q, i) => (i === index ? { ...q, ...changes } : q))
    }));
  }

  async function loadExplanationMap(ver) {
    if (!ver) {
      setBankExplanations({});
      setBankExplanationsVersion(null);
      return;
    }
    try {
      const result = await request('explanationList', { version: ver });
      const map = {};
      for (const item of result.items || []) map[item.questionId] = item;
      setBankExplanations(map);
      setBankExplanationsVersion(ver);
    } catch {
      setBankExplanations({});
      setBankExplanationsVersion(ver);
    }
  }

  async function listBank(ver = '', after = '', title = '') {
    const result = await request('bank', { version: ver, after, q: bankSearch, kind: bankKind, state: bankState });
    setBankVersion(ver);
    setBankItems(result.items);
    setBankNext(result.next);
    if (!ver) {
      setBankPaperTitle('');
      setBankDraft(null);
      setExpandedBankQId(null);
      setBankExplanations({});
      setBankExplanationsVersion(null);
    } else {
      if (title) setBankPaperTitle(title);
      if (!after) {
        try {
          const loaded = await request('loadDraft', { id: ver });
          setBankDraft(loaded.draft);
        } catch {
          setBankDraft(null);
        }
        await loadExplanationMap(ver);
      }
    }
  }

  async function openBankQuestion(questionId) {
    if (expandedBankQId === questionId) {
      setExpandedBankQId(null);
      return;
    }
    if (!bankDraft && bankVersion) {
      const loaded = await request('loadDraft', { id: verOr(bankVersion) });
      setBankDraft(loaded.draft);
    }
    setExpandedBankQId(questionId);
  }

  const verOr = (v) => v;

  function editBankDraftQuestion(questionId, changes) {
    setBankDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        questions: prev.questions.map((q) => (q.id === questionId ? { ...q, ...changes } : q))
      };
    });
  }

  async function saveBankDraft(nextDraft = bankDraft) {
    if (!nextDraft) throw Error('Draft not loaded');
    const payload = { ...nextDraft, expectedQuestions: nextDraft.questions.length };
    const result = await request('draft', { data: payload });
    setVersion(result.versionId);
    setBankVersion(result.versionId);
    setBankDraft(payload);
    await listBank(result.versionId, '', payload.title);
    setStatus(`Saved new ${result.state} version (${result.versionId.slice(0, 10)}...).`);
  }

  function addQuestionToBankDraft() {
    if (!bankDraft) return;
    const defaultSec = bankDraft.scheme?.sections?.[0]?.id || 'general';
    const newQ = makeBlankQuestion(defaultSec, bankDraft.questions.length + 1);
    const updated = { ...bankDraft, expectedQuestions: bankDraft.questions.length + 1, questions: [...bankDraft.questions, newQ] };
    setBankDraft(updated);
    setBankItems((prev) => [...prev, { id: newQ.id, position: prev.length, question: newQ }]);
    setExpandedBankQId(newQ.id);
  }

  function downloadTemplate() {
    const csv = generateSampleCsvTemplate();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'onlibry-exam-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const selected = review?.questions?.[reviewIndex];

  async function submit() {
    const result = await request('submit', { id: attempt.id, data: { revision: attempt.revision, answers } });
    applyAttempt(result);
  }

  async function bulkEditFromSheet() {
    if (!window.confirm('This will read the "Editor" sheet, update matching exams in D1 (blank cells stay unchanged), and clear succeeded rows. Continue?')) return;
    await work(async () => {
      setStatus('Reading ExamBulkX Editor sheet...');
      const readRes = await request('bulkGas', { data: { action: 'readEditor' } });
      if (!readRes?.success) throw Error(readRes?.error || 'Failed to read Editor sheet');
      const rows = readRes.rows || [];
      if (!rows.length) {
        setStatus('Editor sheet has no pending rows.');
        return;
      }
      const batchSize = 10;
      const runKey = 'exambulk-' + Date.now();
      let totalSucceeded = 0;
      let totalFailed = 0;
      const allResults = [];
      for (let offset = 0; offset < rows.length; offset += batchSize) {
        const chunk = rows.slice(offset, offset + batchSize);
        setStatus(`Syncing ExamBulkX rows ${offset + 1}–${offset + chunk.length} of ${rows.length}...`);
        const res = await request('bulkApply', {
          data: { rows: chunk, idempotencyKey: `${runKey}-b${offset}`, batchSize },
        });
        totalSucceeded += res.succeeded || 0;
        totalFailed += res.failed || 0;
        allResults.push(...(res.results || []).map(r => ({ ...r, jobId: res.jobId, globalRowIndex: offset + r.rowIndex })));
      }
      const succeededSheetRows = allResults
        .filter(r => r.status === 'success' || r.status === 'skipped')
        .map(r => rows[r.globalRowIndex]?._sheetRow)
        .filter(Boolean);
      if (succeededSheetRows.length) {
        await request('bulkGas', {
          data: {
            action: 'acknowledgeEditor',
            succeededSheetRows,
            logs: allResults.map(r => ({ jobId: r.jobId, paperId: r.paperId, operation: r.operation || 'UPDATE', status: r.status, message: r.error || 'Applied' })),
            errors: allResults.filter(r => r.status === 'failed').map(r => ({ paperId: r.paperId, operation: r.operation || 'UPDATE', error: r.error, row: rows[r.globalRowIndex] })),
          },
        }).catch(() => null);
      }
      setExams((await request('exams')).items);
      setStatus(`Bulk Edit from Sheet complete: ${totalSucceeded} updated, ${totalFailed} failed.`);
    });
  }

  return (
    <section className="space-y-4 text-slate-800">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">ExamEngineX</h1>
          <p className="text-xs text-slate-500">Create, edit and publish examinations</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/admin/examenginex/bulk" className={secondaryBtn}>
            Sheet Settings
          </Link>
          <button type="button" className={secondaryBtn} onClick={downloadTemplate}>
            <Download size={14} /> Sample Excel/CSV Template
          </button>
        </div>
      </header>

      <nav className="flex flex-wrap gap-2" aria-label="ExamEngineX">
        {['Exams', 'MockCreatorX', 'Review drafts', 'Question Bank', 'Test an attempt'].map((label) => (
          <button
            key={label}
            className={tab === label ? button : secondaryBtn}
            onClick={() => {
              setTab(label);
              if (label === 'Question Bank' && !bankItems.length && !bankVersion) work(() => listBank());
            }}
          >
            {{MockCreatorX:'Create New Exam','Review drafts':'Exam editor','Question Bank':'Advanced question tools'}[label] || label}
          </button>
        ))}
        <button type="button" className={secondaryBtn} disabled={busy} onClick={bulkEditFromSheet}>
          {busy ? 'Syncing Sheet...' : 'Bulk Edit from Sheet'}
        </button>
      </nav>

      {status && (
        <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          {status}
        </p>
      )}

      {tab === 'Exams' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
            {[
              ['Exams', exams.length], ['Published', exams.filter(item => item.activeVersion).length],
              ['Drafts', exams.filter(item => item.versionState === 'draft').length],
              ['Mock tests', exams.filter(item => item.kind === 'mock').length],
              ['Quizzes', exams.filter(item => item.kind === 'quiz').length]
            ].map(([label,total]) => (
              <div key={label} className="rounded border border-slate-200 bg-white p-3">
                <p className="text-sm text-slate-600">{label}</p><strong className="text-xl">{total}</strong>
              </div>
            ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <input aria-label="Search examinations" className={input} placeholder="Search examinations" value={examSearch} onChange={e=>setExamSearch(e.target.value)} />
            <select aria-label="Category" className={input} value={examCategory} onChange={e=>setExamCategory(e.target.value)}>
              <option value="">All categories</option>
              {[...new Set(exams.map(item=>item.metadata?.category).filter(Boolean))].sort().map(category=><option key={category}>{category}</option>)}
            </select>
            <select aria-label="Publication status" className={input} value={examStatus} onChange={e=>setExamStatus(e.target.value)}>
              <option value="">All statuses</option><option value="published">Published</option><option value="draft">Draft</option><option value="unpublished">Unpublished</option><option value="archived">Archived</option>
            </select>
          </div>
          <div className="overflow-x-auto rounded border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-100"><tr>{['Exam','Type','Category','Questions','Duration','Price','Status','Updated','Actions'].map(label=><th key={label} className="p-2">{label}</th>)}</tr></thead>
              <tbody>
                {exams.filter(item=>{
                  const status=item.archivedAt?'archived':item.activeVersion?'published':item.versionState==='draft'?'draft':'unpublished';
                  return (examStatus?status===examStatus:status!=='archived')&&(!examCategory||item.metadata?.category===examCategory)&&
                    item.title.toLowerCase().includes(examSearch.trim().toLowerCase());
                }).map(item=>(
                  <tr key={item.identityKind+'/'+item.paperId} className="border-t border-slate-200">
                    <td className="p-2 font-medium">{item.title}</td><td className="p-2">{item.kind === 'quiz' ? 'Quiz' : 'Mock test'}</td>
                    <td className="p-2">{item.metadata?.category || '—'}</td><td className="p-2">{item.questionCount}</td>
                    <td className="p-2">{item.durationSeconds/60} min</td><td className="p-2">{item.metadata?.price ?? '—'}{item.free === false && !(Number(item.metadata?.price) > 0) && ' · Paid price needs review'}</td>
                    <td className="p-2">{item.archivedAt?'Archived':item.activeVersion ? item.activeVersion===item.versionId?'Published':'Published · draft update' : item.versionState==='draft'?'Draft':'Unpublished'}</td>
                    <td className="p-2 whitespace-nowrap">{new Date(item.updatedAt).toLocaleDateString()}</td>
                    <td className="p-2"><div className="flex flex-wrap gap-1">
                      <button className={secondaryBtn} disabled={busy} onClick={()=>work(()=>loadVersion(item.versionId))}>Edit</button>
                      <button className={secondaryBtn} disabled={busy} onClick={()=>work(async()=>{await loadVersion(item.versionId);setEditorTab('Preview and Publish');})}>Preview</button>
                      <button className={secondaryBtn} disabled={busy} onClick={()=>work(async()=>duplicateExam((await request('loadDraft',{id:item.versionId})).draft))}>Duplicate</button>
                      {!item.activeVersion&&item.versionState==='draft'&&<button className={secondaryBtn} disabled={busy} onClick={()=>work(async()=>{
                        if(!window.confirm('Permanently delete this unpublished draft?'))return;
                        await request('deleteDraft',{id:item.versionId});
                        setExams((await request('exams')).items);
                        setStatus('Draft permanently deleted.');
                      })}>Delete draft</button>}
                      {item.activeVersion ? <button className={secondaryBtn} disabled={busy} onClick={()=>work(async()=>{
                        await request('unpublish',{data:{kind:item.identityKind??item.kind,paperId:item.paperId,versionId:item.activeVersion}});
                        setExams((await request('exams')).items);
                        setStatus('Exam unpublished. Existing attempts retain their versions.');
                      })}>Unpublish</button> : <button className={secondaryBtn} disabled={busy||!!item.archivedAt} onClick={()=>work(async()=>{await loadVersion(item.versionId);setEditorTab('Preview and Publish');})}>Publish</button>}
                      {!item.activeVersion&&<button className={secondaryBtn} disabled={busy} onClick={()=>work(async()=>{
                        await request('archive',{data:{kind:item.identityKind??item.kind,paperId:item.paperId,archived:!item.archivedAt}});
                        setExams((await request('exams')).items);
                      })}>{item.archivedAt?'Restore':'Archive'}</button>}
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'MockCreatorX' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {['Google Sheet','PDF using AI','Excel or CSV'].map(mode=><button type="button" key={mode} className={creationMode===mode?button:secondaryBtn} onClick={()=>setCreationMode(mode)}>{mode}</button>)}
            <label className={secondaryBtn + ' cursor-pointer focus-within:ring-2 focus-within:ring-emerald-600'}>
              <Upload aria-hidden="true" size={16} /> Import Exam JSON
              <input type="file" className="sr-only" accept=".json,application/json" disabled={busy} onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) work(() => importJsonExam(file));
              }} />
            </label>
            <button type="button" className={secondaryBtn} onClick={createManual}>Create manually</button>
          </div>
          {creationMode==='Google Sheet'&&(
            <form className="flex flex-wrap items-end gap-2" onSubmit={event=>{event.preventDefault();work(importSheet);}}>
              <label className="min-w-56 flex-1 text-sm">Google Sheet URL or ID
                <input className={input+' mt-1'} value={sheet} onChange={event=>setSheet(event.target.value)} required />
              </label>
              <button className={button} disabled={busy||!sheet.trim()}>Import</button>
            </form>
          )}
        </div>
      )}

      {tab === 'MockCreatorX' && (['PDF using AI','Excel or CSV'].includes(creationMode)||jobId) && (
        <div className="space-y-4">
          <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3 lg:grid-cols-6">
            <label className="text-xs font-medium text-slate-600">
              Type
              <select className={input + ' mt-1'} value={importMeta.kind} onChange={(e) => setImportMeta((m) => ({ ...m, kind: e.target.value, durationMinutes: e.target.value === 'quiz' ? 30 : 90 }))}>
                <option value="mock">Mock test</option>
                <option value="quiz">Quiz</option>
              </select>
            </label>
            <label className="text-xs font-medium text-slate-600">
              Category
              <input className={input + ' mt-1'} placeholder="e.g. CPGET, SSC" value={importMeta.category} onChange={(e) => setImportMeta((m) => ({ ...m, category: e.target.value }))} />
            </label>
            <label className="text-xs font-medium text-slate-600">
              Sub-Category
              <input className={input + ' mt-1'} placeholder="e.g. Data Science" value={importMeta.subCategory} onChange={(e) => setImportMeta((m) => ({ ...m, subCategory: e.target.value }))} />
            </label>
            <label className="text-xs font-medium text-slate-600">
              Duration (min)
              <input type="number" min="1" className={input + ' mt-1'} value={importMeta.durationMinutes} onChange={(e) => setImportMeta((m) => ({ ...m, durationMinutes: Number(e.target.value) || 30 }))} />
            </label>
            <label className="text-xs font-medium text-slate-600">
              +Marks / -Neg
              <div className="mt-1 flex gap-1">
                <input type="number" step="any" className={input} value={importMeta.positiveMark} onChange={(e) => setImportMeta((m) => ({ ...m, positiveMark: Number(e.target.value) || 1 }))} />
                <input type="number" step="any" min="0" className={input} value={importMeta.negativeMark} onChange={(e) => setImportMeta((m) => ({ ...m, negativeMark: Number(e.target.value) || 0 }))} />
              </div>
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 pt-4">
              <input type="checkbox" checked={importMeta.free} onChange={(e) => setImportMeta((m) => ({ ...m, free: e.target.checked }))} />
              Free Paper
            </label>
          </div>

          {autoFields.length > 0 && (
            <p className="flex flex-wrap items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900">
              <Sparkles size={13} /> Auto-filled from your file: {autoFields.join(' · ')}. Everything is editable.
            </p>
          )}

          <label className="block rounded-xl border-2 border-dashed border-slate-300 bg-white p-5 text-center cursor-pointer hover:border-emerald-500 transition">
            <Upload className="mx-auto mb-2 text-emerald-700" size={24} />
            <span className="block text-sm font-semibold text-slate-800">
              Upload Excel (.xlsx, .xls), CSV/TSV, JSON, Word (.docx), Text (.txt, .md), PDF, or Image
            </span>
            <span className="block text-xs text-slate-500 mt-1">
              {creationMode==='PDF using AI'?'Selecting a PDF queues Gemini extraction.':'Structured files are imported locally.'}
            </span>
            <input
              className="hidden"
              type="file"
              accept={creationMode==='PDF using AI'?'.pdf':'.xlsx,.xlsm,.xls,.csv,.tsv,.json,.docx,.txt,.md'}
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0] || null;
                e.target.value = '';
                work(() => handleFileSelect(file));
              }}
            />
          </label>

          {source && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-3 text-sm">
              <div className="flex items-center gap-2">
                {source.name.match(/\.(xlsx|xlsm|xls|csv|tsv)$/i) ? <FileSpreadsheet className="text-emerald-700" size={18} /> : <FileText className="text-slate-600" size={18} />}
                <span className="font-medium">{source.name}</span>
                <span className="text-xs text-slate-500">({Math.round(source.size / 1024)} KB)</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {parsedImport?.draft && (
                  <button
                    type="button"
                    className={button}
                    onClick={() => {
                      if (parsedImport.format === 'json-draft') openParsedExam(parsedImport);
                      else loadDraftIntoEditor(parsedImport.draft, `Loaded ${parsedImport.draft.questions.length} parsed questions into editor.`);
                    }}
                  >
                    <CheckCircle2 size={14} /> Open {parsedImport.draft.questions.length} Questions in Editor
                  </button>
                )}
                {creationMode==='PDF using AI' && (
                  <button type="button" className={parsedImport?.draft ? secondaryBtn : button} disabled={busy || !source || ['queued', 'processing'].includes(job?.state)} onClick={() => work(uploadToGemini)}>
                    Queue Gemini AI Extraction
                  </button>
                )}
              </div>
            </div>
          )}

          {parsedImport?.warnings?.length > 0 && (
            <ul className="list-disc rounded-lg border border-amber-300 bg-amber-50 p-3 pl-7 text-xs text-amber-900">
              {parsedImport.warnings.map((w, idx) => <li key={idx}>{w}</li>)}
            </ul>
          )}

          {parsedImport?.draft && (
            <div className="rounded-xl border border-emerald-200 bg-white p-4">
              <h3 className="text-sm font-bold text-slate-800 mb-2">
                Instant Preview — {parsedImport.draft.title} ({parsedImport.draft.questions.length} questions, {parsedImport.draft.scheme.sections.length} section(s))
              </h3>
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
                {parsedImport.draft.questions.slice(0, 20).map((q, i) => (
                  <div key={q.id} className="py-2">
                    <span className="font-semibold text-emerald-800">Q{i + 1}.</span> {q.text}{' '}
                    <span className="text-slate-500">({q.options.length} options · Ans: {q.correctOptionId})</span>
                  </div>
                ))}
                {parsedImport.draft.questions.length > 20 && (
                  <p className="py-2 text-slate-500">...and {parsedImport.draft.questions.length - 20} more questions</p>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <input aria-label="Processing job ID" placeholder="Processing Job ID (for PDF/Image/AI jobs)" className={input + ' flex-1'} value={jobId} onChange={(e) => setJobId(e.target.value)} />
            <button className={secondaryBtn} disabled={busy || !jobId} onClick={() => work(async () => {
              const next = await request('job', { id: jobId });
              applyJobMeta(next);
              setJob(next);
            })}>
              Check job
            </button>
          </div>
          <details className="rounded-lg border p-3">
            <summary className="cursor-pointer text-sm font-medium">Recent import jobs</summary>
            <button className={secondaryBtn + ' mt-2'} disabled={busy} onClick={() => work(async () => {
              const result = await request('jobs');
              setRecentJobs(result.jobs);
            })}>Refresh import jobs</button>
            <ul className="mt-2 space-y-1">
              {recentJobs.map((item) => <li key={item.id}>
                <button className="text-sm text-emerald-800 underline" disabled={busy} onClick={() => work(async () => {
                  const next = await request('job', { id: item.id });
                  setJobId(item.id);
                  setJob(next);
                })}>{item.state} · {new Date(item.updatedAt).toLocaleString()} · {item.id.slice(0, 12)}</button>
              </li>)}
            </ul>
          </details>
          {job?.state==='failed'&&<button className={secondaryBtn} disabled={busy} onClick={()=>work(async()=>setJob(await request('retryJob',{id:job.id})))}>Retry extraction</button>}
          {job && <p role="status" className="text-sm font-medium">
            {job.state === 'processing' ? ({
              answers: 'Gemini is solving every question independently…',
              'final-audit': 'Auditing every question again before publication…',
              verification: 'Verifying against the original PDF…',
              extraction: 'Extracting questions…'
            }[job.stage] || 'Processing PDF…') : job.state}
            {job.last_error ? ' · ' + job.last_error : ''}
          </p>}
          {job?.verification && (
            <div className="rounded-lg border p-3 text-sm">
              <p>Source compared {job.verification.sourceChecked}/{job.verification.expected} · Answers independently checked {job.verification.answersChecked}/{job.verification.expected}</p>
              {!!job.verification.recovered && <p>Recovered {job.verification.recovered} missing or incomplete questions from the PDF.</p>}
              <p>{job.verification.approved} verified · {job.verification.corrected} transcription corrections · {job.draft.questions.length - job.verification.approved} to review</p>
              {!!job.verification.paperFlags.length && <ul className="list-disc pl-5">
                {job.verification.paperFlags.map((flag) => <li key={flag}>{flag}</li>)}
              </ul>}
            </div>
          )}
          {job?.publication && (
            <div className="rounded-lg border p-3 text-sm">
              <p>{job.publication.state === 'published' ? 'Published automatically' : 'Publication held'} · Final audit {job.publication.finalChecked}/{job.publication.expected} · {job.publication.corrected} editorial corrections</p>
              {!!job.publication.reasons?.length && <ul className="list-disc pl-5">{job.publication.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>}
              {job.canRetryAudit && <button className={secondaryBtn} disabled={busy} onClick={() => work(async () => {
                setJob(await request('retryJob', { id: job.id, data: { verifyExisting: true } }));
              })}>Retry source checks and audit</button>}
              {job.publication.versionId && <button className={secondaryBtn} onClick={() => work(() => loadVersion(job.publication.versionId))}>Open Published Version</button>}
            </div>
          )}
          {job?.sourceAudit && <p className="text-sm text-emerald-800">{job.sourceAudit.questionCount} questions matched to the {job.sourceAudit.method === 'official-documents' ? 'official documents' : 'PDF inventory'}.</p>}
          {job?.officialEvidence?.references && (
            <div className="flex flex-wrap gap-3 text-sm">
              <a className="underline" href={job.officialEvidence.references.key} target="_blank" rel="noreferrer">Official final key</a>
              <a className="underline" href={job.officialEvidence.references.pattern} target="_blank" rel="noreferrer">Official exam bulletin</a>
            </div>
          )}
          {job?.officialEvidence?.issue && <p className="text-sm">{job.officialEvidence.issue}</p>}
          {job?.state === 'review' && (
            <div className="space-y-3">
              <button
                type="button"
                className={button}
                onClick={openImportedDraft}
              >
                {savedImport?.id === job.id ? 'Open Saved Draft' : 'Open Extracted Draft in Editor'}
              </button>
              {job.canVerify && (
                <button className={secondaryBtn} disabled={busy} onClick={() => work(async () => {
                  const next = await request('retryJob', { id: job.id, data: { verifyExisting: true } });
                  setPendingImport({ id: job.id, meta: importMeta });
                  setJob(next);
                })}>
                  Run Gemini Verification
                </button>
              )}
              <details className="rounded-lg border p-3">
                <summary className="cursor-pointer text-sm font-medium">Attach verified official final answer key</summary>
                <label className="mt-2 block text-xs">
                  JSON with a source reference and question ID / option ID pairs
                  <textarea className={input + ' mt-1'} rows={4} value={keyInput} onChange={(e) => setKeyInput(e.target.value)} placeholder='{"reference":"Official final key, notice identifier","answers":[{"questionId":"10","optionId":"2"}]}' />
                </label>
                <button className={button + ' mt-2'} disabled={busy || !keyInput} onClick={() => work(async () => {
                  await request('finalKey', { id: job.id, data: JSON.parse(keyInput) });
                  setJob(await request('job', { id: job.id }));
                })}>
                  Attach final key
                </button>
              </details>
            </div>
          )}
          {!!job?.repairs?.length && <ul className="list-disc rounded border px-7 py-3 text-sm">{job.repairs.map((flag) => <li key={flag}>{flag}</li>)}</ul>}
          {!!job?.draft?.reviewFlags?.length && (
            <ul className="list-disc rounded border border-amber-400 bg-amber-50 p-3 pl-7 text-sm">
              {job.draft.reviewFlags.map((flag) => <li key={String(flag)}>{String(flag)}</li>)}
            </ul>
          )}
          <div className="grid gap-3 lg:grid-cols-2">
            {sourceUrl && source?.type === 'application/pdf' && <iframe title="Original source PDF" className="h-[560px] w-full rounded border" src={sourceUrl} />}
            {sourceUrl && source?.type.startsWith('image/') && <img className="max-h-[560px] rounded border object-contain" alt="Original source" src={sourceUrl} />}
            {job?.draft && <pre className="max-h-[560px] overflow-auto whitespace-pre-wrap rounded border p-3 text-xs">{JSON.stringify(job.draft, null, 2)}</pre>}
          </div>
        </div>
      )}

      {tab === 'Question Bank' && (
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-4">
            <input
              aria-label={bankVersion ? 'Search questions' : 'Search paper titles'}
              placeholder={bankVersion ? 'Search question text...' : 'Search paper titles or categories...'}
              className={input + ' sm:col-span-2'}
              value={bankSearch}
              onChange={(e) => setBankSearch(e.target.value)}
            />
            {!bankVersion && (
              <>
                <select className={input} value={bankKind} onChange={(e) => setBankKind(e.target.value)}>
                  <option value="">All Types (Mock & Quiz)</option>
                  <option value="mock">Mock Tests</option>
                  <option value="quiz">Quizzes</option>
                </select>
                <select className={input} value={bankState} onChange={(e) => setBankState(e.target.value)}>
                  <option value="">All States</option>
                  <option value="draft">Drafts</option>
                  <option value="published">Published</option>
                </select>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <button className={button} disabled={busy} onClick={() => work(() => listBank(bankVersion))}>Search / Refresh</button>
              {bankVersion && (
                <button className={secondaryBtn} disabled={busy} onClick={() => work(() => listBank())}>
                  ← Back to Papers
                </button>
              )}
              {bankNext !== null && (
                <button className={secondaryBtn} disabled={busy} onClick={() => work(() => listBank(bankVersion, bankNext))}>
                  Next Page
                </button>
              )}
            </div>
            {bankVersion && bankDraft && (
              <div className="flex flex-wrap gap-2">
                <button type="button" className={secondaryBtn} disabled={busy} onClick={addQuestionToBankDraft}>
                  <Plus size={14} /> Add Question
                </button>
                <button type="button" className={button} disabled={busy} onClick={() => work(() => saveBankDraft())}>
                  <Save size={14} /> Save Draft Changes
                </button>
                <button type="button" className={secondaryBtn} disabled={busy} onClick={() => loadDraftIntoEditor(bankDraft, 'Opened full paper editor.')}>
                  Open Full Paper Editor
                </button>
              </div>
            )}
          </div>

          {bankVersion && bankPaperTitle && (
            <div className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
              <strong>{bankPaperTitle}</strong> · Click any question below to open & edit it inline.
            </div>
          )}

          <div className="space-y-2">
            {bankItems.map((item, idx) => {
              if (!bankVersion) {
                return (
                  <article
                    key={item.id}
                    onClick={() => work(() => listBank(item.id, '', item.title))}
                    className="cursor-pointer rounded-xl border border-slate-200 bg-white p-3.5 hover:border-emerald-500 hover:shadow-sm transition"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-slate-900">{item.title}</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {item.kind.toUpperCase()} · {item.state} · {item.questionCount} questions · {item.free ? 'Free' : 'Paid'}
                          {item.metadata?.category ? ` · ${item.metadata.category}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2" onClick={(e) => e.stopPropagation()}>
                        <button className={secondaryBtn} disabled={busy} onClick={() => work(() => listBank(item.id, '', item.title))}>
                          Browse & Edit Questions
                        </button>
                        <button className={button} disabled={busy} onClick={() => work(() => loadVersion(item.id))}>
                          Full Review
                        </button>
                      </div>
                    </div>
                  </article>
                );
              }

              const liveQ = bankDraft?.questions?.find((q) => q.id === item.id) || item.question;
              const qIndex = bankDraft?.questions?.findIndex((q) => q.id === item.id) ?? idx;
              const isExpanded = expandedBankQId === item.id;

              return (
                <article key={item.id} className={`rounded-xl border transition ${isExpanded ? 'border-emerald-500 bg-emerald-50/20' : 'border-slate-200 bg-white hover:border-emerald-400'}`}>
                  <button
                    type="button"
                    onClick={() => work(() => openBankQuestion(item.id))}
                    className="w-full text-left p-3 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-bold text-slate-700">Q{(item.position ?? idx) + 1}</span>
                        <span className="text-xs text-slate-400">ID: {liveQ.id}</span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${liveQ.reviewStatus === 'approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                          {liveQ.reviewStatus || 'pending'}
                        </span>
                        <span className="text-[11px] text-slate-500">Ans: {liveQ.correctOptionId}</span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${EXPLANATION_TONE[(bankExplanationsVersion === bankVersion && bankExplanations[liveQ.id]?.status) || 'not_generated']}`}>
                          AI: {((bankExplanationsVersion === bankVersion && bankExplanations[liveQ.id]?.status) || 'not_generated').replace('_', ' ')}
                        </span>
                      </div>
                      <ExamContent text={liveQ.text} className="text-sm text-slate-800" />
                    </div>
                    <span className="shrink-0 text-xs font-medium text-emerald-800">
                      {isExpanded ? 'Close ▲' : 'Edit ▼'}
                    </span>
                  </button>

                  {isExpanded && bankDraft && (
                    <div className="border-t border-emerald-200 p-3">
                      <QuestionEditorPanel
                        question={liveQ}
                        index={qIndex}
                        sections={bankDraft.scheme?.sections || [{ id: liveQ.sectionId, title: liveQ.sectionId }]}
                        totalCount={bankDraft.questions.length}
                        busy={busy}
                        onChange={(changes) => editBankDraftQuestion(liveQ.id, changes)}
                        onDelete={() => {
                          const nextQs = bankDraft.questions.filter((q) => q.id !== liveQ.id);
                          setBankDraft({ ...bankDraft, expectedQuestions: nextQs.length, questions: nextQs });
                          setBankItems((prev) => prev.filter((x) => x.id !== liveQ.id));
                          setExpandedBankQId(null);
                        }}
                        onSaveDraft={() => work(() => saveBankDraft())}
                      />
                      <ExplanationPanel
                        key={`${bankVersion}-${liveQ.id}-${bankExplanations[liveQ.id]?.updatedAt || 'new'}`}
                        versionId={bankVersion}
                        questionId={liveQ.id}
                        entry={bankExplanationsVersion === bankVersion ? bankExplanations[liveQ.id] : null}
                        onRefresh={() => loadExplanationMap(bankVersion)}
                      />
                    </div>
                  )}
                </article>
              );
            })}
            {!bankItems.length && (
              <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
                No papers or questions loaded. Click &ldquo;Search / Refresh&rdquo; to browse the Question Bank.
              </p>
            )}
          </div>
        </div>
      )}

      {tab === 'Review drafts' && (
        <div className="space-y-4">
          {review && <div className="flex flex-wrap gap-2">
            {['Configuration','Questions','Preview and Publish'].map(label=>(
              <button className={editorTab===label?button:secondaryBtn} key={label} onClick={()=>setEditorTab(label)}>{label}</button>
            ))}
          </div>}

          {review && (
            <>
              <div className={editorTab==='Configuration'?'space-y-3 rounded-xl border border-slate-200 bg-white p-4':'hidden'}>
                <label className="block text-sm">Examination name
                  <input className={input+' mt-1'} value={review.title} onChange={event=>setReview({...review,title:event.target.value})} />
                </label>
                <div className="grid gap-2 sm:grid-cols-3">
                  <label className="text-sm">Type
                    <select className={input} value={review.kind} onChange={event=>setReview({...review,kind:event.target.value})}>
                      <option value="mock">Mock test</option><option value="quiz">Quiz</option>
                    </select>
                  </label>
                  <label className="text-sm">Expected question count
                    <input className={input} type="number" min="1" value={review.expectedQuestions ?? ''} onChange={event=>setReview({...review,expectedQuestions:event.target.valueAsNumber})} />
                  </label>
                  {['correct','incorrect'].map((field,index)=><label className="text-sm" key={field}>{index?'Negative marks':'Positive marks'}
                    <input className={input} type="number" step="any" min="0" value={review.scheme.default[field] ?? ''} onChange={event=>setReview({...review,scheme:{...review.scheme,default:{...review.scheme.default,[field]:event.target.valueAsNumber}}})} />
                  </label>)}
                  {['passingPercent','price'].map((field,index)=><label className="text-sm" key={field}>{index?'Price':'Passing percent'}
                    <input className={input} type="number" step="any" min="0" value={review.scheme.metadata?.[field] ?? ''} onChange={event=>updateMetadata(field,event.target.valueAsNumber)} />
                  </label>)}
                </div>
                <label className="block text-sm">Instructions
                  <textarea className={input} value={review.scheme.metadata?.instructions ?? ''} onChange={event=>updateMetadata('instructions',event.target.value)} />
                </label>
                <details>
                  <summary className="cursor-pointer text-sm">Section marking</summary>
                  {review.scheme.sections.filter(section=>!review.questions.some(q=>q.sectionId===section.id)).map(section=>(
                    <button key={section.id} className={secondaryBtn} onClick={()=>setReview({...review,scheme:{
                      ...review.scheme,sections:review.scheme.sections.filter(item=>item.id!==section.id)
                    }})}>Remove empty {section.title}</button>
                  ))}
                  <div className="grid gap-2 sm:grid-cols-3">
                    {review.scheme.sections.map((section, index, sections)=>{
                      const replace = values => setReview({...review,scheme:{...review.scheme,sections:values}});
                      const patch = values => replace(sections.map(item=>item.id===section.id?{...item,...values}:item));
                      const move = offset => {
                        const ordered=[...sections];
                        [ordered[index],ordered[index+offset]]=[ordered[index+offset],ordered[index]];
                        const rank=new Map(ordered.map((item,position)=>[item.id,position]));
                        const questions=[...review.questions].sort((a,b)=>
                          (rank.get(a.sectionId)??Infinity)-(rank.get(b.sectionId)??Infinity));
                        setReview({...review,questions,scheme:{...review.scheme,sections:ordered}});
                      };
                      const marks=section.marking||{};
                      const questions=review.questions.filter(q=>q.sectionId===section.id);
                      const total=questions.reduce((sum,q)=>sum+Number(q.marking?.correct??marks.correct??review.scheme.default.correct??0),0);
                      return <div className="space-y-2 rounded border p-2" key={section.id}>
                        <label className="block text-xs">Section name
                          <input className={input} value={section.title} onChange={event=>patch({title:event.target.value})} />
                        </label>
                        <span className="text-xs">{questions.length} questions · {Number.isFinite(total)?total:'—'} marks</span>
                        {['correct','incorrect'].map((field,i)=><label className="block text-xs" key={field}>{i?'Negative marks':'Positive marks'}
                          <input className={input} type="number" min="0" step="any" placeholder="Inherit" value={marks[field] ?? ''} onChange={event=>{
                            const marking={...marks};
                            if(event.target.value==='')delete marking[field];else marking[field]=event.target.valueAsNumber;
                            patch({marking});
                          }} />
                        </label>)}
                        <div className="flex flex-wrap gap-1">
                          <button className={secondaryBtn} disabled={index===0} onClick={()=>move(-1)}>Move up</button>
                          <button className={secondaryBtn} disabled={index===sections.length-1} onClick={()=>move(1)}>Move down</button>
                        </div>
                      </div>;
                    })}
                    <button className={secondaryBtn} disabled={review.scheme.sections.length>=100} onClick={()=>{
                      const sections=review.scheme.sections;
                      const number=Array.from({length:100},(_,i)=>i+1).find(n=>!sections.some(section=>section.id==='section-'+n));
                      if(number===undefined)return;
                      const section={id:'section-'+number,title:'Section '+number,marking:review.scheme.metadata?.sectionRules?.[number]||{}};
                      setReview({...review,scheme:{...review.scheme,sections:[...sections,section]}});
                    }}>Add section</button>
                  </div>
                </details>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <label className="text-xs font-medium text-slate-600">
                    Category
                    <input
                      className={input + ' mt-1'}
                      value={review.scheme?.metadata?.category || ''}
                      onChange={(e) => setReview((p) => ({ ...p, scheme: { ...p.scheme, metadata: { ...(p.scheme?.metadata || {}), category: e.target.value } } }))}
                    />
                  </label>
                  <label className="text-xs font-medium text-slate-600">
                    Sub-Category
                    <input className={input + ' mt-1'} value={review.scheme.metadata?.subCategory ?? review.scheme.metadata?.subject ?? ''}
                      onChange={event => updateMetadata('subCategory', event.target.value)} />
                  </label>
                  <label className="text-xs font-medium text-slate-600">
                    Duration (minutes)
                    <input
                      type="number"
                      min="1"
                      className={input + ' mt-1'}
                      value={Math.round((review.durationSeconds || 1800) / 60)}
                      onChange={(e) => setReview((p) => ({ ...p, durationSeconds: Math.max(60, (Number(e.target.value) || 30) * 60) }))}
                    />
                  </label>
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 pt-5">
                    <input type="checkbox" checked={!!review.free} onChange={(e) => setReview((p) => ({ ...p, free: e.target.checked }))} />
                    Free Paper
                  </label>
                </div>

              </div>

              {editorTab==='Preview and Publish'&&(()=>{
                const validation=validateExamDraft(review);
                return <div className="space-y-3 rounded border bg-white p-4">
                  <h2 className="text-lg font-semibold">{review.title || 'Untitled exam'}</h2>
                  <p>{review.questions.length} questions · {review.durationSeconds/60} min · +{review.scheme.default.correct ?? '—'} / −{review.scheme.default.incorrect ?? '—'} · {validation.images} images</p>
                  <p className="text-sm">{review.origin==='original'?'AI-assisted PDF':review.scheme.metadata?.sourceTrust==='google-sheet'?'Trusted Google Sheet':review.scheme.metadata?.sourceTrust==='structured-file'?'Trusted structured file':'Administrator-edited exam'}</p>
                  {validation.errors.length>0&&<ul className="list-disc pl-5 text-sm text-red-700">{validation.errors.map(error=><li key={error}>{error}</li>)}</ul>}
                  {[...new Set([...importErrors,...validation.warnings])].length>0&&<ul className="list-disc pl-5 text-sm text-amber-800">{[...new Set([...importErrors,...validation.warnings])].map(warning=><li key={warning}>{warning}</li>)}</ul>}
                  {review.origin==='original'&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={acceptTrusted} onChange={event=>setAcceptTrusted(event.target.checked)} />Accept this examination as trusted content</label>}
                  <div className="flex flex-wrap gap-2">
                    <button className={secondaryBtn} disabled={busy||validation.errors.length>0} onClick={()=>{
                      if(!window.confirm('Approve all questions and save the reviewed exam as a draft?'))return;
                      work(async()=>{
                        const approved=approveExamQuestions(review);
                        await saveExam(false,approved);
                        setStatus(approved.questions.length+' questions approved and saved in the draft.');
                      });
                    }}>Approve All Questions</button>
                    <button className={secondaryBtn} disabled={busy||validation.errors.length>0} onClick={()=>work(()=>saveExam())}>{version?'Save Changes':'Save Draft'}</button>
                    <button className={button} disabled={busy||validation.errors.length>0} onClick={()=>work(()=>saveExam(true))}>{version?'Publish Update':'Publish Exam'}</button>
                  </div>
                  <details><summary className="cursor-pointer text-sm">Preview questions</summary>
                    <ol className="list-decimal space-y-2 pl-5">{review.questions.map(q=><li key={q.id}><ExamContent text={q.text} sourceAsset={q.sourceAsset} loadCrop={loadCrop} />{q.options.map(o=><ExamContent key={o.id} text={o.text} sourceAsset={o.sourceAsset} loadCrop={loadCrop} />)}</li>)}</ol>
                  </details>
                </div>;
              })()}

              <div className={editorTab==='Questions'?'grid gap-4 lg:grid-cols-[290px_minmax(0,1fr)]':'hidden'}>
                <aside className="rounded-xl border border-slate-200 bg-white p-3 space-y-2 max-h-[760px] overflow-y-auto">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                    <span className="text-xs font-bold uppercase text-slate-600">Questions ({review.questions.length})</span>
                    <button
                      type="button"
                      className="text-xs font-semibold text-emerald-800 hover:underline inline-flex items-center gap-1"
                      onClick={() => {
                        const defaultSec = review.scheme?.sections?.[0]?.id || 'general';
                        const nextQ = {...makeBlankQuestion(defaultSec, review.questions.length + 1), id:crypto.randomUUID()};
                        setReview((prev) => ({ ...prev, expectedQuestions: prev.questions.length + 1, questions: [...prev.questions, nextQ] }));
                        setReviewIndex(review.questions.length);
                      }}
                    >
                      <Plus size={13} /> Add
                    </button>
                  </div>
                  <input aria-label="Search questions" className={input} placeholder="Search questions" value={questionSearch} onChange={event=>setQuestionSearch(event.target.value)} />
                  <select className={input} aria-label="Filter questions" value={questionFilter} onChange={event=>setQuestionFilter(event.target.value)}>
                    <option value="">All sections</option>
                    {review.scheme.sections.map(section=><option value={section.id} key={section.id}>{section.title}</option>)}
                  </select>
                  {review.questions.map((q, i) => (!questionFilter||q.sectionId===questionFilter)&&q.text.toLowerCase().includes(questionSearch.toLowerCase()) && (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setReviewIndex(i)}
                      className={`w-full text-left rounded-lg border p-2 text-xs transition ${
                        i === reviewIndex ? 'border-emerald-600 bg-emerald-50' : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between font-semibold mb-0.5">
                        <span>Q{i + 1} · {q.id}</span>
                        <span className={q.reviewStatus === 'approved' ? 'text-emerald-700' : 'text-amber-700'}>
                          {q.reviewStatus === 'approved' ? '✓' : '•'}
                        </span>
                      </div>
                      <p className="line-clamp-2 text-slate-600">{q.text}</p>
                    </button>
                  ))}
                </aside>

                <div>
                  {sourceUrl && review.sourceKey === 'source/' + job?.id && selected?.page && (
                    <a className="mb-2 inline-block text-sm text-emerald-800 underline" href={sourceUrl + '#page=' + selected.page}
                      target="_blank" rel="noopener noreferrer">Open source PDF page {selected.page}</a>
                  )}
                  {source && review.sourceKey === 'source/' + job?.id && selected?.pdfReview?.region && (
                    <PdfRegionPreview key={selected.id} file={source} region={selected.pdfReview.region} />
                  )}
                  {selected?.pdfReview?.suggestion && (
                    <p className="mb-2 rounded border border-amber-300 bg-amber-50 p-2 text-sm">
                      Gemini suggestion — {selected.pdfReview.suggestion}
                    </p>
                  )}
                  {selected&&<button className={secondaryBtn} onClick={()=>{
                    const duplicate={...selected,id:crypto.randomUUID()};
                    const questions=[...review.questions];
                    questions.splice(reviewIndex+1,0,duplicate);
                    setReview({...review,questions,expectedQuestions:questions.length});
                    setReviewIndex(reviewIndex+1);
                  }}>Duplicate question</button>}
                  {selected && (
                    <QuestionEditorPanel
                      question={selected}
                      index={reviewIndex}
                      sections={review.scheme?.sections || [{ id: selected.sectionId, title: selected.sectionId }]}
                      totalCount={review.questions.length}
                      busy={busy}
                      onChange={(changes) => editReviewQuestion(reviewIndex, 'sourceAsset' in changes ? {...changes,missingImportedImage:undefined}:changes)}
                      onMove={(dir) => {
                        const targetIdx = reviewIndex + dir;
                        if (targetIdx < 0 || targetIdx >= review.questions.length) return;
                        setReview((prev) => {
                          const arr = [...prev.questions];
                          [arr[reviewIndex], arr[targetIdx]] = [arr[targetIdx], arr[reviewIndex]];
                          return { ...prev, questions: arr };
                        });
                        setReviewIndex(targetIdx);
                      }}
                      onDelete={() => {
                        const nextQs = review.questions.filter((_, i) => i !== reviewIndex);
                        setReview((prev) => ({ ...prev, expectedQuestions: nextQs.length, questions: nextQs }));
                        setReviewIndex((idx) => Math.max(0, Math.min(idx, nextQs.length - 1)));
                      }}
                      onSaveDraft={() => work(async () => {
                        const payload = review;
                        const result = await request('draft', { data: payload });
                        setVersion(result.versionId);
                        setDraft(JSON.stringify(payload, null, 2));
                        setStatus('Reviewed version saved.');
                      })}
                    />
                  )}
                </div>
              </div>
            </>
          )}

          <details className="rounded-xl border border-slate-200 bg-white p-3">
            <summary className="cursor-pointer text-sm font-medium text-slate-700">Advanced: Raw Exam JSON</summary>
            <div className="mt-3 space-y-2">
              <textarea className={input + ' font-mono text-xs'} rows="12" value={draft} onChange={(e) => setDraft(e.target.value)} />
              <button className={button} disabled={busy || !draft} onClick={() => work(async () => {
                const parsed = JSON.parse(draft);
                const data = await request('draft', { data: parsed });
                setVersion(data.versionId);
                setReview(parsed);
                setStatus('Draft saved.');
              })}>
                Save Raw JSON Draft
              </button>
            </div>
          </details>
        </div>
      )}

      {tab === 'Test an attempt' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs font-medium">Type<select className={input + ' mt-1'} value={kind} onChange={(e) => setKind(e.target.value)}><option value="mock">Mock test</option><option value="quiz">Quiz</option></select></label>
            <label className="text-xs font-medium flex-1 min-w-[200px]">Paper ID<input className={input + ' mt-1'} value={paperId} onChange={(e) => setPaperId(e.target.value)} /></label>
            <button className={button} disabled={busy || !paperId} onClick={() => work(async () => { applyAttempt(await request('start', { data: { kind, paperId, attemptId: crypto.randomUUID() } })); })}>Start admin test attempt</button>
            <button className={secondaryBtn} disabled={busy} onClick={() => work(async () => { const id = localStorage.getItem(attemptKey); if (!id) throw Error('No admin test attempt on this device'); applyAttempt(await request('attempt', { id })); })}>Resume saved attempt</button>
          </div>
          {attempt && !attempt.submittedAt && (
            <>
              <p className="text-sm">Deadline {new Date(attempt.expiresAt).toLocaleTimeString()}</p>
              {attempt.questions.map((q) => (
                <fieldset key={q.id} className="space-y-1 rounded border p-3">
                  <legend className="px-1 font-semibold">Question {q.id}</legend>
                  <ExamContent text={q.passage} />
                  <ExamContent text={q.text} sourceAsset={q.sourceAsset} loadCrop={loadCrop} />
                  <p className="text-sm">Correct +{q.marking.correct} · Incorrect −{q.marking.incorrect} · Unanswered −{q.marking.unanswered}</p>
                  {q.options.map((o) => (
                    <label key={o.id} className="flex items-start gap-2">
                      <input type="radio" name={q.id} disabled={busy} checked={answers[q.id] === o.id} onChange={() => { setStatus(''); setAnswers({ ...answers, [q.id]: o.id }); }} />
                      <ExamContent text={o.text} sourceAsset={o.sourceAsset} loadCrop={loadCrop} />
                    </label>
                  ))}
                </fieldset>
              ))}
              <button className={secondaryBtn} disabled={busy} onClick={() => work(async () => { const data = await request('save', { id: attempt.id, data: { revision: attempt.revision, answers } }); setAttempt({ ...attempt, answers, revision: data.revision }); })}>Save answers</button>{' '}
              <button className={button} disabled={busy} onClick={() => work(submit)}>Submit</button>
            </>
          )}
          {attempt?.submittedAt && (
            <>
              <p className="text-lg font-semibold">Score {attempt.score.score} / {attempt.score.maxMarks}</p>
              <SectionMarks sections={attempt.score.sections} />
              <div className="flex gap-2">
                {['incorrect', 'correct', 'unanswered'].map((value) => (
                  <button key={value} className={reviewTab === value ? button : secondaryBtn} onClick={() => { setReviewTab(value); setActiveExplanation(null); }}>
                    {value}
                  </button>
                ))}
              </div>
              {attempt.questions.filter((q) => (answers[q.id] == null ? 'unanswered' : answers[q.id] === q.correctOptionId ? 'correct' : 'incorrect') === reviewTab).map((q) => (
                <article key={q.id} className="rounded border p-3">
                  <ExamContent text={q.text} sourceAsset={q.sourceAsset} loadCrop={loadCrop} />
                  <button className="mt-2 rounded border px-2 py-1 text-xs" aria-label="Show explanation" aria-expanded={activeExplanation === q.id} onClick={() => setActiveExplanation(activeExplanation === q.id ? null : q.id)}>
                    ⓘ Explanation
                  </button>
                  {activeExplanation === q.id && (
                    <div className="mt-2">
                      <AttemptExplanation key={attempt.id+q.id} attemptId={attempt.id} question={q} />
                    </div>
                  )}
                </article>
              ))}
            </>
          )}
        </div>
      )}
    </section>
  );
}
