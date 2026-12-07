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
  playerQuestions,
  resultConfig,
  saveAttemptAnswers,
  startAttempt,
  submitAttempt
} from '../services/examEngineService';
import { remainingSeconds } from '../utils/examTimer';
import { useAuth } from '../contexts/AuthContext';
import { db } from '../config/firebase';
import { doc, getDoc } from 'firebase/firestore';

function QuizExamPage() {
  const { quizName } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, isSubscribed } = useAuth();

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
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const paperRef=useRef(null);
  const [paperInfo, setPaperInfo] = useState(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [checkingAccess, setCheckingAccess] = useState(true);

  const getDecodedQuizName = () => {
    let decoded = quizName ? decodeURIComponent(quizName) : null;
    if (!decoded) {
      const sheetParam = searchParams.get('sheet');
      if (sheetParam) decoded = decodeURIComponent(sheetParam);
    }
    return decoded;
  };

  const checkPurchasedQuiz = async (userId, quizId) => {
    if (!userId) return false;
    try {
      const { checkPurchasedInD1 } = await import('../services/d1Service');
      const d1Result = await checkPurchasedInD1(userId, quizId);
      if (d1Result.success && d1Result.purchased) return true;

      const userDoc = await getDoc(doc(db, 'users', userId));
      const purchasedQuizzes = userDoc.data()?.purchasedQuizzes || [];
      return purchasedQuizzes === 'all' ||
        (Array.isArray(purchasedQuizzes) && purchasedQuizzes.includes(quizId));
    } catch (error) {
      console.error('Error checking purchased quiz:', error);
      return false;
    }
  };

  const checkAccess = async (decodedName) => {
    setCheckingAccess(true);
    try {
      const papers = await getAllPapers();
      const paper = papers.find(p => p.originalName === decodedName);
      paperRef.current=paper;
      setPaperInfo(paper);

      if (!paper) { setError('Quiz not found'); setCheckingAccess(false); return false; }
      if (paper.isFree) { setCheckingAccess(false); return true; }
      if (isSubscribed) { setCheckingAccess(false); return true; }
      if (!user) { setAccessDenied(true); setCheckingAccess(false); return false; }

      const purchased = await checkPurchasedQuiz(user.uid, paper.id);
      if (purchased) { setCheckingAccess(false); return true; }

      setAccessDenied(true);
      setCheckingAccess(false);
      return false;
    } catch (error) {
      console.error('Error checking access:', error);
      setCheckingAccess(false);
      return false;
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
    try {
      const savedAttempt = localStorage.getItem(`quiz_attempt_id_${decodedName}`);
      const id = savedAttempt || crypto.randomUUID();
      const attempt = await startAttempt('quiz', paper.id, id);
      localStorage.setItem(`quiz_attempt_id_${decodedName}`, id);
      setAttemptId(id);
      revisionRef.current = Number(attempt.revision) || 0;

      if (attempt.submittedAt) {
        localStorage.removeItem(`quiz_attempt_id_${decodedName}`);
        navigate(`/quiz-results?quiz=${encodeURIComponent(decodedName)}&attempt=${encodeURIComponent(id)}`, { replace: true });
        return;
      }

      const questions = playerQuestions(attempt);
      if (!questions.length) { setError('No questions found.'); setLoading(false); return; }
      const config = resultConfig(paper);
      const restoredAnswers = answerMapByIndex(attempt.answers, attempt.questions);

      const saved = localStorage.getItem(`quiz_progress_${decodedName}`);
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
    } catch (err) {
      if (err.status === 403) setAccessDenied(true);
      else setError(err.message || 'Failed to load quiz');
    } finally { setLoading(false); }
  };

  useEffect(() => {
    const init = async () => {
      const decodedName = getDecodedQuizName();
      if (!decodedName) { setError('No quiz specified'); setLoading(false); setCheckingAccess(false); return; }

      const hasAccess = await checkAccess(decodedName);
      if (hasAccess) {
        if(adsConfig.enabled && adsConfig.placements?.['quiz_test_start'] && paperRef.current?.isFree===true && user && !isSubscribed && location.hostname==='onlibry.in' && !searchParams.has('amxStart') && !localStorage.getItem(`quiz_progress_${decodedName}`)) {setStartGate(true);setLoading(false);}
        else await loadQuiz(paperRef.current, decodedName);
      }
      else setLoading(false);
    };
    init();
  }, []);

  useEffect(() => {
    const decodedName = getDecodedQuizName();
    if (decodedName && quizStartTime && !submitting.current) {
      localStorage.setItem(`quiz_progress_${decodedName}`, JSON.stringify({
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
      localStorage.removeItem(`quiz_progress_${decodedName}`);
      localStorage.removeItem(`quiz_attempt_id_${decodedName}`);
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

  const displayName = getDecodedQuizName() || 'Quiz';

  if (accessDenied && paperInfo && !paperInfo.isFree && !checkingAccess) {
    if (!user) {
      return (
        <div className="text-center py-12 max-w-md mx-auto">
          <div className="text-yellow-500 text-5xl mb-3">🔒</div>
          <h2 className="text-lg font-semibold mb-2">Login Required</h2>
          <p className="text-sm text-gray-500 mb-5">Please login to access this quiz.</p>
          <div className="flex gap-3 justify-center">
            <button onClick={() => navigate('/login', { state: { from: `/quiz/${encodeURIComponent(paperInfo.originalName)}` } })} className="px-5 py-2 bg-purple-600 text-white rounded-lg text-sm">Login Now</button>
            <button onClick={() => navigate('/quizzes')} className="px-5 py-2 bg-gray-500 text-white rounded-lg text-sm">Back</button>
          </div>
        </div>
      );
    }
    return (
      <div className="text-center py-12 max-w-md mx-auto">
        <div className="text-yellow-500 text-5xl mb-3">🔒</div>
        <h2 className="text-lg font-semibold mb-2">Premium Content</h2>
        <p className="text-sm text-gray-500 mb-5">Subscribe or purchase to access this quiz.</p>
        <div className="flex gap-3 justify-center">
          <button onClick={() => navigate('/pricing')} className="px-5 py-2 bg-orange-500 text-white rounded-lg text-sm">Subscribe</button>
          <button onClick={() => navigate('/quizzes')} className="px-5 py-2 bg-gray-500 text-white rounded-lg text-sm">Back</button>
        </div>
      </div>
    );
  }

  if(resultHref)return <ExamTransition paper={paperInfo} placement="quiz_test_result" href={resultHref} kind="quiz" />;
  if(startGate)return <ExamTransition paper={paperInfo} placement="quiz_test_start" href={location.pathname+'?amxStart=1'} kind="quiz" />;
  if (loading || checkingAccess) {
    return <div className="flex justify-center py-12"><PageSkeleton /></div>;
  }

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
