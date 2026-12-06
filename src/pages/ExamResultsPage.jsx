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

function ExamResultsPage() {
  const { loading: authLoading } = useAuth();
  const [searchParams] = useSearchParams();
  const examName = searchParams.get('exam');
  const attemptId = searchParams.get('attempt');
  const [results, setResults] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [config, setConfig] = useState({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return;
    const loadResults = async () => {
      if (!examName) { setLoading(false); return; }
      const decodedName = decodeURIComponent(examName);

      // New flow: the result is a stored server attempt. Correct answers and
      // explanations are only returned after submission.
      if (attemptId) {
        try {
          const attempt = await getAttempt(attemptId);
          if (!attempt.submittedAt) { setLoading(false); return; }
          const paper = await getPaperBySlug('mock', decodedName).catch(() => null);
          const cfg = paper ? resultConfig(paper) : {};
          const sq = shellQuestions(attempt.questions || []);
          setQuestions(sq);
          setConfig(cfg);
          setResults(shellResult(attempt, attempt.questions || [], cfg, 'mock'));
          setLoading(false);
          return;
        } catch (error) {
          console.error('Unable to load server result:', error);
        }
      }

      setLoading(false);
    };
    loadResults();
  }, [examName, attemptId, authLoading]);

  if (loading) {
    return <div className="flex justify-center py-12"><PageSkeleton /></div>;
  }

  if (!results) {
    return (
      <div className="text-center py-12">
        <p className="text-gray-500 text-sm">No results found. Take a test first.</p>
        <Link to="/mock-tests" className="inline-block mt-4 px-5 py-2 bg-emerald-600 text-white rounded-lg text-sm">Browse Tests</Link>
      </div>
    );
  }

  return (
    <ExamResultsShell
      kind="mock"
      paperName={decodeURIComponent(examName || '')}
      results={results}
      questions={questions}
      config={config}
      attemptId={attemptId || null}
    />
  );
}

export default ExamResultsPage;
