import { useCommercialAccessVersion } from '../services/subscriptionService';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  createSubscriptionOrder,
  evaluateAccessBatch,
  fetchUnlockOptions,
  requestExamAccess,
  verifySubscriptionPayment
} from '../services/subscriptionService';
import { loadRazorpayScript } from '../services/razorpay';
import {
  Award,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Clock,
  Filter,
  FolderKanban,
  Layers,
  LayoutGrid,
  Lock,
  Play,
  RotateCcw,
  Search,
  ShoppingCart,
  Sparkles,
  Trash2,
  Unlock,
  X
} from 'lucide-react';
import { buildCategorySummary, groupPapersByCategory, readLocalAttemptMeta } from '../utils/examCatalog';



const THEMES = {
  mock: {
    badgeBg: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800',
    heroGradient: 'from-emerald-900 via-emerald-800 to-teal-800',
    pillActive: 'bg-emerald-700 text-white border-emerald-700 shadow-sm',
    subPillActive: 'bg-teal-600 text-white border-teal-600',
    startBtn: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    ringFocus: 'focus:ring-emerald-500 focus:border-emerald-500',
    accentText: 'text-emerald-700 dark:text-emerald-300'
  },
  quiz: {
    badgeBg: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950 dark:text-purple-300 dark:border-purple-800',
    heroGradient: 'from-purple-900 via-indigo-900 to-violet-800',
    pillActive: 'bg-purple-700 text-white border-purple-700 shadow-sm',
    subPillActive: 'bg-indigo-600 text-white border-indigo-600',
    startBtn: 'bg-purple-600 hover:bg-purple-700 text-white',
    ringFocus: 'focus:ring-purple-500 focus:border-purple-500',
    accentText: 'text-purple-700 dark:text-purple-300'
  }
};

