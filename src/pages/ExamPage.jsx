import {useEffect, useRef, useState} from 'react';
import ExamTransition from '../adsmanagerx/components/ExamTransition';
import {useAdsConfig} from '../adsmanagerx/context/AdsContext';
import PageSkeleton from '../components/PageSkeleton';
import ExamPlayerShell from '../components/ExamPlayerShell';
// src/pages/ExamPage.jsx - Upgraded ExamPlayerShell integration
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { getExamData, getAllPapers } from '../services/mockTestService';
import { elapsedSeconds, examDeadline, remainingSeconds } from '../utils/examTimer';
import { logMockTestResult, logExamStart } from '../services/loggerService';
import { useAuth } from '../contexts/AuthContext';
import { db } from '../config/firebase';
import { doc, getDoc } from 'firebase/firestore';

function ExamPage() {
  const { examName } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, isSubscribed } = useAuth();
  
  const adsConfig=useAdsConfig();
  const submitting=useRef(false);
  const [resultHref,setResultHref]=useState(null);
  const [startGate,setStartGate]=useState(false);
  const [examData, setExamData] = useState({ questions: [], config: {} });
  const [currentQuestion, setCurrentQuestion] = useState(0);
  const [answers, setAnswers] = useState({});
  const [markedQuestions, setMarkedQuestions] = useState({});
  const [timeLeft, setTimeLeft] = useState(0);
  const [endsAt, setEndsAt] = useState(null);
  const [examDuration, setExamDuration] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [examStartTime, setExamStartTime] = useState(null);
  const paperRef=useRef(null);
  const [paperInfo, setPaperInfo] = useState(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [checkingAccess, setCheckingAccess] = useState(true);

  const getDecodedExamName = () => {
    let decoded = examName ? decodeURIComponent(examName) : null;
    if (!decoded) {
      const sheetParam = searchParams.get('sheet');
      if (sheetParam) decoded = decodeURIComponent(sheetParam);
    }
    return decoded;
  };

  const checkPurchasedMockTest = async (userId, testId) => {
    if (!userId) return false;
    console.log('🔍 Checking purchase for mock test:', { userId, testId });
    
    try {
      // ✅ FIRST check D1
      const { checkPurchasedInD1 } = await import('../services/d1Service');
      const d1Result = await checkPurchasedInD1(userId, testId);
      console.log('📦 D1 purchase check result:', d1Result);
      
      if (d1Result.success && d1Result.purchased) {
        console.log('✅ Mock test found in D1 purchases');
        return true;
      }
      
      // ✅ FALLBACK to Firestore (for old purchases)
      const userDoc = await getDoc(doc(db, 'users', userId));
      const purchasedMockTests = userDoc.data()?.purchasedMockTests || [];
      console.log('📦 Firestore purchasedMockTests:', purchasedMockTests);
      
      const isPurchased = purchasedMockTests === 'all' || 
                          (Array.isArray(purchasedMockTests) && purchasedMockTests.includes(testId));
      
      if (isPurchased) {
        console.log('✅ Mock test found in Firestore purchases');
      }
      
      return isPurchased;
    } catch (error) {
      console.error('Error checking purchased mock test:', error);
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
      
      if (!paper) { setError('Exam not found'); setCheckingAccess(false); return false; }
      if (paper.isFree) { setCheckingAccess(false); return true; }
      if (isSubscribed) { setCheckingAccess(false); return true; }
      if (!user) { setAccessDenied(true); setCheckingAccess(false); return false; }
      
      const purchased = await checkPurchasedMockTest(user.uid, paper.id);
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

  const loadExam = async () => {
    setLoading(true);
    setError(null);
    const decodedName = getDecodedExamName();
    if (!decodedName) { setError('No exam specified'); setLoading(false); return; }
    
    try {
      const data = await getExamData(decodedName);
      if (!data.questions || data.questions.length === 0) { setError('No questions found.'); setLoading(false); return; }
      
      setExamData(data);
      const duration = Number(data.config?.Duration) || 90;
      const durationSeconds = duration * 60;
      setExamDuration(durationSeconds);

      const saved = localStorage.getItem(`exam_progress_${decodedName}`);
      let startTime = Date.now();
      if (saved) {
        try {
          const progress = JSON.parse(saved);
          setAnswers(progress.answers || {});
          setMarkedQuestions(progress.markedQuestions || {});
          setCurrentQuestion(progress.currentQuestion || 0);
          if (Number.isFinite(progress.startTime)) startTime = progress.startTime;
        } catch (e) { console.error('Error parsing saved progress:', e); }
      }
      setExamStartTime(startTime);
      const deadline = examDeadline(startTime, durationSeconds);
      setEndsAt(deadline);
      setTimeLeft(remainingSeconds(deadline));
      if (!saved) {
        logExamStart({
          resourceType: 'mock',
          resourceId: decodedName,
          resourceName: data.displayName || data.config?.Name || decodedName,
          category: data.category || data.config?.Category || ''
        });
      }
    } catch (err) {
      console.error('Error loading exam:', err);
      setError(err.message || 'Failed to load exam');
    } finally { setLoading(false); }
  };

  useEffect(() => {
    const init = async () => {
      const decodedName = getDecodedExamName();
      if (!decodedName) { setError('No exam specified'); setLoading(false); setCheckingAccess(false); return; }

      const hasAccess = await checkAccess(decodedName);
      if (hasAccess) {
        if(adsConfig.enabled && adsConfig.placements?.['mock_test_start'] && paperRef.current?.isFree===true && user && !isSubscribed && location.hostname==='onlibry.in' && !searchParams.has('amxStart') && !localStorage.getItem(`exam_progress_${decodedName}`)) {setStartGate(true);setLoading(false);}
        else await loadExam();
      }
      else setLoading(false);
    };
    init();
  }, []);

  useEffect(() => {
    const decodedName = getDecodedExamName();
    if (decodedName && examStartTime) {
      localStorage.setItem(`exam_progress_${decodedName}`, JSON.stringify({
        answers, markedQuestions, currentQuestion, startTime: examStartTime
      }));
    }
  }, [answers, markedQuestions, currentQuestion, examStartTime]);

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
    if (currentQuestion < examData.questions.length - 1) setCurrentQuestion(prev => prev + 1);
    else setShowSubmitModal(true);
  };

  const previousQuestion = () => {
    if (currentQuestion > 0) setCurrentQuestion(prev => prev - 1);
  };

  const gotoQuestion = (index) => setCurrentQuestion(index);

  const calculateResults = () => {
    let correct = 0, incorrect = 0, unanswered = 0;
    examData.questions.forEach((q, i) => {
      const userAns = answers[i];
      if (!userAns) unanswered++;
      else if (userAns === q.correct) correct++;
      else incorrect++;
    });
    const timeTaken = Math.round(elapsedSeconds(examDuration, timeLeft) / 60);
    return { correct, incorrect, unanswered, totalQuestions: examData.questions.length, timeTaken };
  };

  // ✅ FIXED: Only log once - removed duplicate logExamResult call
  const submitExam = async () => {
    if(submitting.current)return;
    const results = calculateResults();
    const decodedName = getDecodedExamName();
    if (!decodedName) return;
    submitting.current=true;
    setEndsAt(null);
    setTimeLeft(0);
    
    // ✅ Only log to Google Sheet once

    
    const examResultPayload = {
      score: results.correct,
      answeredCount: results.correct + results.incorrect,
      unansweredCount: results.unanswered,
      totalQuestions: results.totalQuestions,
      timeTaken: results.timeTaken,
      answers: answers,
      config: examData.config
    };
    
    localStorage.setItem(`exam_result_${decodedName}`, JSON.stringify(examResultPayload));
    localStorage.setItem('activeResultKey', `exam_result_${decodedName}`);
    
    // ❌ REMOVED: await logExamResult(examResultPayload, 'mock'); - this was causing duplicates
    
    localStorage.removeItem(`exam_progress_${decodedName}`);
    try {
    await logMockTestResult({
      testName: decodedName,
      totalQuestions: results.totalQuestions,
      correct: results.correct,
      incorrect: results.incorrect,
      unanswered: results.unanswered,
      score: results.correct,
      timeTaken: results.timeTaken
    });
    } catch(e) {console.error('Result logging failed',e);}
    const href=`/mock-test-results?exam=${encodeURIComponent(decodedName)}`;
    if(adsConfig.enabled && adsConfig.placements?.['mock_test_result'] && paperInfo?.isFree===true && user && !isSubscribed && location.hostname==='onlibry.in')setResultHref(href);
    else navigate(href);
  };

  const autoSubmit = () => { alert('Time is up! Submitting your exam...'); submitExam(); };

  useEffect(() => {
    if (endsAt && timeLeft === 0 && !submitting.current) autoSubmit();
  }, [timeLeft, endsAt]);

  const displayName = getDecodedExamName() || 'Exam';

  // Access Denied State
  if (accessDenied && paperInfo && !paperInfo.isFree && !checkingAccess) {
    if (!user) {
      return (
        <div className="text-center py-12 max-w-md mx-auto">
          <div className="text-yellow-500 text-5xl mb-3">🔒</div>
          <h2 className="text-lg font-semibold mb-2">Login Required</h2>
          <p className="text-sm text-gray-500 mb-5">Please login to access this mock test.</p>
          <div className="flex gap-3 justify-center">
            <button onClick={() => navigate('/login', { state: { from: `/mock-test/${encodeURIComponent(paperInfo.originalName)}` } })} className="px-5 py-2 bg-green-600 text-white rounded-lg text-sm">Login Now</button>
            <button onClick={() => navigate('/mock-tests')} className="px-5 py-2 bg-gray-500 text-white rounded-lg text-sm">Back</button>
          </div>
        </div>
      );
    }
    return (
      <div className="text-center py-12 max-w-md mx-auto">
        <div className="text-yellow-500 text-5xl mb-3">🔒</div>
        <h2 className="text-lg font-semibold mb-2">Premium Content</h2>
        <p className="text-sm text-gray-500 mb-5">Subscribe or purchase to access this mock test.</p>
        <div className="flex gap-3 justify-center flex-wrap">
          <button onClick={() => navigate('/pricing')} className="px-5 py-2 bg-orange-500 text-white rounded-lg text-sm">Subscribe</button>
          <button onClick={() => navigate('/mock-tests')} className="px-5 py-2 bg-gray-500 text-white rounded-lg text-sm">Back</button>
        </div>
      </div>
    );
  }

  if(resultHref)return <ExamTransition paper={paperInfo} placement="mock_test_result" href={resultHref} kind="mock" />;
  if(startGate)return <ExamTransition paper={paperInfo} placement="mock_test_start" href={location.pathname+'?amxStart=1'} kind="mock" />;
  if (loading || checkingAccess) {
    return <div className="flex justify-center py-12"><PageSkeleton /></div>;
  }

  if (error || !examData.questions || examData.questions.length === 0) {
    return (
      <div className="text-center py-12">
        <div className="text-red-500 text-4xl mb-3">⚠️</div>
        <p className="text-gray-500 text-sm mb-5">{error || 'No questions found'}</p>
        <button onClick={() => navigate('/mock-tests')} className="px-5 py-2 bg-green-600 text-white rounded-lg text-sm">Back to Tests</button>
      </div>
    );
  }

  return (
    <ExamPlayerShell
      kind="mock"
      displayName={displayName}
      questions={examData.questions}
      config={examData.config}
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
      onConfirmSubmit={submitExam}
    />
  );
}

export default ExamPage;