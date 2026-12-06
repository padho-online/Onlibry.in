import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import PageSkeleton from '../components/PageSkeleton';
import ExamResultsShell from '../components/ExamResultsShell';
import { getQuizData } from '../services/quizService';

function QuizResultsPage() {
  const [searchParams] = useSearchParams();
  const quizName = searchParams.get('quiz');
  const [results, setResults] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [config, setConfig] = useState({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadResults = async () => {
      if (!quizName) { setLoading(false); return; }
      const decodedName = decodeURIComponent(quizName);
      const savedResult = localStorage.getItem(`quiz_result_${decodedName}`);
      if (!savedResult) { setLoading(false); return; }

      const resultData = JSON.parse(savedResult);
      const quizData = await getQuizData(decodedName);
      setQuestions(quizData.questions);
      setConfig(quizData.config);
      setResults(resultData);
      setLoading(false);
    };
    loadResults();
  }, [quizName]);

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
    />
  );
}

export default QuizResultsPage;
