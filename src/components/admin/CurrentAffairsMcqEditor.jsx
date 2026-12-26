import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, CheckCircle2, Code, Copy, Plus, Trash2, AlertCircle } from 'lucide-react';

const BLANK_QUESTION = () => ({
  question: '',
  options: ['Option A', 'Option B', 'Option C', 'Option D'],
  answer: 'Option A',
  explanation: ''
});

function parseQuestions(raw) {
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function validateQuestion(q) {
  if (!q || !String(q.question || '').trim()) return 'Question text is required';
  if (!Array.isArray(q.options) || q.options.length !== 4) return 'Exactly 4 options are required';
  const trimmed = q.options.map(o => String(o ?? '').trim());
  if (trimmed.some(o => !o)) return 'All 4 options must be non-empty';
  if (new Set(trimmed).size !== 4) return 'All 4 options must be distinct';
  if (!trimmed.includes(String(q.answer ?? '').trim())) return 'Select the correct answer';
  return '';
}

export default function CurrentAffairsMcqEditor({ value = '[]', onChange }) {
  const [jsonMode, setJsonMode] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const questions = useMemo(() => parseQuestions(value), [value]);

  const commit = (nextList) => {
    onChange(JSON.stringify(nextList, null, 2));
  };

  const addQuestion = () => {
    const next = [...questions, BLANK_QUESTION()];
    commit(next);
    setActiveIndex(next.length - 1);
    setJsonMode(false);
  };

  const updateQuestion = (idx, patch) => {
    const next = questions.map((q, i) => (i === idx ? { ...q, ...patch } : q));
    commit(next);
  };

  const updateOption = (qIdx, optIdx, text) => {
    const q = questions[qIdx];
    const oldVal = q.options?.[optIdx] ?? '';
    const nextOptions = (q.options || ['', '', '', '']).map((o, j) => (j === optIdx ? text : o));
    const nextAnswer = q.answer === oldVal ? text : q.answer;
    updateQuestion(qIdx, { options: nextOptions, answer: nextAnswer });
  };

  const moveQuestion = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= questions.length) return;
    const next = [...questions];
    [next[idx], next[target]] = [next[target], next[idx]];
    commit(next);
    setActiveIndex(target);
  };

  const duplicateQuestion = (idx) => {
    const copy = JSON.parse(JSON.stringify(questions[idx]));
    const next = [...questions.slice(0, idx + 1), copy, ...questions.slice(idx + 1)];
    commit(next);
    setActiveIndex(idx + 1);
  };

  const removeQuestion = (idx) => {
    const next = questions.filter((_, i) => i !== idx);
    commit(next);
    setActiveIndex(Math.max(0, Math.min(activeIndex, next.length - 1)));
  };

  const safeIdx = Math.min(activeIndex, Math.max(0, questions.length - 1));
  const current = questions[safeIdx];
  const invalidCount = questions.filter(q => validateQuestion(q)).length;

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <strong className="text-sm text-slate-900">Practice MCQs ({questions.length})</strong>
          {questions.length > 0 && (
            invalidCount > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                <AlertCircle size={12} /> {invalidCount} need attention
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">
                <CheckCircle2 size={12} /> All valid
              </span>
            )
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setJsonMode(v => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <Code size={13} /> {jsonMode ? 'Visual Editor' : 'JSON Mode'}
          </button>
          <button
            type="button"
            onClick={addQuestion}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
          >
            <Plus size={14} /> Add Question
          </button>
        </div>
      </div>

      {jsonMode ? (
        <textarea
          rows={10}
          className="w-full rounded-lg border border-slate-300 bg-white p-2.5 font-mono text-xs"
          value={value || '[]'}
          onChange={e => onChange(e.target.value)}
        />
      ) : questions.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
          No practice MCQs added yet. Click <strong>+ Add Question</strong> to create ExamEngineX-style MCQs.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            {questions.map((q, i) => {
              const err = validateQuestion(q);
              const active = i === safeIdx;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => setActiveIndex(i)}
                  className={
                    'rounded-lg border px-2.5 py-1 text-xs font-semibold transition ' +
                    (active
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : err
                        ? 'border-amber-300 bg-amber-50 text-amber-800'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100')
                  }
                >
                  Q{i + 1}
                </button>
              );
            })}
          </div>

          {current && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <span className="text-sm font-bold text-slate-800">Question #{safeIdx + 1}</span>
                <div className="flex items-center gap-1">
                  <button type="button" title="Move Up" disabled={safeIdx === 0} onClick={() => moveQuestion(safeIdx, -1)} className="rounded border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40"><ArrowUp size={14} /></button>
                  <button type="button" title="Move Down" disabled={safeIdx === questions.length - 1} onClick={() => moveQuestion(safeIdx, 1)} className="rounded border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40"><ArrowDown size={14} /></button>
                  <button type="button" title="Duplicate" onClick={() => duplicateQuestion(safeIdx)} className="rounded border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"><Copy size={14} /></button>
                  <button type="button" title="Delete Question" onClick={() => removeQuestion(safeIdx)} className="rounded border border-red-200 p-1.5 text-red-600 hover:bg-red-50"><Trash2 size={14} /></button>
                </div>
              </div>

              {validateQuestion(current) && (
                <p className="text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                  {validateQuestion(current)}
                </p>
              )}

              <label className="block text-xs font-semibold text-slate-700">
                Question Text
                <textarea
                  rows={3}
                  className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm font-normal"
                  placeholder="Enter question text..."
                  value={current.question || ''}
                  onChange={e => updateQuestion(safeIdx, { question: e.target.value })}
                />
              </label>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">Options (select the correct answer)</div>
                {(current.options || ['', '', '', '']).map((opt, optIdx) => {
                  const isCorrect = current.answer === opt && String(opt).trim() !== '';
                  return (
                    <div key={optIdx} className={'flex items-center gap-2 rounded-lg border p-2 ' + (isCorrect ? 'border-emerald-500 bg-emerald-50/50' : 'border-slate-200 bg-white')}>
                      <input
                        type="radio"
                        name={`cax-mcq-ans-${safeIdx}`}
                        checked={current.answer === opt}
                        onChange={() => updateQuestion(safeIdx, { answer: opt })}
                        aria-label={`Mark option ${String.fromCharCode(65 + optIdx)} as correct`}
                      />
                      <span className="w-5 text-xs font-bold text-slate-500">{String.fromCharCode(65 + optIdx)}.</span>
                      <input
                        type="text"
                        className="min-w-0 flex-1 rounded border border-slate-300 px-2.5 py-1.5 text-sm"
                        placeholder={`Option ${String.fromCharCode(65 + optIdx)}`}
                        value={opt}
                        onChange={e => updateOption(safeIdx, optIdx, e.target.value)}
                      />
                      {isCorrect && <span className="text-[11px] font-semibold text-emerald-700">Correct</span>}
                    </div>
                  );
                })}
              </div>

              <label className="block text-xs font-semibold text-slate-700">
                Explanation
                <textarea
                  rows={2}
                  className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm font-normal"
                  placeholder="Explain why the answer is correct..."
                  value={current.explanation || ''}
                  onChange={e => updateQuestion(safeIdx, { explanation: e.target.value })}
                />
              </label>
            </div>
          )}
        </>
      )}
    </div>
  );
}
