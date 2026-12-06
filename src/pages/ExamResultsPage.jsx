import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import PageSkeleton from '../components/PageSkeleton';
import ExamResultsShell from '../components/ExamResultsShell';
import { getExamData } from '../services/mockTestService';

function ExamResultsPage() {
  const [searchParams] = useSearchParams();
  const examName = searchParams.get('exam');
  const [results, setResults] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [config, setConfig] = useState({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadResults = async () => {
      if (!examName) { setLoading(false); return; }
      const decodedName = decodeURIComponent(examName);
      const savedResult = localStorage.getItem(`exam_result_${decodedName}`);
      if (!savedResult) { setLoading(false); return; }

      const resultData = JSON.parse(savedResult);
      const examData = await getExamData(decodedName);
      setQuestions(examData.questions);
      setConfig(examData.config);
      setResults(resultData);
      setLoading(false);
    };
    loadResults();
  }, [examName]);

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
    />
  );
}

export default ExamResultsPage;
