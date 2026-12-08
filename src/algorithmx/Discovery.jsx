import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Sparkles, MoreVertical, EyeOff, Bookmark, Star, BookOpen,
  HelpCircle, Newspaper, BellRing, Globe, FileText, Check,
  ExternalLink, Layers
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { sendToLoggerX } from '../services/loggerService';
import { guestState, updateGuestPreferences } from './guest';
import { categoryActivity } from './activity';
import { clearDiscovery, requestAlgorithm, useDiscovery } from './service';
import CategoryFolderBrowser from './CategoryFolderBrowser';
import { saveFileToD1, removeSavedFileFromD1, getUserSavedFromD1 } from '../services/d1Service';
import { logSavedFile, syncSingleSavedFileState } from '../services/loggerService';

const TYPE_CONFIG = {
  file: { label: 'File', icon: FileText, color: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  mock: { label: 'Mock Test', icon: HelpCircle, color: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  quiz: { label: 'Quiz', icon: HelpCircle, color: 'bg-sky-50 text-sky-800 border-sky-200' },
  blog: { label: 'Article', icon: Globe, color: 'bg-purple-50 text-purple-800 border-purple-200' },
  notice: { label: 'Exam Update', icon: BellRing, color: 'bg-rose-50 text-rose-800 border-rose-200' },
  current_affairs: { label: 'Current Affairs', icon: Newspaper, color: 'bg-amber-50 text-amber-800 border-amber-200' }
};

const tabs = ['For You', 'All Files', 'Categories', 'Latest', 'Trending'];
const itemKey = item => (item.type || 'file') + ':' + item.id;

function RecommendationCard({ item, scope, onHide, feedback }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const menuRef = useRef(null);

  const typeInfo = TYPE_CONFIG[item.type] || TYPE_CONFIG.file;
  const TypeIcon = typeInfo.icon;

  // Close three-dot menu on click outside
  useEffect(() => {
    if (!menuOpen) return;
    function handleClickOutside(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [menuOpen]);

  // Check saved status for file recommendations
  useEffect(() => {
    let active = true;
    if (user && item.type === 'file' && item.id) {
      getUserSavedFromD1(user.uid).then(result => {
        if (active && result?.success && result.saved) {
          setIsSaved(result.saved.some(s => s.file_id === item.id));
        }
      }).catch(() => {});
    }
    return () => { active = false; };
  }, [user, item.type, item.id]);

  const handleSaveToggle = async (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (!user) {
      navigate('/login', { state: { from: { pathname: '/files' } } });
      return;
    }
    if (isSaving || item.type !== 'file') return;
    setIsSaving(true);
    try {
      if (isSaved) {
        const result = await removeSavedFileFromD1(user.uid, item.id, item.name);
        if (result?.success) {
          setIsSaved(false);
          logSavedFile({ fileId: item.id, fileName: item.name, category: item.category }, 'unsaved');
          syncSingleSavedFileState({ fileId: item.id, fileName: item.name, category: item.category, isSaved: false });
        }
      } else {
        const result = await saveFileToD1(user.uid, item.id, item.name);
        if (result?.success) {
          setIsSaved(true);
          logSavedFile({ fileId: item.id, fileName: item.name, category: item.category }, 'saved');
          syncSingleSavedFileState({ fileId: item.id, fileName: item.name, category: item.category, isSaved: true });
        }
      }
    } finally {
      setIsSaving(false);
      setMenuOpen(false);
    }
  };

  const handleCopyLink = (e) => {
    e.stopPropagation();
    try {
      const fullUrl = new URL(item.path, window.location.origin).href;
      navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      setTimeout(() => {
        setCopied(false);
        setMenuOpen(false);
      }, 1500);
    } catch {
      setMenuOpen(false);
    }
  };

  const priceBadge = () => {
    if (item.type !== 'file') return null;
    const price = item.price;
    const isPremium = item.is_premium === 1 || item.is_premium === true;
    if (price === 0 || (!price && !isPremium)) {
      return <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-md bg-emerald-100 text-emerald-800">Free</span>;
    }
    if (price > 0) {
      return <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-md bg-orange-100 text-orange-800">₹{price}</span>;
    }
    if (isPremium) {
      return <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-md bg-amber-100 text-amber-800">Premium</span>;
    }
    return null;
  };

  return (
    <article className="bg-white rounded-xl border border-slate-200 hover:border-emerald-300 shadow-xs hover:shadow-md transition-all flex flex-col justify-between overflow-hidden relative group">
      {/* Top Header: Badge, Price, Three-dot Menu */}
      <div className="p-3.5 pb-2">
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md border ${typeInfo.color}`}>
              <TypeIcon size={12} />
              <span>{typeInfo.label}</span>
            </span>
            {priceBadge()}
          </div>

          {/* Three-Dot Menu */}
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen(!menuOpen)}
              className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md transition"
              aria-label="Options"
              title="More options"
            >
              <MoreVertical size={16} />
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-1 w-44 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg z-30 text-xs space-y-1">
                {feedback && (
                  <button
                    type="button"
                    onClick={() => { setMenuOpen(false); onHide(item); }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 text-slate-700 hover:text-red-700 hover:bg-red-50 rounded-lg transition text-left"
                  >
                    <EyeOff size={14} className="text-slate-400" />
                    <span>Not interested</span>
                  </button>
                )}

                {item.type === 'file' && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleSaveToggle}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 text-slate-700 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition text-left"
                  >
                    {isSaved ? <Star size={14} className="text-amber-500 fill-amber-500" /> : <Bookmark size={14} className="text-slate-400" />}
                    <span>{isSaved ? 'Remove from saved' : 'Save to library'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 text-slate-700 hover:text-slate-900 hover:bg-slate-50 rounded-lg transition text-left"
                >
                  {copied ? <Check size={14} className="text-emerald-600" /> : <ExternalLink size={14} className="text-slate-400" />}
                  <span>{copied ? 'Link copied!' : 'Copy link'}</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Thumbnail Preview if present */}
        {item.thumbnail && /^https:\/\//.test(item.thumbnail) && (
          <div className="mb-2.5 h-28 w-full bg-slate-50 rounded-lg overflow-hidden flex items-center justify-center border border-slate-100">
            <img
              src={item.thumbnail}
              alt=""
              loading="lazy"
              className="max-h-full max-w-full object-contain"
            />
          </div>
        )}

        {/* Title */}
        <Link
          to={item.path}
          onClick={() => sendToLoggerX('recommendation_click', 'algorithmx', { resource_type: item.type, resource_id: item.id, recommendation_source: scope })}
          className="block font-semibold text-sm text-slate-900 hover:text-emerald-700 line-clamp-2 transition leading-snug mb-2"
          title={item.name}
        >
          {item.name}
        </Link>

        {/* Category / Course / University Tags */}
        <div className="flex flex-wrap items-center gap-1 mb-2">
          {item.category && (
            <span className="text-[10px] font-medium px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded-md truncate max-w-[140px]">
              {item.category}
            </span>
          )}
          {item.course && item.course !== item.category && (
            <span className="text-[10px] font-medium px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded-md truncate max-w-[140px]">
              {item.course}
            </span>
          )}
          {item.university && (
            <span className="text-[10px] font-medium px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded-md truncate max-w-[140px]">
              {item.university}
            </span>
          )}
        </div>

        {/* Reading progress checkpoint */}
        {item.page && item.total && (
          <div className="mb-2 space-y-1">
            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-600 rounded-full transition-all"
                style={{ width: `${Math.min(100, Math.round((item.page / item.total) * 100))}%` }}
              />
            </div>
            <p className="text-[11px] text-emerald-800 font-medium">
              Resume reading · Page {item.page} of {item.total}
            </p>
          </div>
        )}

        {/* Recommendation Reason */}
        {item.reason && (
          <div className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800 bg-emerald-50/80 px-2 py-0.5 rounded-md border border-emerald-100">
            <Sparkles size={11} className="text-emerald-600 shrink-0" />
            <span className="truncate">{item.reason}</span>
          </div>
        )}
      </div>

      {/* Card Action Footer */}
      <div className="p-3 pt-2 border-t border-slate-100 flex items-center gap-2 bg-slate-50/50">
        <Link
          to={item.path}
          onClick={() => sendToLoggerX('recommendation_click', 'algorithmx', { resource_type: item.type, resource_id: item.id, recommendation_source: scope })}
          className="flex-1 py-1.5 px-3 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-semibold text-center transition flex items-center justify-center gap-1.5 shadow-2xs"
        >
          <BookOpen size={13} />
          <span>{item.type === 'mock' || item.type === 'quiz' ? 'Start Test' : 'Open'}</span>
        </Link>

        {item.type === 'file' && (
          <button
            type="button"
            disabled={isSaving}
            onClick={handleSaveToggle}
            className={`p-2 rounded-lg text-xs font-medium transition flex items-center justify-center border ${
              isSaved
                ? 'bg-amber-50 border-amber-300 text-amber-700 hover:bg-amber-100'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
            title={isSaved ? 'Remove from saved' : 'Save for later'}
            aria-label={isSaved ? 'Remove from saved' : 'Save for later'}
          >
            {isSaved ? <Star size={14} className="fill-amber-500 text-amber-500" /> : <Bookmark size={14} />}
          </button>
        )}
      </div>
    </article>
  );
}

function Impression({ item, scope, children }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      sendToLoggerX('content_impression', 'algorithmx', { resource_type: item.type, resource_id: item.id, recommendation_source: scope });
      observer.disconnect();
    }, { threshold: 0.5 });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [item.type, item.id, scope]);
  return <li ref={ref} className="min-w-0 list-none">{children}</li>;
}

