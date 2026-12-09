import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { filePurchasePrice } from '../../lib/content-price.js';
import { Link } from 'react-router-dom';
import { HelpCircle, Newspaper, BellRing, Globe, FileText, Layers, ChevronLeft, ChevronRight } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { sendToLoggerX } from '../services/loggerService';
import { useDiscovery } from './service';

const TYPE_CONFIG = {
  collection: { label: 'Collection', icon: Layers, color: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  file: { label: 'File', icon: FileText, color: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  mock: { label: 'Mock Test', icon: HelpCircle, color: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  quiz: { label: 'Quiz', icon: HelpCircle, color: 'bg-sky-50 text-sky-800 border-sky-200' },
  blog: { label: 'Article', icon: Globe, color: 'bg-purple-50 text-purple-800 border-purple-200' },
  notice: { label: 'Exam Update', icon: BellRing, color: 'bg-rose-50 text-rose-800 border-rose-200' },
  current_affairs: { label: 'Current Affairs', icon: Newspaper, color: 'bg-amber-50 text-amber-800 border-amber-200' }
};

const tabs = ['For You', 'Collections', 'All Files'];
const CollectionsShelf = lazy(() => import('../pages/FileCollections').then(module => ({ default: module.CollectionsShelf })));
const itemKey = item => (item.type || 'file') + ':' + item.id;

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0 });

function filePriceLabel(item) {
  if (item.type !== 'file') return null;
  const price = filePurchasePrice(item);
  return price === null ? 'Price unavailable' : price === 0 ? 'Free' : inr.format(price);
}

function hasActiveAttempt(item, uid) {
  const prefix = item.type === 'quiz' ? 'quiz' : 'exam';
  try {
    const slug = decodeURIComponent(new URL(item.path, window.location.origin).pathname.split('/').pop());
    const attempt = localStorage.getItem(`examenginex_${prefix}_attempt_id_${uid || 'guest'}_${slug}`);
    const progress = JSON.parse(localStorage.getItem(`examenginex_${prefix}_progress_${slug}`) || 'null');
    const startedAt = Number(progress?.startTime);
    return Boolean(attempt && startedAt > 0 && item.duration > 0 && Date.now() < startedAt + item.duration * 1000);
  } catch {
    return false;
  }
}

function HomeShelf({ title, items, learning = false }) {
  const track = useRef(null);
  const [scroll, setScroll] = useState({ back: false, next: false });
  useEffect(() => {
    const list = track.current;
    if (!list) return;
    const measure = () => setScroll({
      back: list.scrollLeft > 1,
      next: list.scrollLeft + list.clientWidth < list.scrollWidth - 1
    });
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    list.addEventListener('scroll', measure, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      list.removeEventListener('scroll', measure);
    };
  }, [items.length]);

  if (!items.length) return null;
  const move = direction => track.current?.scrollBy({ left: direction * track.current.clientWidth, behavior: 'smooth' });
  return (
    <section className="my-5 min-w-0" aria-label={title}>
      <div className="flex items-center justify-between gap-2 pb-2">
        <h2 className="text-base font-bold text-slate-900">{title}</h2>
        {(scroll.back || scroll.next) && <div className="hidden md:flex gap-1">
          <button type="button" aria-label={`Previous ${title} items`} disabled={!scroll.back}
            className="rounded-lg border border-slate-200 p-1 disabled:opacity-30" onClick={() => move(-1)}><ChevronLeft size={17} /></button>
          <button type="button" aria-label={`Next ${title} items`} disabled={!scroll.next}
            className="rounded-lg border border-slate-200 p-1 disabled:opacity-30" onClick={() => move(1)}><ChevronRight size={17} /></button>
        </div>}
      </div>
      <ul ref={track} className="flex list-none snap-x gap-2.5 overflow-x-auto pb-2">
        {items.map(item => {
          const type = TYPE_CONFIG[item.type] || TYPE_CONFIG.file;
          const Icon = type.icon;
          const action = learning
            ? ({ mock: 'Resume test', quiz: 'Resume quiz', file: 'Continue reading' }[item.type] || 'Continue')
            : ({ mock: 'Start test', quiz: 'Start quiz' }[item.type] || 'Explore');
          const detail = learning ? (item.page > 0 ? `Page ${item.page}${item.total ? ` of ${item.total}` : ''}` : '') : filePriceLabel(item);
          return (
            <li key={itemKey(item)} className="w-[min(13.5rem,76vw)] shrink-0 snap-start">
              <Link to={item.path} title={item.name}
                className="flex h-full min-h-28 flex-col gap-1 rounded-xl border border-slate-200 bg-white p-3 hover:border-emerald-400"
                onClick={() => sendToLoggerX('recommendation_click', 'algorithmx', { resource_type: item.type, resource_id: item.id, recommendation_source: 'home' })}>
                <span className="flex items-center gap-1 text-xs text-slate-600"><Icon size={14} /> {type.label}{detail && ` · ${detail}`}</span>
                <span className="line-clamp-2 text-sm font-semibold text-slate-900">{item.name}</span>
                <span className="mt-auto pt-1 text-xs font-semibold text-emerald-700">{action} →</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function HomeDiscovery() {
  const { user } = useAuth();
  const data = useDiscovery('home');
  if (!data?.enabled) return null;

  const exams = data.exams.filter(item => hasActiveAttempt(item, user?.uid)).slice(0, 4);
  return (
    <>
      {data.sections.includes('learning') && <HomeShelf title="Continue Learning" items={[...data.reading, ...exams]} learning />}
      {data.sections.includes('recommended') && <HomeShelf title="Recommended for You" items={data.recommended} />}
    </>
  );
}

export function FileDiscovery({ children }) {
  const [tab, setTab] = useState('For You');
  const data = useDiscovery(tab === 'For You' ? 'files' : 'idle');
  return (
    <section className="min-w-0 space-y-4">
      <h1 className="text-2xl font-bold text-slate-900">Onlibry Library</h1>
      <nav aria-label="Library" className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-3">
        {tabs.map(name => (
          <button key={name} type="button" aria-pressed={tab === name}
            className={`rounded-lg px-3.5 py-2 text-sm font-semibold transition ${tab === name ? 'bg-emerald-700 text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'}`}
            onClick={() => setTab(name)}>{name}</button>
        ))}
        <button type="button" aria-pressed={tab === 'Saved'} className="ml-auto px-2 text-sm font-semibold text-emerald-700"
          onClick={() => setTab('Saved')}>Saved collections</button>
      </nav>
      {tab === 'All Files' ? children :
        <Suspense fallback={<p role="status">Loading collections…</p>}>
          <CollectionsShelf key={tab} algorithm={data} personalized={tab === 'For You'}
            savedOnly={tab === 'Saved'} openCollections={() => setTab('Collections')} />
        </Suspense>}
      {tab === 'All Files' && <div className="flex gap-3 text-sm font-semibold text-emerald-700">
        <Link to="/folders">Browse folders</Link><Link to="/saved-files">Saved files</Link>
      </div>}
    </section>
  );
}