export default function CatalogBrowser({
  kind = 'mock',
  title,
  subtitle,
  papers,
  searchQuery,
  onSearchChange,
  selectedCategory,
  onCategoryChange,
  selectedSubCategory,
  onSubCategoryChange,
  onClearFilters,
  user,
  cartStatus = {},
  onStartPaper,
  onAddToCart,
  onRemoveFromCart,
  onSubscribePaper
}) {
  const theme = THEMES[kind] || THEMES.mock;
  const navigate = useNavigate();
  const [accessFilter, setAccessFilter] = useState('all'); // all | free | unlocked | premium
  const [sortBy, setSortBy] = useState('smart'); // smart | name | duration | questions | price
  const [viewMode, setViewMode] = useState('grouped'); // grouped | grid
  const [collapsedCategories, setCollapsedCategories] = useState({});
  const [accessRefresh, setAccessRefresh] = useState(0);
  const [unlockState, setUnlockState] = useState(null); // { paper, loading, error, options }
  const [checkoutBusy, setCheckoutBusy] = useState('');
  const [checkoutError, setCheckoutError] = useState('');

  const accessVersion = useCommercialAccessVersion();
  const uid = user?.uid;
  const [freshAccess, setFreshAccess] = useState(null);

  useEffect(() => {
    setFreshAccess(null);

    if (!uid) return;

    let live = true;
    let running = false;
    let lastCheckedAt = 0;

    async function refresh() {
      if (!live || running) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

      running = true;

      try {
        const eligible = papers.filter(
          paper => !paper.isFree && !paper.classificationReview
        );

        const merged = {};
        for (let i = 0; i < eligible.length; i += 100) {
          if (!live) return;
          const chunk = eligible.slice(i, i + 100).map(paper => paper.id);
          const batchResult = await evaluateAccessBatch({
            resourceType: kind,
            resourceIds: chunk
          });
          if (batchResult && typeof batchResult === 'object') {
            Object.assign(merged, batchResult);
          }
        }

        lastCheckedAt = Date.now();
        if (live) {
          setFreshAccess({
            uid,
            kind,
            version: accessVersion,
            refresh: accessRefresh,
            status: merged
          });
        }
      } catch {
        if (live) setFreshAccess(null);
      } finally {
        running = false;
      }
    }

    refresh();

    const interval = setInterval(refresh, 60000);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheckedAt >= 60000) {
        refresh();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisible);
    }

    return () => {
      live = false;
      clearInterval(interval);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisible);
      }
    };
  }, [uid, kind, papers, accessVersion, accessRefresh]);

  const purchasedStatus = useMemo(() => {
    if (!uid ||
        freshAccess?.uid !== uid ||
        freshAccess?.kind !== kind ||
        freshAccess?.version !== accessVersion ||
        freshAccess?.refresh !== accessRefresh) {
      return {};
    }

    return freshAccess.status || {};
  }, [uid, kind, freshAccess, accessVersion, accessRefresh]);

  const categorySummaries = useMemo(() => buildCategorySummary(papers), [papers]);

  const activeCategoryObj = useMemo(
    () => categorySummaries.find((c) => c.name === selectedCategory),
    [categorySummaries, selectedCategory]
  );

  const subCategories = activeCategoryObj?.subCategories || [];

  const localMetaByName = useMemo(() => {
    const map = new Map();
    for (const p of papers) {
      map.set(p.originalName, readLocalAttemptMeta(p.originalName, kind));
    }
    return map;
  }, [papers, kind]);

  const stats = useMemo(() => {
    const free = papers.filter((p) => p.isFree).length;
    const unlocked = papers.filter((p) => p.isFree || purchasedStatus[p.id]).length;
    return { total: papers.length, categories: categorySummaries.length, free, unlocked };
  }, [papers, categorySummaries, purchasedStatus]);

  const filteredPapers = useMemo(() => {
    let list = [...papers];

    if (selectedCategory !== 'all') {
      list = list.filter((p) => (p.autoCategory || p.category) === selectedCategory);
    }
    if (selectedSubCategory !== 'all') {
      list = list.filter((p) => (p.autoSubCategory || p.subCategory) === selectedSubCategory);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter((p) =>
        `${p.displayName} ${p.autoCategory} ${p.autoSubCategory} ${p.originalName}`.toLowerCase().includes(q)
      );
    }

    if (accessFilter === 'free') list = list.filter((p) => p.isFree);
    else if (accessFilter === 'unlocked') list = list.filter((p) => p.isFree || purchasedStatus[p.id]);
    else if (accessFilter === 'premium') list = list.filter((p) => !p.isFree);

    list.sort((a, b) => {
      if (sortBy === 'name') return (a.displayName || '').localeCompare(b.displayName || '');
      if (sortBy === 'duration') return (b.duration || 0) - (a.duration || 0);
      if (sortBy === 'questions') return (b.totalQuestions || 0) - (a.totalQuestions || 0);
      if (sortBy === 'price') return (a.isFree ? 0 : a.price || 0) - (b.isFree ? 0 : b.price || 0);

      // Smart sort: in-progress first, then free/unlocked, then title
      const metaA = localMetaByName.get(a.originalName);
      const metaB = localMetaByName.get(b.originalName);
      const progScore = (metaB?.inProgress ? 1 : 0) - (metaA?.inProgress ? 1 : 0);
      if (progScore !== 0) return progScore;
      const accessA = a.isFree || purchasedStatus[a.id] ? 1 : 0;
      const accessB = b.isFree || purchasedStatus[b.id] ? 1 : 0;
      if (accessA !== accessB) return accessB - accessA;
      if (a.isFree !== b.isFree) return a.isFree ? -1 : 1;
      return (a.displayName || '').localeCompare(b.displayName || '');
    });

    return list;
  }, [papers, selectedCategory, selectedSubCategory, searchQuery, accessFilter, sortBy, purchasedStatus, localMetaByName]);

  const groupedSections = useMemo(() => groupPapersByCategory(filteredPapers), [filteredPapers]);

  const toggleCollapse = (category) => {
    setCollapsedCategories((prev) => ({ ...prev, [category]: !prev[category] }));
  };

  const hasActiveFilters = searchQuery || selectedCategory !== 'all' || selectedSubCategory !== 'all' || accessFilter !== 'all';

  // Server-side unlock recommendations for one locked paper. The browser never
  // sends a price; the amount is resolved by SubscriptionX when the order is
  // created.
  const openUnlock = async (paper, event) => {
    event?.stopPropagation?.();
    if (!user) {
      navigate('/login');
      return;
    }
    setCheckoutError('');
    setUnlockState({ paper, loading: true, error: '', options: [], message: '' });
    try {
      const result = await fetchUnlockOptions({
        resourceType: kind,
        resourceId: paper.id,
        category: paper.category,
        subject: paper.subject
      });
      setUnlockState({
        paper,
        loading: false,
        error: '',
        options: result.options || [],
        message: result.message || ''
      });
    } catch (failure) {
      setUnlockState({ paper, loading: false, error: failure.message || 'Unlock options are unavailable', options: [], message: '' });
    }
  };

  const sendUnlockRequest = async () => {
    if (!unlockState || unlockState.requestBusy || unlockState.requestSent) return;
    const id = unlockState.paper.id;
    const update = state => setUnlockState(current => current?.paper.id === id ? {...current,...state} : current);
    update({requestBusy:true,requestError:''});
    try {
      await requestExamAccess(kind, id);
      update({requestBusy:false,requestSent:true});
    } catch (failure) {
      update({requestBusy:false,requestError:failure.message || 'Could not send your request. Please retry.'});
    }
  };

  const closeUnlock = () => {
    setUnlockState(null);
    setCheckoutError('');
    setCheckoutBusy('');
  };

  const buyOption = async (option) => {
    if (!unlockState || checkoutBusy) return;
    if (!user) {
      navigate('/login');
      return;
    }
    const paper = unlockState.paper;
    setCheckoutError('');
    setCheckoutBusy(`${option.kind}:${option.id}`);
    try {
      let order;
      try {
        order = await createSubscriptionOrder(
          option.kind === 'individual'
            ? { itemType: 'individual', resourceType: kind, itemId: paper.id }
            : { itemType: option.kind, itemId: option.id }
        );
      } catch (orderError) {
        setCheckoutError(orderError.message || 'This option is not available right now.');
        return;
      }

      if (order.free) {
        setAccessRefresh(previous => previous + 1);
        closeUnlock();
        return;
      }

      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) throw new Error('Payment gateway could not be loaded. Please try again.');

      const razorpay = new window.Razorpay({
        key: order.keyId,
        amount: order.amountPaise,
        currency: order.currency || 'INR',
        name: 'Onlibry',
        description: order.itemName,
        order_id: order.razorpayOrderId,
        prefill: { name: user.displayName || '', email: user.email || '' },
        notes: { itemType: order.itemType, itemId: order.itemId },
        theme: { color: '#16a34a' },
        handler: async (response) => {
          try {
            await verifySubscriptionPayment({
              orderId: order.id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpayOrderId: response.razorpay_order_id,
              razorpaySignature: response.razorpay_signature
            });
            setAccessRefresh(previous => previous + 1);
            setCheckoutBusy('');
            closeUnlock();
          } catch (verificationError) {
            console.error('Unlock verification error:', verificationError);
            setCheckoutError(`Payment received (${response.razorpay_payment_id}). Activation is being verified. If access does not appear within a minute, contact support with this payment id.`);
            setCheckoutBusy('');
          }
        },
        modal: { ondismiss: () => setCheckoutBusy('') }
      });

      razorpay.on('payment.failed', (response) => {
        setCheckoutError(response?.error?.description || 'Payment failed. No money should be deducted for a failed attempt.');
        setCheckoutBusy('');
      });

      razorpay.open();
    } catch (failure) {
      setCheckoutError(failure.message || 'Checkout could not be started.');
      setCheckoutBusy('');
    }
  };

  const renderCard = (paper) => {
    const isPurchased = purchasedStatus[paper.id];
    const inCart = cartStatus[paper.id];
    const isFree = paper.isFree;
    const hasAccess = isFree || isPurchased;
    const localMeta = localMetaByName.get(paper.originalName);
    const priceLabel = paper.classificationReview || !(paper.price > 0) ? 'Administrator review' : '₹'+paper.price;

    return (
      <article
        key={paper.id}
        onClick={() => onStartPaper(paper)}
        className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md cursor-pointer dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
      >
        <div>
          <div className="flex flex-wrap items-center justify-between gap-1.5 mb-2">
            <div className="flex flex-wrap items-center gap-1">
              <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${theme.badgeBg}`}>
                {paper.autoCategory}
              </span>
              {paper.autoSubCategory && (
                <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {paper.autoSubCategory}
                </span>
              )}
              {paper.yearTag && (
                <span className="inline-flex items-center rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                  {paper.yearTag}
                </span>
              )}
            </div>

            {isFree ? (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                Free
              </span>
            ) : hasAccess ? (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                <Unlock size={10} /> Paid · Unlocked · {priceLabel}
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                {priceLabel}
              </span>
            )}
          </div>

          <h3 className="text-sm font-bold text-slate-900 line-clamp-2 leading-snug mb-2 group-hover:text-slate-700 dark:text-slate-100 dark:group-hover:text-slate-200" title={paper.displayName}>
            {paper.displayName}
          </h3>

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mb-3 dark:text-slate-400">
            <span className="inline-flex items-center gap-1 rounded bg-slate-50 px-1.5 py-0.5 dark:bg-slate-800">
              <Clock size={11} /> {paper.duration} min
            </span>
            {paper.totalQuestions > 0 && (
              <span className="inline-flex items-center gap-1 rounded bg-slate-50 px-1.5 py-0.5 dark:bg-slate-800">
                <BookOpen size={11} /> {paper.totalQuestions} Qs
              </span>
            )}
            <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
              +{paper.positiveMark}
            </span>
            <span className="rounded bg-rose-50 px-1.5 py-0.5 font-medium text-rose-700 dark:bg-rose-950 dark:text-rose-300">
              -{paper.negativeMark}
            </span>
          </div>

          {(localMeta?.inProgress || localMeta?.lastResult) && (
            <div className="mb-3 flex flex-wrap gap-1.5">
              {localMeta.inProgress && (
                <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                  <RotateCcw size={10} /> In Progress ({localMeta.inProgress.answeredCount} ans)
                </span>
              )}
              {localMeta.lastResult && (
                <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-semibold text-blue-800">
                  <Award size={10} /> Last: {localMeta.lastResult.correct}/{localMeta.lastResult.total}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex gap-2 pt-2 border-t border-slate-100 dark:border-slate-800" onClick={(e) => e.stopPropagation()}>
          {hasAccess ? (
            <button
              onClick={() => onStartPaper(paper)}
              className={`flex-1 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition ${theme.startBtn}`}
            >
              {localMeta?.inProgress ? <RotateCcw size={13} /> : <Play size={13} />}
              {localMeta?.inProgress ? 'Resume' : kind === 'quiz' ? 'Start Quiz' : 'Start Test'}
            </button>
          ) : (
            <>
              <button
                onClick={(e) => openUnlock(paper, e)}
                className="flex-1 py-2 bg-orange-500 hover:bg-orange-600 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition"
              >
                <Lock size={13} /> Unlock / Pro
              </button>
              {(onAddToCart || onRemoveFromCart) && (
                <button
                  onClick={inCart ? (e) => onRemoveFromCart(paper.id, e) : (e) => onAddToCart(paper, e)}
                  disabled={!inCart && (paper.classificationReview || !(paper.price > 0))}
                  title={inCart ? 'Remove from cart' : 'Add to cart'}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 rounded-xl flex items-center justify-center transition dark:bg-slate-800 dark:hover:bg-slate-700"
                >
                  {inCart ? <Trash2 size={14} className="text-red-500" /> : <ShoppingCart size={14} className="text-slate-700" />}
                </button>
              )}
            </>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="py-3 md:py-6 space-y-5 text-slate-900 dark:text-slate-100">
      {/* Hero Summary */}
      <div className={`rounded-2xl bg-gradient-to-r ${theme.heroGradient} p-5 md:p-6 text-white shadow-lg`}>
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold backdrop-blur-sm mb-2">
              <Sparkles size={12} /> Auto-Categorized Exam Library
            </div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight">{title}</h1>
            <p className="text-xs md:text-sm text-white/80 mt-1">{subtitle}</p>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:gap-3 text-center">
            <div className="rounded-xl bg-white/10 px-3 py-2 backdrop-blur-sm">
              <div className="text-lg md:text-xl font-bold">{stats.total}</div>
              <div className="text-[10px] uppercase tracking-wider text-white/75">Total</div>
            </div>
            <div className="rounded-xl bg-white/10 px-3 py-2 backdrop-blur-sm">
              <div className="text-lg md:text-xl font-bold">{stats.categories}</div>
              <div className="text-[10px] uppercase tracking-wider text-white/75">Categories</div>
            </div>
            <div className="rounded-xl bg-white/10 px-3 py-2 backdrop-blur-sm">
              <div className="text-lg md:text-xl font-bold">{stats.unlocked}</div>
              <div className="text-[10px] uppercase tracking-wider text-white/75">Unlocked</div>
            </div>
          </div>
        </div>
      </div>

      {/* Search & Controls */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm space-y-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col lg:flex-row gap-2.5">
          <div className="flex-1 relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={`Search ${kind === 'quiz' ? 'quizzes' : 'mock tests'}, exams, subjects...`}
              className={`w-full pl-9 pr-8 py-2 text-sm bg-white text-slate-900 border border-slate-300 rounded-xl placeholder:text-slate-400 focus:outline-none focus:ring-2 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 ${theme.ringFocus}`}
            />
            {searchQuery && (
              <button onClick={() => onSearchChange('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                <X size={14} />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-800">
              {[
                ['all', 'All'],
                ['free', `Free (${stats.free})`],
                ['unlocked', 'Unlocked'],
                ['premium', 'Pro']
              ].map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setAccessFilter(key)}
                  className={`rounded-lg px-2.5 py-1.5 font-medium transition ${accessFilter === key ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white' : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'}`}
                >
                  {label}
                </button>
              ))}
            </div>

            <select
              aria-label="Sort papers"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="smart">Sort: Smart</option>
              <option value="name">Sort: A–Z</option>
              <option value="duration">Sort: Longest</option>
              <option value="questions">Sort: Most Qs</option>
              <option value="price">Sort: Price</option>
            </select>

            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                title="Category Sections View"
                onClick={() => setViewMode('grouped')}
                className={`rounded-lg p-1.5 ${viewMode === 'grouped' ? 'bg-white shadow-sm dark:bg-slate-700 ' + theme.accentText : 'text-slate-500 dark:text-slate-400'}`}
              >
                <FolderKanban size={15} />
              </button>
              <button
                type="button"
                title="Compact Grid View"
                onClick={() => setViewMode('grid')}
                className={`rounded-lg p-1.5 ${viewMode === 'grid' ? 'bg-white shadow-sm dark:bg-slate-700 ' + theme.accentText : 'text-slate-500 dark:text-slate-400'}`}
              >
                <LayoutGrid size={15} />
              </button>
            </div>
          </div>
        </div>

        {/* Always-Visible Automated Category Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 shrink-0 mr-1 dark:text-slate-400">
            <Filter size={12} /> Categories:
          </span>
          <button
            onClick={() => onCategoryChange('all')}
            className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition ${
              selectedCategory === 'all' ? theme.pillActive : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
            }`}
          >
            All ({papers.length})
          </button>
          {categorySummaries.map((cat) => (
            <button
              key={cat.name}
              onClick={() => onCategoryChange(cat.name)}
              className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition ${
                selectedCategory === cat.name ? theme.pillActive : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              {cat.name} ({cat.total})
            </button>
          ))}
        </div>

        {/* Sub-categories when a category is selected */}
        {subCategories.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 mr-1 dark:text-slate-400">
              <Layers size={11} /> Topics:
            </span>
            <button
              onClick={() => onSubCategoryChange('all')}
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                selectedSubCategory === 'all' ? theme.subPillActive : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              All Topics
            </button>
            {subCategories.map((sub) => (
              <button
                key={sub}
                onClick={() => onSubCategoryChange(sub)}
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                  selectedSubCategory === sub ? theme.subPillActive : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {sub}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Results Header */}
      <div className="flex items-center justify-between text-xs text-slate-500 px-1 dark:text-slate-400">
        <span>
          Showing <strong className="text-slate-800 dark:text-slate-100">{filteredPapers.length}</strong> {kind === 'quiz' ? 'quizzes' : 'mock tests'}
          {selectedCategory !== 'all' ? ` in ${selectedCategory}` : ` across ${groupedSections.length} categories`}
        </span>
        {hasActiveFilters && (
          <button
            onClick={() => {
              setAccessFilter('all');
              onClearFilters();
            }}
            className="font-semibold text-rose-600 hover:underline"
          >
            Reset all filters
          </button>
        )}
      </div>

      {/* Empty State */}
      {filteredPapers.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900">
          <p className="text-sm font-medium text-slate-600 mb-3 dark:text-slate-300">No matching {kind === 'quiz' ? 'quizzes' : 'mock tests'} found.</p>
          <button
            onClick={() => {
              setAccessFilter('all');
              onClearFilters();
            }}
            className={`px-4 py-2 rounded-xl text-xs font-semibold ${theme.startBtn}`}
          >
            Show All
          </button>
        </div>
      )}

      {/* Category-Grouped View */}
      {filteredPapers.length > 0 && viewMode === 'grouped' && selectedCategory === 'all' ? (
        <div className="space-y-6">
          {groupedSections.map((group) => {
            const isCollapsed = !!collapsedCategories[group.category];
            return (
              <section key={group.category} className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 md:p-4 dark:border-slate-800 dark:bg-slate-900/60">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <button
                    type="button"
                    onClick={() => toggleCollapse(group.category)}
                    className="flex items-center gap-2 text-left"
                  >
                    {isCollapsed ? <ChevronRight size={18} className="text-slate-500 dark:text-slate-400" /> : <ChevronDown size={18} className="text-slate-500 dark:text-slate-400" />}
                    <h2 className="text-base md:text-lg font-bold text-slate-900 dark:text-slate-100">{group.category}</h2>
                    <span className="rounded-full bg-white border border-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {group.items.length}
                    </span>
                    {group.freeCount > 0 && (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                        {group.freeCount} Free
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onCategoryChange(group.category)}
                    className={`text-xs font-semibold hover:underline ${theme.accentText}`}
                  >
                    Filter only {group.category} →
                  </button>
                </div>
                {!isCollapsed && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                    {group.items.map(renderCard)}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        filteredPapers.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
            {filteredPapers.map(renderCard)}
          </div>
        )
      )}
      {unlockState && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-3 sm:items-center"
          onClick={closeUnlock}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Unlock this {kind === 'quiz' ? 'quiz' : 'mock test'}</h2>
                <p className="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">{unlockState.paper.displayName}</p>
              </div>
              <button onClick={closeUnlock} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Close">
                <X size={18} />
              </button>
            </div>

            {unlockState.loading && <p className="py-6 text-center text-sm text-slate-500">Loading unlock options…</p>}

            {!unlockState.loading && unlockState.error && (
              <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{unlockState.error}</p>
            )}

            {!unlockState.loading && !unlockState.error && unlockState.options.length === 0 && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100">
                <h3 className="font-semibold">Want to unlock this {kind === 'mock' ? 'mock test' : 'quiz'}?</h3>
                <p className="mt-1 text-xs">Ask the admin to make it available for purchase or include it in a plan.</p>
                {unlockState.requestSent ? <p role="status" className="mt-3 text-sm font-semibold">Request sent to admin.</p>
                  : <button type="button" onClick={sendUnlockRequest} disabled={unlockState.requestBusy}
                    className="mt-3 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60">
                    {unlockState.requestBusy ? 'Sending request…' : 'Request Admin'}
                  </button>}
                {unlockState.requestError && <p role="alert" className="mt-2 text-xs text-red-700">{unlockState.requestError}</p>}
              </div>
            )}

            {!unlockState.loading && unlockState.options.length > 0 && (
              <div className="space-y-2">
                {unlockState.options.map((option) => (
                  <div key={`${option.kind}:${option.id}`} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{option.name}</p>
                      <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {option.kind === 'individual' ? 'This item only' : option.kind === 'package' ? 'Package' : 'Plan'} · {option.validity}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 dark:text-slate-100">₹{Number(option.price || 0).toLocaleString('en-IN')}</span>
                      <button
                        onClick={() => buyOption(option)}
                        disabled={Boolean(checkoutBusy)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60 ${theme.startBtn}`}
                      >
                        {checkoutBusy === `${option.kind}:${option.id}` ? 'Opening…' : 'Buy'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {checkoutError && (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">{checkoutError}</p>
            )}

            <button
              onClick={() => { closeUnlock(); navigate('/subscriptionx'); }}
              className="mt-4 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              View all plans & packages
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
