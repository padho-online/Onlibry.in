import { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eraser,
  Flag,
  Grid,
  Languages,
  Send,
  Type,
  X
} from 'lucide-react';
import ExamContent from './ExamContent';
import { formatDuration } from '../utils/examTimer';

const THEMES = {
  mock: {
    accent: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    optionSelected: 'border-emerald-600 bg-emerald-50 ring-1 ring-emerald-500 dark:border-emerald-500 dark:bg-emerald-950/60',
    optionHover: 'hover:border-emerald-400 dark:hover:border-emerald-500',
    progress: 'bg-emerald-500',
    timerNormal: 'bg-emerald-700 text-white'
  },
  quiz: {
    accent: 'bg-purple-600 hover:bg-purple-700 text-white',
    optionSelected: 'border-purple-600 bg-purple-50 ring-1 ring-purple-500 dark:border-purple-500 dark:bg-purple-950/60',
    optionHover: 'hover:border-purple-400 dark:hover:border-purple-500',
    progress: 'bg-purple-500',
    timerNormal: 'bg-purple-700 text-white'
  }
};

const OPTION_KEYS = ['A', 'B', 'C', 'D'];

export default function ExamPlayerShell({
  kind = 'mock',
  displayName,
  questions,
  config,
  currentQuestion,
  answers,
  markedQuestions,
  timeLeft,
  onSelectOption,
  onClearOption,
  onToggleMark,
  onGotoQuestion,
  onPrev,
  onNext,
  onRequestSubmit,
  showSubmitModal,
  onCancelSubmit,
  onConfirmSubmit
}) {
  const theme = THEMES[kind] || THEMES.mock;
  const [paletteFilter, setPaletteFilter] = useState('all'); // all | answered | unanswered | marked
  const [mobilePaletteOpen, setMobilePaletteOpen] = useState(false);
  const [fontSize, setFontSize] = useState('base'); // sm | base | lg
  const [lang, setLang] = useState('en');

  const totalQuestions = questions.length;
  const currentQ = questions[currentQuestion] || {};
  const answeredCount = Object.keys(answers).filter((k) => answers[k] != null).length;
  const markedCount = Object.keys(markedQuestions).filter((k) => markedQuestions[k]).length;
  const progressPercent = totalQuestions > 0 ? (answeredCount / totalQuestions) * 100 : 0;

  const positiveMark = config?.PositiveMark ?? 1;
  const negativeMark = config?.NegativeMark ?? 0;

  const hasHindi = Boolean(currentQ?.translations?.hi?.text);
  const activeText = lang === 'hi' && currentQ?.translations?.hi?.text ? currentQ.translations.hi.text : currentQ?.text;
  const activePassage = lang === 'hi' && currentQ?.translations?.hi?.passage ? currentQ.translations.hi.passage : currentQ?.passage;

  const optionList = useMemo(() => {
    if (Array.isArray(currentQ?.options)) {
      return currentQ.options.map((o, idx) => ({
        key: o.id,
        label: OPTION_KEYS[idx] || o.id,
        text: (lang === 'hi' && currentQ?.translations?.hi?.options?.find((h) => h.id === o.id)?.text) || o.text,
        sourceAsset: o.sourceAsset
      }));
    }
    return OPTION_KEYS
      .filter((k) => currentQ?.options?.[k] !== undefined && String(currentQ.options[k]).trim() !== '')
      .map((k) => ({ key: k, label: k, text: currentQ.options[k], sourceAsset: null }));
  }, [currentQ, lang]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (showSubmitModal) return;
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        onNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onPrev();
      } else {
        const idx = ['1', '2', '3', '4'].indexOf(e.key);
        const letterIdx = ['a', 'b', 'c', 'd'].indexOf(e.key.toLowerCase());
        const pick = idx >= 0 ? idx : letterIdx;
        if (pick >= 0 && optionList[pick]) {
          onSelectOption(optionList[pick].key);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showSubmitModal, onNext, onPrev, onSelectOption, optionList]);

  const paletteIndices = useMemo(() => {
    return questions
      .map((_, idx) => idx)
      .filter((idx) => {
        if (paletteFilter === 'answered') return answers[idx] != null;
        if (paletteFilter === 'unanswered') return answers[idx] == null;
        if (paletteFilter === 'marked') return !!markedQuestions[idx];
        return true;
      });
  }, [questions, paletteFilter, answers, markedQuestions]);

  const timerClass =
    timeLeft <= 60
      ? 'bg-red-600 text-white animate-pulse'
      : timeLeft <= 300
        ? 'bg-amber-500 text-white'
        : theme.timerNormal;

  const textSizeClass = fontSize === 'lg' ? 'text-base md:text-lg' : fontSize === 'sm' ? 'text-xs md:text-sm' : 'text-sm md:text-base';

  const paletteBody = (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-1.5 text-center text-[11px]">
        <div className="rounded-lg bg-emerald-50 p-1.5 font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">{answeredCount} Answered</div>
        <div className="rounded-lg bg-amber-50 p-1.5 font-semibold text-amber-700 dark:bg-amber-950 dark:text-amber-300">{markedCount} Marked</div>
        <div className="rounded-lg bg-slate-100 p-1.5 font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">{totalQuestions - answeredCount} Left</div>
      </div>

      <div className="h-2 bg-slate-200 rounded-full overflow-hidden dark:bg-slate-800">
        <div className={`h-full transition-all ${theme.progress}`} style={{ width: `${progressPercent}%` }} />
      </div>

      <div className="grid grid-cols-4 gap-1 text-[10px]">
        {[
          ['all', 'All'],
          ['answered', 'Ans'],
          ['unanswered', 'Left'],
          ['marked', 'Mark']
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setPaletteFilter(key)}
            className={`rounded-md py-1 font-semibold ${paletteFilter === key ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-5 gap-1.5 max-h-[45vh] overflow-y-auto pr-1">
        {paletteIndices.map((idx) => {
          const isCurrent = currentQuestion === idx;
          const isAns = answers[idx] != null;
          const isMarked = !!markedQuestions[idx];
          let cls = 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700';
          if (isCurrent) cls = 'bg-blue-600 text-white ring-2 ring-blue-300';
          else if (isAns && isMarked) cls = 'bg-indigo-600 text-white';
          else if (isAns) cls = 'bg-emerald-500 text-white';
          else if (isMarked) cls = 'bg-amber-500 text-white';
          return (
            <button
              key={idx}
              type="button"
              onClick={() => {
                onGotoQuestion(idx);
                setMobilePaletteOpen(false);
              }}
              className={`h-8 rounded-lg text-xs font-semibold transition ${cls}`}
            >
              {idx + 1}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => {
          setMobilePaletteOpen(false);
          onRequestSubmit();
        }}
        className="w-full py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-1.5 transition"
      >
        <Send size={14} /> Submit {kind === 'quiz' ? 'Quiz' : 'Exam'}
      </button>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 pb-24 dark:bg-slate-950 dark:text-slate-100">
      {/* Sticky Exam Top Bar */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200 px-3 py-2.5 shadow-sm dark:border-slate-800 dark:bg-slate-900/95">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="text-sm md:text-base font-bold text-slate-900 truncate dark:text-slate-100">{displayName}</h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {currentQ.sectionTitle && `${currentQ.sectionTitle} · `}Question {currentQuestion + 1} of {totalQuestions} · +{positiveMark} / -{negativeMark}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              title="Toggle text size"
              onClick={() => setFontSize((s) => (s === 'sm' ? 'base' : s === 'base' ? 'lg' : 'sm'))}
              className="hidden sm:inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Type size={13} /> {fontSize.toUpperCase()}
            </button>
            {hasHindi && (
              <button
                type="button"
                onClick={() => setLang((l) => (l === 'en' ? 'hi' : 'en'))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Languages size={13} /> {lang === 'en' ? 'EN → HI' : 'HI → EN'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobilePaletteOpen(true)}
              className="lg:hidden inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Grid size={14} /> {answeredCount}/{totalQuestions}
            </button>
            <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs md:text-sm font-bold shadow-sm ${timerClass}`}>
              <Clock size={14} />
              <span>{formatDuration(timeLeft)}</span>
            </div>
          </div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-3 py-4">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-4">
          {/* Question Card */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 md:p-6 space-y-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-bold text-white dark:bg-slate-700">
                  Q{currentQuestion + 1}
                </span>
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                  +{positiveMark}
                </span>
                {negativeMark > 0 && (
                  <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                    -{negativeMark}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {answers[currentQuestion] != null && (
                  <button
                    type="button"
                    onClick={onClearOption}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <Eraser size={12} /> Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={onToggleMark}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    markedQuestions[currentQuestion]
                      ? 'bg-amber-100 text-amber-800 border border-amber-300'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  <Flag size={12} /> {markedQuestions[currentQuestion] ? 'Marked' : 'Mark for Review'}
                </button>
              </div>
            </div>

            {activePassage && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3 text-xs md:text-sm text-slate-700 dark:border-blue-900 dark:bg-blue-950/40 dark:text-slate-200">
                <p className="font-bold text-blue-900 mb-1 dark:text-blue-300">Passage / Context</p>
                <ExamContent text={activePassage} />
              </div>
            )}

            <div className={`text-slate-900 font-medium leading-relaxed dark:text-slate-100 ${textSizeClass}`}>
              <ExamContent text={activeText} sourceAsset={currentQ?.image || currentQ?.sourceAsset} />
            </div>

            <div className="space-y-2.5 pt-1">
              {optionList.map((opt) => {
                const isSelected = answers[currentQuestion] === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => onSelectOption(opt.key)}
                    className={`w-full text-left p-3.5 rounded-xl border transition flex items-start gap-3 text-slate-900 dark:text-slate-100 ${textSizeClass} ${
                      isSelected ? theme.optionSelected : `border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800 ${theme.optionHover}`
                    }`}
                  >
                    <span
                      className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                        isSelected ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </span>
                    <div className="min-w-0 flex-1">
                      <ExamContent text={opt.text} sourceAsset={opt.sourceAsset} />
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={onPrev}
                disabled={currentQuestion === 0}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-xl text-sm font-semibold disabled:opacity-40 inline-flex items-center gap-1 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <ChevronLeft size={16} /> Prev
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!markedQuestions[currentQuestion]) onToggleMark();
                    onNext();
                  }}
                  className="hidden sm:inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 text-amber-800 text-xs font-semibold hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200 dark:hover:bg-amber-900/60"
                >
                  <Bookmark size={14} /> Mark & Next
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  className={`px-5 py-2 rounded-xl text-sm font-semibold inline-flex items-center gap-1 ${theme.accent}`}
                >
                  {currentQuestion === totalQuestions - 1 ? 'Review & Finish' : 'Save & Next'}
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
            <p className="hidden md:block text-[11px] text-slate-400 text-right dark:text-slate-500">
              Shortcuts: ← / → navigate · A-D or 1-4 select option
            </p>
          </div>

          {/* Desktop Question Palette */}
          <aside className="hidden lg:block">
            <div className="sticky top-20 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-3 dark:text-slate-400">Question Palette</h3>
              {paletteBody}
            </div>
          </aside>
        </div>
      </div>

      {/* Mobile Palette Drawer */}
      {mobilePaletteOpen && (
        <div className="fixed inset-0 z-40 bg-black/50 lg:hidden flex justify-end" onClick={() => setMobilePaletteOpen(false)}>
          <div className="w-80 max-w-[90vw] bg-white h-full p-4 overflow-y-auto shadow-xl dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-bold text-slate-900 dark:text-slate-100">Question Palette</h3>
              <button type="button" onClick={() => setMobilePaletteOpen(false)} className="p-1 rounded-lg bg-slate-100 dark:bg-slate-800 dark:text-slate-200">
                <X size={16} />
              </button>
            </div>
            {paletteBody}
          </div>
        </div>
      )}

      {/* Submit Confirmation Modal */}
      {showSubmitModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl p-5 max-w-sm w-full shadow-xl space-y-4 dark:bg-slate-900">
            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">Submit {kind === 'quiz' ? 'Quiz' : 'Exam'}?</h3>
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-xl bg-emerald-50 p-2.5 dark:bg-emerald-950">
                <div className="text-base font-bold text-emerald-700 dark:text-emerald-300">{answeredCount}</div>
                <div className="text-slate-600 dark:text-slate-300">Answered</div>
              </div>
              <div className="rounded-xl bg-amber-50 p-2.5 dark:bg-amber-950">
                <div className="text-base font-bold text-amber-700 dark:text-amber-300">{markedCount}</div>
                <div className="text-slate-600 dark:text-slate-300">Marked</div>
              </div>
              <div className="rounded-xl bg-slate-100 p-2.5 dark:bg-slate-800">
                <div className="text-base font-bold text-slate-700 dark:text-slate-200">{totalQuestions - answeredCount}</div>
                <div className="text-slate-600 dark:text-slate-300">Unanswered</div>
              </div>
            </div>
            <div className="flex gap-2.5">
              <button type="button" onClick={onCancelSubmit} className="flex-1 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-xl text-sm font-semibold dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">
                Continue Test
              </button>
              <button type="button" onClick={onConfirmSubmit} className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-sm font-semibold">
                Confirm Submit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
