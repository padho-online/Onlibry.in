import {useRef} from 'react';
import ExamTransition from '../adsmanagerx/components/ExamTransition';
import {useAdsConfig} from '../adsmanagerx/context/AdsContext';
import PageSkeleton from '../components/PageSkeleton';
import ExamPlayerShell from '../components/ExamPlayerShell';
// src/pages/QuizExamPage.jsx - Upgraded ExamPlayerShell integration
import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { getQuizData, getAllPapers } from '../services/quizService';
import { logQuizResult as logQuizResultToLogger } from '../services/loggerService';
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
  const [resultHref,setResultHref]=useState(null);
  const [startGate,setStartGate]=useState(false);
  const [quizData, setQuizData] = useState({ questions: [], config: {} });
  const [currentQuestion, setCurrentQuestion] = useState(0);
  const [answers, setAnswers] = useState({});
  const [markedQuestions, setMarkedQuestions] = useState({});
  const [timeLeft, setTimeLeft] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [quizStartTime, setQuizStartTime] = useState(null);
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
    console.log('🔍 Checking purchase for quiz:', { userId, quizId });
    
    try {
      // ✅ FIRST check D1
      const { checkPurchasedInD1 } = await import('../services/d1Service');
      const d1Result = await checkPurchasedInD1(userId, quizId);
      console.log('📦 D1 purchase check result:', d1Result);
      
      if (d1Result.success && d1Result.purchased) {
        console.log('✅ Quiz found in D1 purchases');
        return true;
      }
      
      // ✅ FALLBACK to Firestore (for old purchases)
      const userDoc = await getDoc(doc(db, 'users', userId));
      const purchasedQuizzes = userDoc.data()?.purchasedQuizzes || [];
      console.log('📦 Firestore purchasedQuizzes:', purchasedQuizzes);
      
      const isPurchased = purchasedQuizzes === 'all' || 
                          (Array.isArray(purchasedQuizzes) && purchasedQuizzes.includes(quizId));
      
      if (isPurchased) {
        console.log('✅ Quiz found in Firestore purchases');
      }
      
      return isPurchased;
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
    const init = async () => {
      const decodedName = getDecodedQuizName();
      if (!decodedName) { setError('No quiz specified'); setLoading(false); setCheckingAccess(false); return; }
      
      const hasAccess = await checkAccess(decodedName);
      if (hasAccess) {
        if(adsConfig.enabled && adsConfig.placements?.['quiz_test_start'] && paperRef.current?.isFree===true && user && !isSubscribed && location.hostname==='onlibry.in' && !searchParams.has('amxStart') && !localStorage.getItem(`quiz_progress_${decodedName}`)) {setStartGate(true);setLoading(false);}
        else await loadQuiz();
      }
      else setLoading(false);
    };
    init();
    return () => { if (quizStartTime) saveProgressToLocal(); };
  }, []);

  useEffect(() => {
    if (timeLeft > 0 && timeLeft !== null) {
      const timer = setInterval(() => {
        setTimeLeft(prev => {
          if (prev <= 1) { clearInterval(timer); autoSubmit(); return 0; }
          return prev - 1;
        });
      }, 1000);
      return () => clearInterval(timer);
    }
  }, [timeLeft]);

  const loadQuiz = async () => {
    setLoading(true);
    setError(null);
    const decodedName = getDecodedQuizName();
    if (!decodedName) { setError('No quiz specified'); setLoading(false); return; }
    
    try {
      const data = await getQuizData(decodedName);
      if (!data.questions || data.questions.length === 0) { setError('No questions found.'); setLoading(false); return; }
      
      setQuizData(data);
      const duration = data.config?.Duration || 30;
      setTimeLeft(duration * 60);
      setQuizStartTime(Date.now());
      
      const saved = localStorage.getItem(`quiz_progress_${decodedName}`);
      if (saved) {
        try {
          const progress = JSON.parse(saved);
          setAnswers(progress.answers || {});
          setMarkedQuestions(progress.markedQuestions || {});
          setCurrentQuestion(progress.currentQuestion || 0);
          const elapsed = Math.floor((Date.now() - progress.startTime) / 1000);
          setTimeLeft(Math.max(0, (duration * 60) - elapsed));
        } catch (e) { console.error('Error parsing saved progress:', e); }
      }
    } catch (err) {
      console.error('Error loading quiz:', err);
      setError(err.message || 'Failed to load quiz');
    } finally { setLoading(false); }
  };

  const saveProgressToLocal = () => {
    const decodedName = getDecodedQuizName();
    if (decodedName && quizStartTime) {
      localStorage.setItem(`quiz_progress_${decodedName}`, JSON.stringify({
        answers, markedQuestions, currentQuestion, startTime: quizStartTime
      }));
    }
  };

  useEffect(() => {
    const decodedName = getDecodedQuizName();
    if (decodedName && quizStartTime && !submitting.current) {
      localStorage.setItem(`quiz_progress_${decodedName}`, JSON.stringify({
        answers, markedQuestions, currentQuestion, startTime: quizStartTime
      }));
    }
  }, [answers, markedQuestions, currentQuestion, quizStartTime]);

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

  const calculateResults = () => {
    let correct = 0, incorrect = 0, unanswered = 0;
    quizData.questions.forEach((q, i) => {
      const userAns = answers[i];
      if (!userAns) unanswered++;
      else if (userAns === q.correct) correct++;
      else incorrect++;
    });
    const timeTaken = Math.floor((Date.now() - quizStartTime) / 1000);
    return { correct, incorrect, unanswered, totalQuestions: quizData.questions.length, timeTaken };
  };

  // ✅ FIXED: Only log once - removed duplicate logQuizResult call
  const submitQuiz = async () => {
    if(submitting.current)return;
    const results = calculateResults();
    const decodedName = getDecodedQuizName();
    if (!decodedName) return;
    submitting.current=true;
    setTimeLeft(0);
    
    // ✅ Only log to Google Sheet once

    
    // ❌ REMOVED: await logQuizResult({ ... }) - this was causing duplicates
    
    const quizResultPayload = {
      score: results.correct,
      answeredCount: results.correct + results.incorrect,
      unansweredCount: results.unanswered,
      totalQuestions: results.totalQuestions,
      timeTaken: results.timeTaken,
      answers: answers,
      config: quizData.config
    };
    
    localStorage.setItem(`quiz_result_${decodedName}`, JSON.stringify(quizResultPayload));
    localStorage.setItem('activeQuizResultKey', `quiz_result_${decodedName}`);
    localStorage.removeItem(`quiz_progress_${decodedName}`);
    try {
    await logQuizResultToLogger({
      quizName: decodedName,
      totalQuestions: results.totalQuestions,
      correct: results.correct,
      incorrect: results.incorrect,
      unanswered: results.unanswered,
      score: results.correct,
      timeTaken: Math.floor(results.timeTaken / 60),
      percentage: ((results.correct / results.totalQuestions) * 100).toFixed(2)
    });
    } catch(e) {console.error('Result logging failed',e);}
    const href=`/quiz-results?quiz=${encodeURIComponent(decodedName)}`;
    if(adsConfig.enabled && adsConfig.placements?.['quiz_test_result'] && paperInfo?.isFree===true && user && !isSubscribed && location.hostname==='onlibry.in')setResultHref(href);
    else navigate(href);
  };

  const autoSubmit = () => { alert('Time is up! Submitting your quiz...'); submitQuiz(); };

  const answeredCount = Object.keys(answers).length;
  const totalQuestions = quizData.questions.length;
  const progressPercent = totalQuestions > 0 ? (answeredCount / totalQuestions) * 100 : 0;
  const currentQ = quizData.questions[currentQuestion];
  const displayName = getDecodedQuizName() || 'Quiz';

  // Access Denied State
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