export function Shelf({ title, items = [], scope, feedback = false }) {
  const { user } = useAuth();
  const [hidden, setHidden] = useState(() => (user ? [] : guestState().hidden));
  const [error, setError] = useState('');
  const visible = items.filter(item => !hidden.includes(itemKey(item)));
  if (!visible.length) return null;

  async function hide(item) {
    try {
      if (user) {
        await requestAlgorithm('algorithm_feedback', { method: 'POST', requireAuth: true, body: { type: item.type, id: item.id } });
      } else {
        updateGuestPreferences({ hide: itemKey(item) });
      }
      sendToLoggerX('recommendation_dismissed', 'algorithmx', { resource_type: item.type, resource_id: item.id, recommendation_source: scope });
      setHidden(previous => [...previous, itemKey(item)]);
      clearDiscovery();
    } catch {
      setError('Could not save feedback. Try again.');
    }
  }

  return (
    <section className="my-6 min-w-0">
      <div className="flex items-center justify-between mb-3.5">
        <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
          <span>{title}</span>
        </h2>
        <span className="text-xs text-slate-400 font-medium">
          {visible.length} item{visible.length === 1 ? '' : 's'}
        </span>
      </div>

      <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5 p-0 m-0">
        {visible.map(item => (
          <Impression key={itemKey(item)} item={item} scope={scope}>
            <RecommendationCard item={item} scope={scope} onHide={hide} feedback={feedback} />
          </Impression>
        ))}
      </ul>
      {error && <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>}
    </section>
  );
}

