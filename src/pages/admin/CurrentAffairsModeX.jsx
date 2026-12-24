import React, { useEffect, useState } from 'react';
import {
  RefreshCw, Check, AlertCircle, AlertTriangle, Clock, Layers,
  FileText, ExternalLink, Calendar, CheckCircle2, Info
} from 'lucide-react';
import { auth } from '../../config/firebase';
import { adminApiFetch } from '../../services/adminApiClient.js';

async function api(body) {
  const token = await auth.currentUser.getIdToken(true);
  const r = await adminApiFetch('/api/instagram-autorender?action=current-affairs', {
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { method: 'POST', body: JSON.stringify(body) } : {})
  }, { module: 'InstaPublishX' });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw Error(j?.error || `HTTP ${r.status}`);
  return j.data;
}

const ist = value => value
  ? new Date(value).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short'
    }) + ' IST'
  : '—';

const toneBadge = tone => {
  switch (tone) {
    case 'emerald':
      return 'bg-emerald-100 text-emerald-800 border-emerald-300';
    case 'amber':
      return 'bg-amber-100 text-amber-800 border-amber-300';
    case 'red':
      return 'bg-red-100 text-red-800 border-red-300';
    case 'blue':
      return 'bg-blue-100 text-blue-800 border-blue-300';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-300';
  }
};

