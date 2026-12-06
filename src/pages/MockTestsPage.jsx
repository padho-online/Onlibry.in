import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import PageSkeleton from '../components/PageSkeleton';
import CatalogBrowser from '../components/CatalogBrowser';
import { getAllPapers } from '../services/mockTestService';
import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import { logSearch } from '../services/loggerService';
import { db } from '../config/firebase';
import { doc, getDoc } from 'firebase/firestore';
import { categorizePaper } from '../utils/examCatalog';

function MockTestsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, isSubscribed } = useAuth();
  const { addToCart, isInCart, removeFromCart } = useCart();

  const [papers, setPapers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState(searchParams.get('search') || '');
  const [selectedCategory, setSelectedCategory] = useState(searchParams.get('category') || 'all');
  const [selectedSubCategory, setSelectedSubCategory] = useState(searchParams.get('subcategory') || 'all');
  const [cartStatus, setCartStatus] = useState({});
  const [purchasedStatus, setPurchasedStatus] = useState({});

  const debounceTimerRef = useRef(null);
  const lastLoggedQueryRef = useRef('');

  const categorizedPapers = useMemo(() => papers.map(categorizePaper), [papers]);

  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      try {
        const allPapers = await getAllPapers();
        setPapers(allPapers);

        const cartMap = {};
        allPapers.forEach((p) => { cartMap[p.id] = isInCart(p.id); });
        setCartStatus(cartMap);

        if (user && !isSubscribed) {
          const { getUserPurchasesFromD1 } = await import('../services/d1Service');
          const [d1Result, userDoc] = await Promise.all([
            getUserPurchasesFromD1(user.uid),
            getDoc(doc(db, 'users', user.uid))
          ]);
          const d1Ids = new Set(
            (d1Result?.success ? d1Result.purchases : [])
              .filter((p) => !p.item_type || p.item_type === 'mocktest')
              .map((p) => p.file_id)
          );
          const fsMocks = userDoc.data()?.purchasedMockTests || [];
          const hasAll = fsMocks === 'all';
          const fsSet = new Set(Array.isArray(fsMocks) ? fsMocks : []);
          const purchasedMap = {};
          for (const paper of allPapers) {
            if (!paper.isFree) {
              purchasedMap[paper.id] = hasAll || d1Ids.has(paper.id) || fsSet.has(paper.id);
            }
          }
          setPurchasedStatus(purchasedMap);
        }
      } catch (error) {
        console.error('Error loading mock tests:', error);
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, [user, isSubscribed]);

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

  const handleTestAction = (paper) => {
    const hasAccess = paper.isFree || isSubscribed || purchasedStatus[paper.id];
    if (hasAccess) navigate(`/mock-test/${encodeURIComponent(paper.originalName)}`);
    else if (!user) navigate('/login');
    else navigate('/pricing');
  };

  const handleAddToCart = (paper, e) => {
    e.stopPropagation();
    if (!user) { navigate('/login'); return; }
    addToCart({ id: paper.id, name: paper.displayName, price: paper.price || 49, type: 'mocktest', originalName: paper.originalName });
    setCartStatus((prev) => ({ ...prev, [paper.id]: true }));
  };

  const handleRemoveFromCart = (paperId, e) => {
    e.stopPropagation();
    removeFromCart(paperId);
    setCartStatus((prev) => ({ ...prev, [paperId]: false }));
  };

  const handleSubscribe = (paper, e) => {
    e.stopPropagation();
    if (!user) { navigate('/login'); return; }
    addToCart({ id: paper.id, name: paper.displayName, price: paper.price || 49, type: 'mocktest', originalName: paper.originalName });
    navigate('/pricing', { state: { activeTab: 'cart' } });
  };

  if (loading) {
    return <div className="flex justify-center py-12"><PageSkeleton /></div>;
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
      purchasedStatus={purchasedStatus}
      cartStatus={cartStatus}
      onStartPaper={handleTestAction}
      onAddToCart={handleAddToCart}
      onRemoveFromCart={handleRemoveFromCart}
      onSubscribePaper={handleSubscribe}
    />
  );
}

export default MockTestsPage;
