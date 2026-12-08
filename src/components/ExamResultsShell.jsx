import { useMemo, useState, useRef, useCallback, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle, Info, Loader2, Printer, RotateCcw, Search, Sparkles, XCircle } from 'lucide-react';
import ExamContent from './ExamContent';
import ExplanationOffersDialog from './ExplanationOffersDialog';
import { fetchExplanation, fetchResultCrop, requestExplanation } from '../services/examEngineService';

const POLL_MS = 2500;
const MAX_POLLS = 80;

export default function ExamResultsShell({
  kind = 'mock',
  paperName,
  results,
  questions,
  config,
  attemptId = null
}) {
  const navigate = useNavigate();
  const [reviewTab, setReviewTab] = useState('all');
  const [explanationOffer,setExplanationOffer]=useState(null);
  const [searchFilter, setSearchFilter] = useState('');
  const [expandedExplanations, setExpandedExplanations] = useState({});
  const [showAllExplanations, setShowAllExplanations] = useState(false);
  const [explanations, setExplanations] = useState({});
  const timers = useRef({});
  const polls = useRef({});
  const crops=useMemo(()=>new Map(),[attemptId]);
  const loadCrop=useCallback(asset=>{
    if(!crops.has(asset))crops.set(asset,fetchResultCrop(attemptId,asset).catch(error=>{
      crops.delete(asset);
      throw error;
    }));
    return crops.get(asset);
  },[attemptId,crops]);

  const isQuiz = kind === 'quiz';
  const backPath = isQuiz ? '/quizzes' : '/mock-tests';
  const retakePath = isQuiz ? `/quiz/${encodeURIComponent(paperName || '')}` : `/mock-test/${encodeURIComponent(paperName || '')}`;

  const grade = results.serverScore;
  const maxTotal = grade.maxMarks;
  const obtainedScore = grade.score.toFixed(2);

  const counts = {
    correct: grade.correct,
    incorrect: grade.incorrect,
    unanswered: grade.unanswered,
    all: results.totalQuestions
  };
  const total = results.totalQuestions;
  const percent = (n) => (total ? (100 * n) / total : 0);
  const green = percent(counts.correct);
  const red = green + percent(counts.incorrect);

  useEffect(() => () => {
    Object.values(timers.current).forEach(clearTimeout);
    Object.values(polls.current).forEach(clearTimeout);
  }, []);

  const keyOf = useCallback((question, idx) => question?.id || `idx-${idx}`, []);

  const updateExplanation = useCallback((key, patch) => {
    setExplanations((prev) => ({ ...prev, [key]: { ...(prev[key] || {}), ...patch } }));
  }, []);

  const handleExplanationError = useCallback((key,error)=>{
    if(error?.code==='EXPLANATION_ALLOWANCE_EXHAUSTED'&&error.paperId&&['mock','quiz'].includes(error.kind)){
      const count=Number(error.freeAllowance);
      const allowance=Number.isSafeInteger(count)&&count>0
        ? 'You have used your '+count+' free '+(count===1?'explanation':'explanations')+' for this account.'
        : 'Your account has no free explanations remaining.';
      const message='Your access does not include this explanation. '+allowance;
      const offer={kind:error.kind,paperId:error.paperId,message};
      updateExplanation(key,{status:'quota_exhausted',failure:message,offer});
      setExplanationOffer(offer);
    }else if(error?.status===401||error?.status===403||error?.status===409){
      updateExplanation(key,{status:'unauthorized',failure:error.status===401?'Sign in to view explanations.':
        error.status===409?'Submit the paper before requesting explanations.':'Your access does not include this explanation.'});
    }else{
      updateExplanation(key,{status:'failed',failure:error?.message||'Unable to load explanation'});
    }
  },[updateExplanation]);

  const stopPolling = useCallback((key) => {
    if (polls.current[key]) {
      clearTimeout(polls.current[key]);
      delete polls.current[key];
    }
  }, []);

  const pollExplanation = useCallback((key, question) => {
    if (!attemptId) return;
    stopPolling(key);
    const poll = async (count = 0) => {
      if (count >= MAX_POLLS) {
        updateExplanation(key, { status: 'failed', failure: 'Generation is taking longer than expected. Please retry.' });
        return;
      }
      try {
        const data = await fetchExplanation(attemptId, question.id, 'en');
        if (data.status === 'ready') {
          updateExplanation(key, { status: 'ready', text: data.explanation, failure: null });
          return;
        }
        if (data.status === 'generating') {
          updateExplanation(key, { status: 'generating' });
          polls.current[key] = setTimeout(() => poll(count + 1), Math.max(1200, Math.min(POLL_MS, Number(data.retryAfterMs) || POLL_MS)));
          return;
        }
        updateExplanation(key, { status: data.status || 'failed', failure: data.error || null, reviewReported:data.reviewReported });
      } catch (error) {
        handleExplanationError(key,error);
      }
    };
    polls.current[key] = setTimeout(() => poll(0), POLL_MS);
  }, [attemptId, stopPolling, updateExplanation,handleExplanationError]);

  const generateExplanation = useCallback(async (key, question) => {
    if (!attemptId) {
      updateExplanation(key, { status: 'unavailable', failure: 'Explanations are available for attempts taken after the update.' });
      return;
    }
    if (!question?.id || typeof question.id !== 'string') {
      updateExplanation(key, { status: 'unavailable', failure: 'This question cannot be identified for explanation.' });
      return;
    }
    stopPolling(key);
    updateExplanation(key, { status: 'generating', failure: null });
    try {
      const data = await requestExplanation(attemptId, question.id, 'en');
      if (data.status === 'ready' && data.explanation) {
        updateExplanation(key, { status: 'ready', text: data.explanation, failure: null });
      } else if (data.status === 'needs_review') {
        updateExplanation(key, { status: 'needs_review', failure: data.error || null, reviewReported:data.reviewReported });
      } else if (data.status === 'outdated') {
        updateExplanation(key, { status: 'outdated', failure: null });
      } else if (data.status === 'failed') {
        updateExplanation(key, { status: 'failed', failure: data.error || null });
      } else {
        updateExplanation(key, { status: 'generating' });
        pollExplanation(key, question);
      }
    } catch (error) {
      handleExplanationError(key,error);
    }
  }, [attemptId, pollExplanation, stopPolling, updateExplanation,handleExplanationError]);

  const reviewQuestions = useMemo(() => {
    const qLower = searchFilter.trim().toLowerCase();
    return questions
      .map((question, idx) => {
        const userAns = results.answers[idx];
        const status = userAns == null ? 'unanswered' : userAns === question.correct ? 'correct' : 'incorrect';
        return { question, idx, status };
      })
      .filter(({ question, status }) => {
        if (reviewTab !== 'all' && status !== reviewTab) return false;
        if (!qLower) return true;
        return [question.text,question.passage,...Object.values(question.options||{})].join(' ').toLowerCase().includes(qLower);
      });
  }, [questions, results.answers, reviewTab, searchFilter]);

  const toggleExplanation = (idx) => {
    const question = questions[idx];
    const key = keyOf(question, idx);
    if(!expandedExplanations[idx]&&explanations[key]?.offer)setExplanationOffer(explanations[key].offer);
    if (!expandedExplanations[idx] && attemptId && question?.id && !explanations[key]?.status) {
      void generateExplanation(key, question);
    }
    setExpandedExplanations((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const toggleAllExplanations = () => {
    const next = !showAllExplanations;
    setShowAllExplanations(next);
    const map = {};
    if (next) {
      // Expansion only. No explanation is generated by "Show All".
      questions.forEach((_, idx) => { map[idx] = true; });
    }
    setExpandedExplanations(map);
  };

  const handleRetake = () => {
    const prefix = isQuiz ? 'quiz' : 'exam';
    localStorage.removeItem(`examenginex_${prefix}_progress_${paperName}`);
    navigate(retakePath);
  };

  const timeFormatted = isQuiz
    ? `${Math.floor((results.timeTaken || 0) / 60)}m ${(results.timeTaken || 0) % 60}s`
    : `${results.timeTaken || 0} min`;

  const renderExplanation = (question, idx) => {
    const key = keyOf(question, idx);
    const state = explanations[key] || {};
    const status = state.status || 'not_generated';
    const text = state.text || '';

    if (status === 'ready' && text) {
      return (
        <div className="space-y-2">
          <ExamContent text={text} />
        </div>
      );
    }

    if (status === 'generating') {
      return (
        <p className="flex items-center gap-2 text-slate-500">
          <Loader2 size={14} className="animate-spin" /> Preparing explanation for the first time. This may take a few seconds.
        </p>
      );
    }

    if (status === 'needs_review') {
      return (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-amber-900">
          <p className="font-semibold flex items-center gap-1"><AlertCircle size={14} /> Needs review</p>
          <p className="mt-1">This question has a content or answer-key flag, so no explanation will be generated. An admin must review it.</p>
          {state.reviewReported && <p className="mt-1 font-medium">Sent to Notice &amp; Feedback for admin review.</p>}
          {state.reviewReported===false && <button type="button" onClick={()=>generateExplanation(key,question)}
            className="mt-2 font-semibold underline">Retry admin notification</button>}
        </div>
      );
    }

    if (status === 'outdated') {
      return (
        <div className="space-y-2">
          <p className="text-slate-500">The question was edited after its explanation was created.</p>
          <button
            type="button"
            onClick={() => generateExplanation(key, question)}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Sparkles size={13} /> Regenerate explanation
          </button>
        </div>
      );
    }

    if (status === 'failed') {
      return (
        <div className="space-y-2">
          <p className="text-rose-700">{state.failure || 'Explanation generation failed.'}</p>
          <button
            type="button"
            onClick={() => generateExplanation(key, question)}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <RotateCcw size={13} /> Retry
          </button>
        </div>
      );
    }

    if(status==='quota_exhausted'){
      return <div className="space-y-2">
        <p>{state.failure}</p>
        <button type="button" onClick={()=>setExplanationOffer(state.offer)}
          className="rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white">View smart plan suggestions</button>
        <button type="button" onClick={()=>generateExplanation(key,question)}
          className="ml-2 font-semibold text-emerald-800 underline">Check access again</button>
      </div>;
    }

    if (status === 'unauthorized' || status === 'unavailable') {
      return <p className="text-slate-500">{state.failure || 'Explanation is not available for this attempt.'}</p>;
    }

    return (
      <div className="space-y-2">
        <p className="text-slate-500 italic">No explanation has been generated for this question yet.</p>
        <button
          type="button"
          disabled={!attemptId}
          onClick={() => generateExplanation(key, question)}
          className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Sparkles size={13} /> {attemptId ? 'Generate explanation' : 'Not available for this attempt'}
        </button>
      </div>
    );
  };

  return (
    <div className="py-4 md:py-6 max-w-6xl mx-auto px-3 space-y-5">
      <div className="text-center">
        <h1 className="text-lg md:text-2xl font-bold text-slate-900 mb-1 break-words">{results.paperTitle || paperName}</h1>
        <p className="text-xs text-slate-500">Detailed {isQuiz ? 'Quiz' : 'Mock Test'} Performance & Answer Review</p>
      </div>

      {/* Score Banner */}
      <div className={`rounded-2xl p-4 md:p-5 border ${isQuiz ? 'bg-gradient-to-r from-purple-50 to-pink-50 border-purple-200' : 'bg-gradient-to-r from-emerald-50 to-blue-50 border-emerald-200'}`}>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-center">
          <div className="rounded-xl bg-white/80 p-3">
            <div className="text-xl font-bold text-slate-900">{obtainedScore}</div>
            <div className="text-[11px] text-slate-500">Score / {maxTotal}</div>
          </div>
          <div className="rounded-xl bg-white/80 p-3">
            <div className="text-xl font-bold text-emerald-600">{counts.correct}</div>
            <div className="text-[11px] text-slate-500">Correct</div>
          </div>
          <div className="rounded-xl bg-white/80 p-3">
            <div className="text-xl font-bold text-rose-600">{counts.incorrect}</div>
            <div className="text-[11px] text-slate-500">Incorrect</div>
          </div>
          <div className="rounded-xl bg-white/80 p-3">
            <div className="text-xl font-bold text-amber-600">{counts.unanswered}</div>
            <div className="text-[11px] text-slate-500">Unanswered</div>
          </div>
          <div className="col-span-2 md:col-span-1 rounded-xl bg-white/80 p-3">
            <div className="text-xl font-bold text-blue-600">{timeFormatted}</div>
            <div className="text-[11px] text-slate-500">Time Taken</div>
          </div>
        </div>
      </div>

      {/* Visual Breakdown */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 grid md:grid-cols-2 gap-5 items-center shadow-sm">
        <div>
          <h2 className="font-bold text-slate-900 mb-3">Performance Analysis</h2>
          <div
            role="img"
            aria-label={`Correct ${counts.correct}, incorrect ${counts.incorrect}, unanswered ${counts.unanswered}`}
            className="w-40 h-40 rounded-full mx-auto shadow-inner"
            style={{
              background: total
                ? `conic-gradient(#16a34a 0% ${green}%, #dc2626 ${green}% ${red}%, #9ca3af ${red}% 100%)`
                : '#9ca3af'
            }}
          />
          <div className="mt-4 space-y-2">
            {[
              ['correct', '#16a34a'],
              ['incorrect', '#dc2626'],
              ['unanswered', '#9ca3af']
            ].map(([key, color]) => (
              <div key={key} className="flex items-center gap-2 text-sm">
                <span className="w-3 h-3 rounded-full" style={{ background: color }} />
                <span className="capitalize flex-1 text-slate-700">{key}</span>
                <strong className="text-slate-900">{counts[key]} ({percent(counts[key]).toFixed(1)}%)</strong>
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {[
            ['Total Questions', total],
            ['Attempted', results.answeredCount],
            ['Total Marks', maxTotal],
            ['Marks Obtained', obtainedScore],
            ['Negative Marks', grade.deductions.toFixed(2)],
            ['Accuracy', (results.answeredCount ? (100 * counts.correct) / results.answeredCount : 0).toFixed(1) + '%'],
            ['Score %', (maxTotal ? (100 * Number(obtainedScore)) / maxTotal : 0).toFixed(1) + '%'],
            ['Duration', (config?.Duration || (isQuiz ? 30 : 90)) + ' min']
          ].map(([label, value]) => (
            <div key={label} className="bg-slate-50 border border-slate-100 rounded-xl p-3 text-center">
              <div className="font-bold text-lg text-slate-900">{value}</div>
              <div className="text-xs text-slate-500">{label}</div>
            </div>
          ))}
        </div>
      </section>

      {grade.sections.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="mb-3 font-bold text-slate-900">Section Marks</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead><tr>
                {['Section', 'Correct', 'Incorrect', 'Unanswered', 'Net marks'].map(label => (
                  <th key={label} scope="col" className="p-2">{label}</th>
                ))}
              </tr></thead>
              <tbody>{grade.sections.map(section => (
                <tr key={section.id} className="border-t border-slate-100">
                  <th scope="row" className="p-2 font-medium">{section.title}</th>
                  <td className="p-2">{section.correct}</td>
                  <td className="p-2">{section.incorrect}</td>
                  <td className="p-2">{section.unanswered}</td>
                  <td className="p-2">{section.netMarks} / {section.maxMarks}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      )}

      {/* Detailed Analysis Header & Controls */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base md:text-lg font-bold text-slate-900">Detailed Question Review</h2>
          <button
            type="button"
            onClick={toggleAllExplanations}
            title="Expands cached explanations only. It never generates explanations."
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Info size={14} /> {showAllExplanations ? 'Hide All Explanations' : 'Show All Explanations'}
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="grid grid-cols-4 gap-1.5 flex-1" role="group" aria-label="Filter question review">
            {['incorrect', 'correct', 'unanswered', 'all'].map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={reviewTab === key}
                onClick={() => setReviewTab(key)}
                className={`rounded-xl border px-2 py-2 text-xs sm:text-sm font-semibold capitalize transition ${
                  reviewTab === key ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {key} ({counts[key]})
              </button>
            ))}
          </div>

          <div className="relative sm:w-64">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder="Filter questions..."
              className="w-full pl-8 pr-3 py-2 text-xs border border-slate-300 rounded-xl bg-white"
            />
          </div>
        </div>
      </div>

      {/* Review List */}
      <div className="space-y-3">
        {!reviewQuestions.length && (
          <p className="text-center text-slate-500 py-8 bg-white rounded-2xl border border-slate-200">
            No {reviewTab === 'all' ? '' : reviewTab} questions match your filter.
          </p>
        )}

        {reviewQuestions.map(({ question, idx }) => {
          const userAnswer = results.answers[idx];
          const isCorrect = userAnswer === question.correct;
          const isAnswered = userAnswer != null;
          const isExpOpen = !!expandedExplanations[idx];

          let statusClass;
          let statusIcon;
          let statusText;
          if (!isAnswered) {
            statusClass = 'border-amber-400 bg-amber-50/40';
            statusIcon = <AlertCircle size={14} className="text-amber-600" />;
            statusText = 'Not Answered';
          } else if (isCorrect) {
            statusClass = 'border-emerald-500 bg-emerald-50/40';
            statusIcon = <CheckCircle size={14} className="text-emerald-600" />;
            statusText = 'Correct';
          } else {
            statusClass = 'border-rose-500 bg-rose-50/40';
            statusIcon = <XCircle size={14} className="text-rose-600" />;
            statusText = 'Incorrect';
          }

          return (
            <article key={idx} className={`border-l-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm ${statusClass}`}>
              <div className="flex justify-between items-start mb-2">
                <h3 className="font-bold text-sm text-slate-900">Question {idx + 1}</h3>
                <span className={`flex items-center gap-1 text-xs font-semibold ${!isAnswered ? 'text-amber-700' : isCorrect ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {statusIcon} {statusText}
                </span>
              </div>

              <div className="text-slate-800 text-sm mb-3">
                {question.passage&&<div className="mb-3 rounded-lg bg-slate-100 p-3">
                  {question.passageTitle&&<p className="mb-1 font-semibold">{question.passageTitle}</p>}
                  <ExamContent text={question.passage} />
                </div>}
                <ExamContent text={question.text} sourceAsset={question.image} loadCrop={attemptId?loadCrop:undefined} />
              </div>

              <div className="space-y-1.5 text-sm">
                {Object.entries(question.options||{}).map(([opt,optText]) => {
                  const optionImage=question.optionAssets?.[opt];
                  if (!optText && !optionImage) return null;
                  let optClass = 'border-slate-200 bg-slate-50/60';
                  if (opt === question.correct) optClass = 'border-emerald-300 bg-emerald-100/70 text-emerald-900 font-medium';
                  else if (isAnswered && opt === userAnswer) optClass = 'border-rose-300 bg-rose-100/70 text-rose-900';

                  return (
                    <div key={opt} className={`p-2 rounded-lg border flex items-start gap-2 text-xs md:text-sm ${optClass}`}>
                      <strong className="shrink-0">{opt})</strong>
                      <div className="flex-1 min-w-0">
                        <ExamContent text={optText} sourceAsset={optionImage} loadCrop={attemptId?loadCrop:undefined} />
                      </div>
                      {opt === question.correct && <span className="text-emerald-700 font-bold shrink-0">Correct answer</span>}
                      {isAnswered && opt === userAnswer && opt !== question.correct && <span className="text-slate-700 text-xs font-semibold shrink-0">Your answer</span>}
                    </div>
                  );
                })}
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <p className="text-xs text-slate-600">
                  Your answer: <strong>{userAnswer ?? 'Not answered'}</strong> · Correct answer: <strong className="text-emerald-700">{question.correct || 'Unavailable'}</strong>
                </p>
                <button
                  type="button"
                  aria-expanded={isExpOpen}
                  onClick={() => toggleExplanation(idx)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    isExpOpen ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <Info size={13} /> {isExpOpen ? 'Hide Explanation' : 'Explanation'}
                </button>
              </div>

              {isExpOpen && (
                <div className="mt-2.5 p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs md:text-sm text-slate-700">
                  <p className="font-bold text-slate-900 mb-1">Explanation</p>
                  {renderExplanation(question, idx)}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {explanationOffer&&<ExplanationOffersDialog quota={explanationOffer} paperTitle={results.paperTitle||paperName} onClose={()=>setExplanationOffer(null)}/>}

      {/* Action Buttons */}
      <div className="flex flex-wrap gap-3 justify-center pt-4">
        <button
          type="button"
          onClick={handleRetake}
          className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-semibold flex items-center gap-1.5"
        >
          <RotateCcw size={14} /> Retake {isQuiz ? 'Quiz' : 'Test'}
        </button>
        <Link
          to={backPath}
          className={`px-5 py-2.5 text-white rounded-xl text-sm font-semibold ${isQuiz ? 'bg-purple-600 hover:bg-purple-700' : 'bg-emerald-600 hover:bg-emerald-700'}`}
        >
          Browse More {isQuiz ? 'Quizzes' : 'Mock Tests'}
        </Link>
        <button
          type="button"
          onClick={() => window.print()}
          className="px-5 py-2.5 bg-slate-600 hover:bg-slate-700 text-white rounded-xl text-sm font-semibold flex items-center gap-1.5"
        >
          <Printer size={14} /> Print
        </button>
      </div>
    </div>
  );
}