export default function CurrentAffairsModeX({refreshKey}) {
  const [data, setData] = useState(null);
  const [mode, setMode] = useState('combined');
  const [time, setTime] = useState('18:00');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState(false);

  async function load() {
    setBusy(true);
    setMsg('');
    setErr(false);
    try {
      const next = await api();
      setData(next);
      setMode(next.settings.mode);
      setTime(next.settings.publishTime);
    } catch (e) {
      setErr(true);
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    load();
  }, [refreshKey]);

  async function save() {
    setBusy(true);
    setMsg('');
    setErr(false);
    try {
      const saved = await api({ action: 'configure', mode, publishTime: time });
      setData(await api());
      setMsg(saved.changed
        ? `Saved successfully. ${saved.cancelled ? `${saved.cancelled} pending individual post${saved.cancelled === 1 ? '' : 's'} cancelled to prevent duplicate publishing.` : 'No legacy jobs required cancellation.'}`
        : 'Current Affairs publishing settings saved.');
    } catch (e) {
      setErr(true);
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  const settings = data?.settings;
  const status = data?.status;

  return (
    <section className="space-y-6 max-w-5xl text-slate-800">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-emerald-100 text-emerald-800 rounded-lg">
              <Layers size={20} />
            </span>
            <h3 className="text-lg font-bold text-slate-900">Current Affairs Publishing Mode</h3>
          </div>
          <p className="text-sm text-slate-500 mt-1">
            In Combined Post mode, Scan Current Affairs Now queues today's published articles for the next scheduler cycle.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={busy}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-50 transition"
        >
          <RefreshCw size={15} className={busy ? 'animate-spin' : ''} />
          Refresh Status
        </button>
      </div>

      {data?.manualScan&&<p role="status" className="text-sm text-slate-700">
        {data.manualScan.status==='queued'
          ? `Combined scan queued for ${data.manualScan.day} (IST).`
          : data.manualScan.status==='failed'
            ? `Combined scan failed: ${data.manualScan.error}`
            : `${data.manualScan.articles} eligible published articles found for ${data.manualScan.day} (IST).`}
      </p>}

      {/* Mode Selection Cards */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Select Publishing Strategy</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Choose whether to aggregate daily articles into one carousel or publish each article separately.
          </p>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          {/* Combined Post Option */}
          <div
            onClick={() => !busy && setMode('combined')}
            className={`cursor-pointer rounded-xl border-2 p-4 transition relative flex flex-col justify-between ${
              mode === 'combined'
                ? 'border-emerald-600 bg-emerald-50/50 shadow-xs'
                : 'border-slate-200 hover:border-slate-300 bg-white'
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                  <input
                    type="radio"
                    name="ca-mode"
                    className="accent-emerald-700 w-4 h-4 cursor-pointer"
                    checked={mode === 'combined'}
                    onChange={() => setMode('combined')}
                    disabled={busy}
                  />
                  Combined Post
                </span>
                <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-emerald-100 text-emerald-800">
                  Recommended
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed mb-3">
                Packages all daily Current Affairs articles into one carousel: <strong>Cover + 1 article per slide + Closing slide</strong>.
              </p>
              <ul className="text-xs text-slate-500 space-y-1">
                <li className="flex items-center gap-1.5">
                  <Check size={13} className="text-emerald-700 shrink-0" />
                  Automatic Part 2, Part 3 if articles exceed slide limit
                </li>
                <li className="flex items-center gap-1.5">
                  <Check size={13} className="text-emerald-700 shrink-0" />
                  Prevents Instagram spam and preserves daily audience reach
                </li>
                <li className="flex items-center gap-1.5">
                  <Check size={13} className="text-emerald-700 shrink-0" />
                  Scheduled daily batch at your chosen IST time
                </li>
              </ul>
            </div>
          </div>

          {/* Individual Post Option */}
          <div
            onClick={() => !busy && setMode('individual')}
            className={`cursor-pointer rounded-xl border-2 p-4 transition relative flex flex-col justify-between ${
              mode === 'individual'
                ? 'border-emerald-600 bg-emerald-50/50 shadow-xs'
                : 'border-slate-200 hover:border-slate-300 bg-white'
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                  <input
                    type="radio"
                    name="ca-mode"
                    className="accent-emerald-700 w-4 h-4 cursor-pointer"
                    checked={mode === 'individual'}
                    onChange={() => setMode('individual')}
                    disabled={busy}
                  />
                  Individual Post
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed mb-3">
                Legacy workflow: each detected article is rendered, composed, approved, and published as its own standalone multi-slide carousel.
              </p>
              <ul className="text-xs text-slate-500 space-y-1">
                <li className="flex items-center gap-1.5 text-slate-600">
                  <Info size={13} className="text-slate-400 shrink-0" />
                  Can publish multiple individual carousels per day
                </li>
                <li className="flex items-center gap-1.5 text-slate-600">
                  <Info size={13} className="text-slate-400 shrink-0" />
                  Subject to daily rate limits and individual approval
                </li>
              </ul>
            </div>
          </div>
        </div>

        {/* Combined Mode Time Picker */}
        {mode === 'combined' && (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <label htmlFor="publish-time-input" className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Clock size={16} className="text-emerald-700" />
                Daily Publishing Time (IST)
              </label>
              <p className="text-xs text-slate-500">
                Carousels are generated and published at or after this time. Articles detected afterwards are queued for the next day's batch.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                id="publish-time-input"
                type="time"
                value={time}
                disabled={busy}
                onChange={e => setTime(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-transparent"
              />
              <span className="text-xs font-semibold px-2 py-1 bg-slate-200 text-slate-700 rounded-md">
                IST (Asia/Kolkata)
              </span>
            </div>
          </div>
        )}

        {/* Action Buttons & Notice */}
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={save}
            disabled={busy}
            className="px-5 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-medium text-sm disabled:opacity-50 transition shadow-xs flex items-center gap-2"
          >
            {busy && <RefreshCw size={15} className="animate-spin" />}
            Save Settings
          </button>
          <button
            type="button"
            onClick={load}
            disabled={busy}
            className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium text-sm disabled:opacity-50 transition"
          >
            Cancel / Revert
          </button>

          {msg && (
            <p
              role="status"
              className={`text-sm font-medium px-3 py-2 rounded-lg flex items-center gap-2 ${
                err ? 'bg-red-50 text-red-800 border border-red-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              }`}
            >
              {err ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
              {msg}
            </p>
          )}
        </div>
      </div>

      {/* Scheduler Status Panel */}
      {settings && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Scheduler & Pipeline Status</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Current automation engine status and upcoming batch timeline.
              </p>
            </div>
            {status && (
              <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${toneBadge(status.tone)}`}>
                <span className={`w-2 h-2 rounded-full ${
                  status.tone === 'emerald' ? 'bg-emerald-600' :
                  status.tone === 'amber' ? 'bg-amber-600' :
                  status.tone === 'red' ? 'bg-red-600' :
                  status.tone === 'blue' ? 'bg-blue-600' : 'bg-slate-500'
                }`} />
                {status.label}
              </span>
            )}
          </div>

          {/* Status Metrics Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <span className="text-xs text-slate-500 block mb-1">Active Mode</span>
              <strong className="text-sm font-bold text-slate-900">
                {settings.mode === 'combined' ? 'Combined Post' : 'Individual Post'}
              </strong>
              <span className="text-[11px] text-slate-500 block mt-0.5">
                {settings.mode === 'combined' ? `Daily @ ${settings.publishTime} IST` : 'Per-article'}
              </span>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <span className="text-xs text-slate-500 block mb-1">Next Batch Window</span>
              <strong className="text-sm font-bold text-slate-900">
                {settings.mode === 'combined' ? ist(data.nextBatchAt) : 'On demand'}
              </strong>
              <span className="text-[11px] text-slate-500 block mt-0.5">Scheduled worker tick</span>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <span className="text-xs text-slate-500 block mb-1">Pending Articles</span>
              <strong className="text-sm font-bold text-emerald-700">
                {data.pendingArticles ?? 0}
              </strong>
              <span className="text-[11px] text-slate-500 block mt-0.5">Eligible for next batch</span>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <span className="text-xs text-slate-500 block mb-1">Last Batch Status</span>
              <strong className="text-sm font-bold text-slate-900">
                {settings.lastBatchDate || 'None yet'}
              </strong>
              <span className="text-[11px] text-slate-500 block mt-0.5">
                {settings.lastBatch?.empty
                  ? 'No articles found'
                  : settings.lastBatch
                  ? `${settings.lastBatch.articles} articles (${settings.lastBatch.parts} parts)`
                  : 'Awaiting first batch'}
              </span>
            </div>
          </div>

          {/* Detailed Status Explanation */}
          {status?.detail && (
            <div className="text-xs bg-slate-50 border border-slate-200 text-slate-600 rounded-lg p-3 flex items-start gap-2">
              <Info size={15} className="text-slate-400 shrink-0 mt-0.5" />
              <span>{status.detail}</span>
            </div>
          )}

          {/* Active Batch Plan if in progress */}
          {settings.plan && (
            <div className="border border-emerald-200 bg-emerald-50/60 rounded-xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-900 uppercase tracking-wider">
                  Active Batch In Progress
                </span>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-200 text-emerald-900">
                  Part {Math.min(settings.plan.nextPart + 1, settings.plan.parts)} of {settings.plan.parts}
                </span>
              </div>
              <p className="text-sm text-emerald-950 font-medium">
                Batch Date: <strong>{settings.plan.batch}</strong> · Total Articles: <strong>{settings.plan.articles}</strong>
              </p>
            </div>
          )}

          {/* Combined Parts History List (pending / active / failed only; published parts live in Published tab) */}
          {(() => {
            const pendingParts = (data.parts || []).filter(part => part.status !== 'published');
            return (
          <div className="space-y-3 pt-2">
            <h3 className="text-sm font-semibold text-slate-900">Recent Combined Parts</h3>
            {pendingParts.length > 0 ? (
              <div className="space-y-2.5">
                {pendingParts.map(part => {
                  const state = part.state || { tone: 'slate', label: part.status };
                  return (
                    <article
                      key={part.id}
                      className="border border-slate-200 rounded-xl p-3.5 bg-white hover:border-slate-300 transition space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm text-slate-900">
                            {part.batch} · Part {part.part} of {part.total}
                          </span>
                          <span className={`px-2 py-0.5 text-[11px] font-semibold rounded-full border ${toneBadge(state.tone)}`}>
                            {state.label}
                          </span>
                        </div>
                        <span className="text-xs text-slate-500">
                          Scheduled: {ist(part.scheduledAt)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <FileText size={13} className="text-slate-400" />
                          {part.articles} article{part.articles === 1 ? '' : 's'}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Layers size={13} className="text-slate-400" />
                          {part.slides} slide{part.slides === 1 ? '' : 's'}
                        </span>
                        {part.retries > 0 && (
                          <span className="text-amber-700">
                            Retries: {part.retries}
                          </span>
                        )}
                        {part.released && (
                          <span className="text-slate-500">
                            Articles released for future batch
                          </span>
                        )}
                      </div>

                      {part.error && (
                        <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2 break-words">
                          {part.error}
                        </p>
                      )}

                      {part.permalink && (
                        <div className="pt-1">
                          <a
                            href={part.permalink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 hover:underline"
                          >
                            Open Published Post on Instagram
                            <ExternalLink size={12} />
                          </a>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="border border-dashed border-slate-300 rounded-xl p-8 text-center text-slate-500 space-y-1">
                <Layers size={28} className="mx-auto text-slate-400 mb-2" />
                <p className="text-sm font-medium text-slate-700">No pending or failed combined parts.</p>
                <p className="text-xs text-slate-500">
                  Published combined parts are shown in the Published tab. Pending batches at {settings.publishTime} IST will appear here.
                </p>
              </div>
            )}
          </div>
            );
          })()}
        </div>
      )}
    </section>
  );
}