function hasActiveAttempt(item, uid) {
  const prefix = item.type === 'quiz' ? 'quiz' : 'exam';
  try {
    const label = 'examenginex_' + prefix;
    const attempt = localStorage.getItem(label + '_attempt_id_' + (uid || 'guest') + '_' + item.id);
    if (!attempt) return false;
    const progress = JSON.parse(localStorage.getItem(label + '_progress_' + item.id) || 'null');
    return !progress?.startTime || !item.duration || Date.now() - Number(progress.startTime) < item.duration * 1000;
  } catch {
    return false;
  }
}

export function HomeDiscovery() {
  const { user } = useAuth();
  const data = useDiscovery('home');
  if (!data?.enabled) return null;

  const exams = data.exams.filter(item => hasActiveAttempt(item, user?.uid)).slice(0, 4);
  const categories = [...new Set(data.recommended.filter(item => item.reason === 'Based on your interests').map(item => item.category).filter(Boolean))];

  const sections = {
    learning: <Shelf title="Continue Learning" items={[...data.reading, ...exams]} scope="home" />,
    recent: <Shelf title="Recently Viewed" items={data.recent.filter(item => !data.reading.some(read => read.id === item.id))} scope="home" />,
    recommended: <Shelf title="Recommended for You" items={data.recommended} scope="home" feedback />,
    trending: <Shelf title="Trending on Onlibry" items={data.trending} scope="home" />,
    interests: categories.length > 0 && (
      <section className="my-5 bg-emerald-50/50 border border-emerald-200 rounded-2xl p-4">
        <h2 className="mb-2.5 text-sm font-bold text-emerald-950 flex items-center gap-1.5">
          <Sparkles size={16} className="text-emerald-700" />
          <span>Explore Your Interests</span>
        </h2>
        <div className="flex flex-wrap gap-2">
          {categories.map(category => (
            <Link
              key={category}
              className="rounded-lg bg-white border border-emerald-300 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 hover:border-emerald-400 transition shadow-2xs"
              onClick={() => categoryActivity(category, 'category_search')}
              to={'/files/search/basic/' + encodeURIComponent(category)}
            >
              {category}
            </Link>
          ))}
        </div>
      </section>
    ),
    latest: <Shelf title="Latest Updates" items={data.latest} scope="home" />
  };

  return (
    <div className="min-w-0 space-y-2">
      {data.sections.map(key => <div key={key}>{sections[key]}</div>)}
    </div>
  );
}

