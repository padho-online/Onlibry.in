import {useEffect, useRef, useState} from 'react';
import ExamTransition from '../adsmanagerx/components/ExamTransition';
import {useAdsConfig} from '../adsmanagerx/context/AdsContext';
import PageSkeleton from '../components/PageSkeleton';
import ExamPlayerShell from '../components/ExamPlayerShell';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { getAllPapers } from '../services/quizService';
import {
  answerMapByIndex,
  answersById,
  getAttempt,
  getExamForResume,
  playerQuestions,
  resultConfig,
  saveAttemptAnswers,
  startAttempt,
  submitAttempt
} from '../services/examEngineService';
import { remainingSeconds } from '../utils/examTimer';
import { logExamStart } from '../services/loggerService';
import { useAuth } from '../contexts/AuthContext';
import GuestSampleLogin from '../components/GuestSampleLogin';

function QuizExamPage() {
  const { quizName } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, isSubscribed, loading: authLoading } = useAuth();

  const adsConfig=useAdsConfig();
  const submitting=useRef(false);
  const revisionRef=useRef(0);
  const [resultHref,setResultHref]=useState(null);
  const [startGate,setStartGate]=useState(false);
  const [attemptId,setAttemptId]=useState(null);
  const [quizData, setQuizData] = useState({ questions: [], config: {} });
  const [currentQuestion, setCurrentQuestion] = useState(0);
  const [answers, setAnswers] = useState({});
  const [markedQuestions, setMarkedQuestions] = useState({});
  const [timeLeft, setTimeLeft] = useState(0);
  const [endsAt, setEndsAt] = useState(null);
  const [quizStartTime, setQuizStartTime] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [guestLimit, setGuestLimit] = useState(null);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const paperRef=useRef(null);
  const [paperInfo, setPaperInfo] = useState(null);
  const [checkingAccess, setCheckingAccess] = useState(true);

  const getDecodedQuizName = () => {
    let decoded = quizName ? decodeURIComponent(quizName) : null;
    if (!decoded) {
      const sheetParam = searchParams.get('sheet');
      if (sheetParam) decoded = decodeURIComponent(sheetParam);
    }
    return decoded;
  };

  const checkAccess = async (name) => {
    setCheckingAccess(true);
    try {
      const saved = localStorage.getItem(`examenginex_quiz_attempt_id_${user?.uid || 'guest'}_${name}`);
      const paper = (await getAllPapers()).find(item => item.originalName === name) ||
        await getExamForResume(saved, 'quiz', name);
      paperRef.current = paper;
      setPaperInfo(paper);
      if (!paper) setError('Exam not found');
      return Boolean(paper);
    } catch (failure) {
      setError(failure.message);
      return false;
    } finally {
      setCheckingAccess(false);
    }
  };

  useEffect(() => {
    if (!endsAt) return;
    const tick = () => setTimeLeft(remainingSeconds(endsAt));
    tick();
    const timer = setInterval(tick, 1000);
    const onVisible = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [endsAt]);

  const loadQuiz = async (paper, decodedName) => {
    setLoading(true);
    setError(null);
    setGuestLimit(null);
    try {
      const attemptKey = `examenginex_quiz_attempt_id_${user?.uid || 'guest'}_${decodedName}`;
      const savedAttempt = localStorage.getItem(attemptKey);
      const id = savedAttempt || crypto.randomUUID();
      localStorage.setItem(attemptKey, id);
      const attempt = await startAttempt('quiz', paper.id, id);

      setAttemptId(id);
      revisionRef.current = Number(attempt.revision) || 0;

      if (attempt.submittedAt) {
        localStorage.removeItem(`examenginex_quiz_attempt_id_${user?.uid || 'guest'}_${decodedName}`);
        navigate(`/quiz-results?quiz=${encodeURIComponent(decodedName)}&attempt=${encodeURIComponent(id)}`, { replace: true });
        return;
      }

      const questions = playerQuestions(attempt);
      if (!questions.length) { setError('No questions found.'); setLoading(false); return; }
      const config = resultConfig(paper);
      const restoredAnswers = answerMapByIndex(attempt.answers, attempt.questions);

      const saved = localStorage.getItem(`examenginex_quiz_progress_${decodedName}`);
      if (saved) {
        try {
          const progress = JSON.parse(saved);
          setMarkedQuestions(progress.markedQuestions || {});
          setCurrentQuestion(progress.currentQuestion || 0);
        } catch (e) { console.error('Error parsing saved progress:', e); }
      }
      setAnswers(restoredAnswers);
      setQuizData({ questions, config, serverQuestions: attempt.questions });
      setQuizStartTime(Number(attempt.startedAt) || Date.now());
      const deadline = Number(attempt.expiresAt) || Date.now();
      setEndsAt(deadline);
      setTimeLeft(remainingSeconds(deadline));
      if (!saved) {
        logExamStart({
          resourceType: 'quiz',
          resourceId: decodedName,
          resourceName: paper?.displayName || paper?.Name || decodedName,
          category: paper?.category || paper?.Category || ''
        });
      }
    } catch (err) {
      if (err.code === 'GUEST_SAMPLE_USED') setGuestLimit(decodedName);
      if (err.status === 404) localStorage.removeItem(`examenginex_quiz_attempt_id_${user?.uid || 'guest'}_${decodedName}`);
      setError(err.message || 'Failed to load quiz');
    } finally { setLoading(false); }
  };

  useEffect(() => {
    if (authLoading) return;
    const init = async () => {
      const decodedName = getDecodedQuizName();
      if (!decodedName) { setError('No quiz specified'); setLoading(false); setCheckingAccess(false); return; }

      const hasAccess = await checkAccess(decodedName);
      if (hasAccess) {
        if(adsConfig.enabled && adsConfig.placements?.['quiz_test_start'] && paperRef.current?.isFree===true && user && !isSubscribed && location.hostname==='onlibry.in' && !searchParams.has('amxStart') && !localStorage.getItem(`examenginex_quiz_progress_${decodedName}`)) {setStartGate(true);setLoading(false);}
        else await loadQuiz(paperRef.current, decodedName);
      }
      else setLoading(false);
    };
    init();
  }, [authLoading, quizName, searchParams]);

  useEffect(() => {
    const decodedName = getDecodedQuizName();
    if (decodedName && quizStartTime && !submitting.current) {
      localStorage.setItem(`examenginex_quiz_progress_${decodedName}`, JSON.stringify({
        answers, markedQuestions, currentQuestion, startTime: quizStartTime
      }));
    }
  }, [answers, markedQuestions, currentQuestion, quizStartTime]);

  useEffect(() => {
    if (!attemptId || submitting.current) return;
    const timer = setTimeout(async () => {
      try {
        const serverAnswers = answersById(answers, quizData.serverQuestions);
        const result = await saveAttemptAnswers(attemptId, revisionRef.current, serverAnswers);
        if (result?.revision) revisionRef.current = result.revision;
      } catch (err) {
        if (err.status === 409) {
          try { revisionRef.current = Number((await getAttempt(attemptId)).revision) || 0; } catch { /* keep local answers */ }
        }
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [answers, attemptId, quizData.serverQuestions]);

  const selectOption = (option) => {
    setAnswers(prev => ({ ...prev, [currentQuestion]: option }));
  };

  const clearOption = () => {
    setAnswers(prev => {
      const next = { ...prev };
      delete next[currentQuestion];
      return next;
    });
  };

  const markQuestion = () => {
    setMarkedQuestions(prev => ({ ...prev, [currentQuestion]: !prev[currentQuestion] }));
  };

  const nextQuestion = () => {
    if (currentQuestion < quizData.questions.length - 1) setCurrentQuestion(prev => prev + 1);
    else setShowSubmitModal(true);
  };

  const previousQuestion = () => {
    if (currentQuestion > 0) setCurrentQuestion(prev => prev - 1);
  };

  const gotoQuestion = (index) => setCurrentQuestion(index);

  const submitQuiz = async () => {
    if(submitting.current)return;
    const decodedName = getDecodedQuizName();
    if (!decodedName || !attemptId) return;
    submitting.current=true;
    setShowSubmitModal(false);
    setEndsAt(null);
    setTimeLeft(0);

    const serverAnswers = answersById(answers, quizData.serverQuestions);
    try {
      try {
        await submitAttempt(attemptId, revisionRef.current, serverAnswers);
      } catch (err) {
        if (err.status !== 409) throw err;
        revisionRef.current = Number((await getAttempt(attemptId)).revision) || 0;
        await submitAttempt(attemptId, revisionRef.current, serverAnswers);
      }
      localStorage.removeItem(`examenginex_quiz_progress_${decodedName}`);
      localStorage.removeItem(`examenginex_quiz_attempt_id_${user?.uid || 'guest'}_${decodedName}`);
      const href=`/quiz-results?quiz=${encodeURIComponent(decodedName)}&attempt=${encodeURIComponent(attemptId)}`;
      if(adsConfig.enabled && adsConfig.placements?.['quiz_test_result'] && paperInfo?.isFree===true && user && !isSubscribed && location.hostname==='onlibry.in')setResultHref(href);
      else navigate(href);
    } catch (err) {
      console.error('Submit failed:', err);
      submitting.current=false;
      alert(err.message || 'Unable to submit right now. Your answers are saved; please try again.');
      if (quizStartTime) {
        const { examDeadline } = await import('../utils/examTimer');
        const deadline = examDeadline(quizStartTime, (paperInfo?.duration || 30) * 60);
        if (deadline > Date.now()) setEndsAt(deadline);
      }
    }
  };

  const autoSubmit = () => { alert('Time is up! Submitting your quiz...'); submitQuiz(); };

  useEffect(() => {
    if (endsAt && timeLeft === 0 && !submitting.current) autoSubmit();
  }, [timeLeft, endsAt]);

  const displayName = paperInfo?.displayName || paperInfo?.Name || 'Quiz';

  if(resultHref)return <ExamTransition paper={paperInfo} placement="quiz_test_result" href={resultHref} kind="quiz" />;
  if(startGate)return <ExamTransition paper={paperInfo} placement="quiz_test_start" href={location.pathname+'?amxStart=1'} kind="quiz" />;
  if (loading || checkingAccess) {
    return <div className="flex justify-center py-12"><PageSkeleton /></div>;
  }

  if (!user && guestLimit && guestLimit === getDecodedQuizName()) return <GuestSampleLogin kind="quiz" />;

  if (error || !quizData.questions || quizData.questions.length === 0) {
    return (
      <div className="text-center py-12">
        <div className="text-red-500 text-4xl mb-3">⚠️</div>
        <p className="text-gray-500 text-sm mb-5">{error || 'No questions found'}</p>
        <button onClick={() => navigate('/quizzes')} className="px-5 py-2 bg-purple-600 text-white rounded-lg text-sm">Back to Quizzes</button>
      </div>
    );
  }

  return (
    <ExamPlayerShell
      kind="quiz"
      displayName={displayName}
      questions={quizData.questions}
      config={quizData.config}
      currentQuestion={currentQuestion}
      answers={answers}
      markedQuestions={markedQuestions}
      timeLeft={timeLeft}
      onSelectOption={selectOption}
      onClearOption={clearOption}
      onToggleMark={markQuestion}
      onGotoQuestion={gotoQuestion}
      onPrev={previousQuestion}
      onNext={nextQuestion}
      onRequestSubmit={() => setShowSubmitModal(true)}
      showSubmitModal={showSubmitModal}
      onCancelSubmit={() => setShowSubmitModal(false)}
      onConfirmSubmit={submitQuiz}
    />
  );
}

export default QuizExamPage;
