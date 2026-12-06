import { useAuth } from '../contexts/AuthContext';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import PageSkeleton from '../components/PageSkeleton';
import ExamResultsShell from '../components/ExamResultsShell';
import {
  getAttempt,
  getPaperBySlug,
  resultConfig,
  shellQuestions,
  shellResult
} from '../services/examEngineService';

function QuizResultsPage() {
  const { loading: authLoading } = useAuth();
  const [searchParams] = useSearchParams();
  const quizName = searchParams.get('quiz');
  const attemptId = searchParams.get('attempt');
  const [results, setResults] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [config, setConfig] = useState({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return;
    const loadResults = async () => {
      if (!quizName) { setLoading(false); return; }
      const decodedName = decodeURIComponent(quizName);

      // New flow: results come from the stored, submitted server attempt.
      if (attemptId) {
        try {
          const attempt = await getAttempt(attemptId);
          if (!attempt.submittedAt) { setLoading(false); return; }
          const paper = await getPaperBySlug('quiz', decodedName).catch(() => null);
          const cfg = paper ? resultConfig(paper) : {};
          setQuestions(shellQuestions(attempt.questions || []));
          setConfig(cfg);
          setResults(shellResult(attempt, attempt.questions || [], cfg, 'quiz'));
          setLoading(false);
          return;
        } catch (error) {
          console.error('Unable to load server result:', error);
        }
      }

      setLoading(false);
    };
    loadResults();
  }, [quizName, attemptId, authLoading]);

  if (loading) {
    return <div className="flex justify-center py-12"><PageSkeleton /></div>;
  }

  if (!results) {
    return (
      <div className="text-center py-12">
        <p className="text-gray-500 text-sm">No results found. Take a quiz first.</p>
        <Link to="/quizzes" className="inline-block mt-4 px-5 py-2 bg-purple-600 text-white rounded-lg text-sm">Browse Quizzes</Link>
      </div>
    );
  }

  return (
    <ExamResultsShell
      kind="quiz"
      paperName={decodeURIComponent(quizName || '')}
      results={results}
      questions={questions}
      config={config}
      attemptId={attemptId || null}
    />
  );
}

export default QuizResultsPage;
