import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, Calendar, Clock, Eye, RefreshCw, Search, Users } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { adminApiFetch } from '../../services/adminApiClient.js';

function formatDuration(totalSeconds) {
  const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (sec < 60) return `${sec}s`;
  const hours = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  if (hours > 0) return `${hours}h ${mins}m`;
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

function istDateInput(offsetDays = 0) {
  const ms = Date.now() + offsetDays * 86400000 + 19800000;
  return new Date(ms).toISOString().slice(0, 10);
}

export default function ContentAnalyticsPanel({ kind = 'blog', itemLabel = 'Post', onAnalyticsLoaded }) {
  const { user } = useAuth();
  const [preset, setPreset] = useState('30d');
  const [fromDate, setFromDate] = useState(() => istDateInput(-30));
  const [toDate, setToDate] = useState(() => istDateInput(0));
  const [applied, setApplied] = useState(() => ({ preset: '30d', fromDate: istDateInput(-30), toDate: istDateInput(0) }));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [subTab, setSubTab] = useState('posts');
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 20;

  const load = useCallback(async (range) => {
    if (!user) return;
    setLoading(true);
    setError('');
    try {
      const token = await user.getIdToken();
      const params = new URLSearchParams({ action: 'admin_content_analytics', kind });
      if (range.preset === 'all') {
        params.set('from', 'all');
        params.set('to', String(Date.now()));
      } else {
        if (range.fromDate) params.set('from', String(Date.parse(range.fromDate + 'T00:00:00+05:30')));
        if (range.toDate) params.set('to', String(Date.parse(range.toDate + 'T23:59:59.999+05:30')));
      }
      const response = await adminApiFetch('/api/loggerx?' + params.toString(), {
        headers: { Authorization: 'Bearer ' + token },
        cache: 'no-store'
      }, { module: kind === 'blog' ? 'BloggerX Analytics' : 'CurrentAffairsX Analytics' });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.error || 'Failed to load analytics');
      setData(json);
      if (typeof onAnalyticsLoaded === 'function') onAnalyticsLoaded(json);
    } catch (e) {
      setError(e.message || 'Failed to load analytics');
    } finally {
      setLoading(false);
    }
  }, [user, kind, onAnalyticsLoaded]);

  useEffect(() => {
    load(applied);
  }, [load, applied]);

  const applyPreset = (nextPreset) => {
    setPreset(nextPreset);
    if (nextPreset === 'all') {
      const next = { preset: 'all', fromDate: '', toDate: '' };
      setFromDate('');
      setToDate('');
      setApplied(next);
      return;
    }
    const days = nextPreset === '7d' ? -7 : nextPreset === '90d' ? -90 : -30;
    const f = istDateInput(days);
    const t = istDateInput(0);
    setFromDate(f);
    setToDate(t);
    setApplied({ preset: nextPreset, fromDate: f, toDate: t });
  };

  const applyCustomRange = (e) => {
    e.preventDefault();
    setPreset('custom');
    setApplied({ preset: 'custom', fromDate, toDate });
  };

  const filteredPosts = useMemo(() => {
    const list = data?.byPost || [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(p =>
      String(p.title || '').toLowerCase().includes(q) ||
      String(p.slug || '').toLowerCase().includes(q)
    );
  }, [data, search]);

  const byDate = data?.byDate || [];
  const summary = data?.summary || {};
  const totalPages = Math.max(1, Math.ceil(filteredPosts.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pagedPosts = filteredPosts.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  useEffect(() => {
    setPage(0);
  }, [search, applied, subTab]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap gap-2">
          {[['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['90d', 'Last 90 days'], ['all', 'All time']].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => applyPreset(id)}
              className={'rounded-lg border px-3 py-1.5 text-sm font-medium ' + (preset === id ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50')}
            >
              {label}
            </button>
          ))}
        </div>

        <form onSubmit={applyCustomRange} className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-xs text-slate-600">
            From (IST)
            <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          </label>
          <label className="grid gap-1 text-xs text-slate-600">
            To (IST)
            <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          </label>
          <button type="submit" className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-800">
            Apply
          </button>
          <button type="button" onClick={() => load(applied)} disabled={loading} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            <RefreshCw size={15} /> Refresh
          </button>
        </form>
      </div>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {loading && !data ? (
        <div className="h-32 animate-pulse rounded-xl bg-slate-100" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center gap-1.5 text-xs text-slate-500"><Eye size={14} /> Total Views</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">{summary.views ?? 0}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center gap-1.5 text-xs text-slate-500"><Clock size={14} /> Time Spent</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">{formatDuration(summary.timeSpentSeconds)}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center gap-1.5 text-xs text-slate-500"><Clock size={14} /> Avg Time / View</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">{formatDuration(summary.avgTimeSeconds)}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center gap-1.5 text-xs text-slate-500"><Users size={14} /> Unique Readers</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">{summary.uniqueReaders ?? 0}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center gap-1.5 text-xs text-slate-500"><BarChart3 size={14} /> Active {itemLabel}s</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">{summary.activePosts ?? 0}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSubTab('posts')}
                className={'rounded-lg border px-3 py-1.5 text-sm font-medium ' + (subTab === 'posts' ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300 bg-white text-slate-700')}
              >
                {itemLabel}-wise ({filteredPosts.length})
              </button>
              <button
                type="button"
                onClick={() => setSubTab('dates')}
                className={'rounded-lg border px-3 py-1.5 text-sm font-medium ' + (subTab === 'dates' ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300 bg-white text-slate-700')}
              >
                <span className="inline-flex items-center gap-1.5"><Calendar size={14} /> Date-wise ({byDate.length})</span>
              </button>
            </div>
            {subTab === 'posts' && (
              <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5">
                <Search size={15} className="text-slate-400" />
                <input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder={`Search ${itemLabel.toLowerCase()}s...`}
                  className="text-sm outline-none"
                />
              </div>
            )}
          </div>

          {subTab === 'posts' ? (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-3">{itemLabel}</th>
                    <th className="px-4 py-3 text-right">Views</th>
                    <th className="px-4 py-3 text-right">Time Spent</th>
                    <th className="px-4 py-3 text-right">Avg Time</th>
                    <th className="px-4 py-3 text-right">Readers</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedPosts.map(row => (
                    <tr key={row.key} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{row.title}</div>
                        <div className="text-xs text-slate-500">{row.path}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold">{row.views}</td>
                      <td className="px-4 py-3 text-right">{formatDuration(row.timeSpentSeconds)}</td>
                      <td className="px-4 py-3 text-right text-slate-600">{formatDuration(row.avgTimeSeconds)}</td>
                      <td className="px-4 py-3 text-right text-slate-600">{row.uniqueReaders}</td>
                    </tr>
                  ))}
                  {!filteredPosts.length && (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No analytics events in this date range.</td></tr>
                  )}
                </tbody>
              </table>
              {filteredPosts.length > PAGE_SIZE && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-3 text-sm text-slate-600">
                  <span>
                    Showing {safePage * PAGE_SIZE + 1}–{Math.min((safePage + 1) * PAGE_SIZE, filteredPosts.length)} of {filteredPosts.length}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safePage === 0}
                      onClick={() => setPage(p => Math.max(0, p - 1))}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <span>Page {safePage + 1} of {totalPages}</span>
                    <button
                      type="button"
                      disabled={safePage + 1 >= totalPages}
                      onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Date (IST)</th>
                    <th className="px-4 py-3 text-right">Views</th>
                    <th className="px-4 py-3 text-right">Time Spent</th>
                    <th className="px-4 py-3 text-right">Avg Time</th>
                    <th className="px-4 py-3 text-right">Unique Readers</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {byDate.map(row => (
                    <tr key={row.date} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-900">{row.date}</td>
                      <td className="px-4 py-3 text-right font-semibold">{row.views}</td>
                      <td className="px-4 py-3 text-right">{formatDuration(row.timeSpentSeconds)}</td>
                      <td className="px-4 py-3 text-right text-slate-600">{formatDuration(row.avgTimeSeconds)}</td>
                      <td className="px-4 py-3 text-right text-slate-600">{row.uniqueReaders}</td>
                    </tr>
                  ))}
                  {!byDate.length && (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No date-wise analytics in this date range.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