export function FileDiscovery({ children }) {
  const [tab, setTab] = useState('All Files');
  const [windowDays, setWindowDays] = useState(7);
  const [category, setCategory] = useState('');
  const data = useDiscovery('files');
  const trends = useDiscovery(tab === 'Trending' ? 'files' : 'idle', undefined, windowDays, category);

  if (!data?.enabled) return children;

  return (
    <div className="space-y-4">
      {/* Category Tabs */}
      <nav aria-label="Resources" className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
        {tabs.map(name => {
          const active = tab === name;
          return (
            <button
              key={name}
              type="button"
              aria-pressed={active}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                active
                  ? 'bg-emerald-700 text-white shadow-2xs'
                  : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200'
              }`}
              onClick={() => setTab(name)}
            >
              {name}
            </button>
          );
        })}
      </nav>

      <div hidden={tab !== 'All Files'}>{children}</div>

      {tab === 'For You' && (
        <div className="space-y-4">
          <Shelf title="Continue Reading" items={data.reading} scope="files" />
          <Shelf title="Recently Viewed" items={data.recent} scope="files" />
          <Shelf title="Recommended Files" items={data.recommended} scope="files" feedback />
        </div>
      )}

      {/* Integrated Folder Browsing inside Categories Tab */}
      {tab === 'Categories' && (
        <CategoryFolderBrowser
          algorithmData={data}
          trendingCategories={trends?.trending}
        />
      )}

      {tab === 'Latest' && (
        <Shelf title="Latest Files" items={data.latest} scope="files" />
      )}

      {tab === 'Trending' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 bg-slate-50 border border-slate-200 p-3 rounded-xl text-xs">
            <label className="flex items-center gap-2">
              <span className="font-semibold text-slate-700">Time window:</span>
              <select
                value={windowDays}
                onChange={e => setWindowDays(Number(e.target.value))}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
              >
                <option value={1}>Last 24 hours</option>
                <option value={7}>Last 7 days</option>
                <option value={30}>Last 30 days</option>
              </select>
            </label>

            <label className="flex items-center gap-2">
              <span className="font-semibold text-slate-700">Category:</span>
              <select
                value={category}
                onChange={e => { setCategory(e.target.value); categoryActivity(e.target.value); }}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
              >
                <option value="">All categories</option>
                {data.categories.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
          </div>

          {!trends ? (
            <p role="status" className="text-xs text-slate-500 py-4">Loading trending items…</p>
          ) : trends.trending?.length ? (
            <Shelf title="Trending Files" items={trends.trending} scope="files" />
          ) : (
            <div className="border border-dashed border-slate-300 rounded-xl p-8 text-center text-slate-500 text-xs">
              There is insufficient recent engagement for this time window and category selection.
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export function ViewerDiscovery({ id }) {
  const data = useDiscovery('viewer', id);
  if (!data?.recommended?.length) return null;

  return (
    <div className="shrink-0 border-t border-slate-200 p-3 bg-slate-50/70 space-y-2">
      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
        <Sparkles size={14} className="text-emerald-700" />
        <span>Related Resources for This Document</span>
      </div>
      <div className="max-h-72 overflow-y-auto">
        <Shelf title="Related Files" items={data.recommended} scope="viewer" feedback />
      </div>
    </div>
  );
}
