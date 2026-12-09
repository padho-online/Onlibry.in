import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import PageSkeleton from '../components/PageSkeleton';
import CatalogBrowser from '../components/CatalogBrowser';
import { getAllPapers } from '../services/mockTestService';
import { useAuth } from '../contexts/AuthContext';
import { logSearch } from '../services/loggerService';
import { categorizePaper } from '../utils/examCatalog';

function MockTestsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, isSubscribed } = useAuth();

  const [papers, setPapers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [loadCount, setLoadCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState(searchParams.get('search') || '');
  const [selectedCategory, setSelectedCategory] = useState(searchParams.get('category') || 'all');
  const [selectedSubCategory, setSelectedSubCategory] = useState(searchParams.get('subcategory') || 'all');

  const debounceTimerRef = useRef(null);
  const lastLoggedQueryRef = useRef('');

  const categorizedPapers = useMemo(() => papers.map(categorizePaper), [papers]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(false);
    getAllPapers().then(items => {
      if (active) setPapers(items);
    }).catch(() => {
      if (active) setLoadError(true);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [loadCount]);

  useEffect(() => {
    const params = {};
    if (searchQuery && searchQuery.trim()) params.search = searchQuery.trim();
    if (selectedCategory && selectedCategory !== 'all') params.category = selectedCategory;
    if (selectedSubCategory && selectedSubCategory !== 'all') params.subcategory = selectedSubCategory;
    setSearchParams(params, { replace: true });

    if (searchQuery.trim() && user) {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      const q = searchQuery.trim().toLowerCase();
      const matchCount = categorizedPapers.filter((p) =>
        `${p.displayName} ${p.autoCategory} ${p.autoSubCategory}`.toLowerCase().includes(q)
      ).length;
      debounceTimerRef.current = setTimeout(async () => {
        const currentQuery = searchQuery.trim();
        if (lastLoggedQueryRef.current !== currentQuery) {
          lastLoggedQueryRef.current = currentQuery;
          await logSearch(currentQuery, matchCount, location.pathname);
        }
      }, 800);
    }
  }, [selectedCategory, selectedSubCategory, searchQuery, categorizedPapers, user, location.pathname]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, []);

  const handleCategoryChange = (category) => {
    setSelectedCategory(category);
    setSelectedSubCategory('all');
  };

  const clearFilters = () => {
    setSearchQuery('');
    setSelectedCategory('all');
    setSelectedSubCategory('all');
    setSearchParams({});
  };

  const handleStart = (paper) => navigate(`/mock-test/${encodeURIComponent(paper.originalName)}`);

  if (loading) {
    return <div className="flex justify-center py-12"><PageSkeleton /></div>;
  }

  if (loadError) {
    return (
      <section className="mx-auto my-12 max-w-lg rounded-xl border border-slate-200 p-6 text-center">
        <p role="alert">Could not load mock tests. Please try again.</p>
        <button type="button" onClick={() => setLoadCount(count => count + 1)}
          className="mt-3 rounded-lg bg-emerald-700 px-4 py-2 text-white">Retry</button>
      </section>
    );
  }

  return (
    <CatalogBrowser
      kind="mock"
      title="Mock Tests"
      subtitle="Full-length exam simulations organized automatically by exam category & subject"
      papers={categorizedPapers}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      selectedCategory={selectedCategory}
      onCategoryChange={handleCategoryChange}
      selectedSubCategory={selectedSubCategory}
      onSubCategoryChange={setSelectedSubCategory}
      onClearFilters={clearFilters}
      user={user}
      isSubscribed={isSubscribed}
      onStartPaper={handleStart}
    />
  );
}

export default MockTestsPage;
