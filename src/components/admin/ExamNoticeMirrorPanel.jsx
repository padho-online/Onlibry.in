import { useCallback, useEffect, useState } from 'react';
import { Database, Pause, Play, RefreshCw, RotateCcw, UploadCloud } from 'lucide-react';
import { auth } from '../../config/firebase';

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

async function adminMirrorFetch(query, method = 'GET', body) {
  const user = auth.currentUser;
  const token = user ? await user.getIdToken().catch(() => null) : null;
  const res = await fetch(`/api/exam-updates?${query}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export default function ExamNoticeMirrorPanel() {
  const [stats, setStats] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [batchSize, setBatchSize] = useState(10);
  const [page, setPage] = useState(1);
  const [lastBatchMsg, setLastBatchMsg] = useState('');

  const loadStats = useCallback(async (targetPage = page) => {
    try {
      const data = await adminMirrorFetch(`admin=stats&status=failed,unsupported&page=${targetPage}&limit=10`);
      setStats(data);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [page]);

  useEffect(() => {
    let active = true;
    adminMirrorFetch(`admin=stats&status=failed,unsupported&page=${page}&limit=10`)
      .then((data) => {
        if (active) {
          setStats(data);
          setError('');
        }
      })
      .catch((err) => {
        if (active) setError(err.message);
      });
    return () => { active = false; };
  }, [page]);

  async function runAction(label, query, method = 'POST', body) {
    setBusy(label);
    setError('');
    setLastBatchMsg('');
    try {
      const res = await adminMirrorFetch(query, method, body);
      if (label === 'sync') {
        setLastBatchMsg(`Synced catalog: ${res.inserted} inserted, ${res.reset} reset (${res.total} total).`);
      } else if (label === 'backfill') {
        setLastBatchMsg(
          res.paused
            ? 'Backfill is paused.'
            : `Batch processed ${res.processed}: ${res.succeeded} mirrored, ${res.failed} failed, ${res.unsupported} unsupported.`
        );
      } else if (label === 'retry') {
        setLastBatchMsg('Failed records queued for retry.');
      }
      await loadStats(1);
      setPage(1);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  const btnCls =
    'inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50';

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <Database size={18} className="text-green-700" />
            Exam Notice R2 PDF Mirroring
          </h2>
          <p className="text-xs text-slate-600">
            Server-side R2 mirroring for ExamFetchX PDFs with automatic ingestion and resumable batch backfill.
          </p>
        </div>
        <button type="button" className={btnCls} disabled={Boolean(busy)} onClick={() => loadStats(page)}>
          <RefreshCw size={14} /> Refresh Stats
        </button>
      </div>

      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-center">
          {[
            ['Total', stats.counts.total, 'text-slate-900'],
            ['Mirrored', stats.counts.success, 'text-green-700'],
            ['Pending', stats.counts.pending, 'text-amber-700'],
            ['Processing', stats.counts.processing, 'text-blue-700'],
            ['Failed', stats.counts.failed, 'text-red-700'],
            ['Unsupported', stats.counts.unsupported, 'text-slate-600'],
            ['Skipped', stats.counts.skipped, 'text-slate-500'],
            ['R2 Used', formatBytes(stats.totalStorageBytes), 'text-slate-900'],
          ].map(([label, val, cls]) => (
            <div key={label} className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-2">
              <div className="text-[11px] text-slate-500">{label}</div>
              <div className={`text-sm font-bold ${cls}`}>{val}</div>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btnCls} disabled={Boolean(busy)} onClick={() => runAction('sync', 'admin=sync_catalog')}>
          <UploadCloud size={14} /> Sync Catalog
        </button>
        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
          Batch
          <input
            type="number"
            min={1}
            max={25}
            value={batchSize}
            onChange={(e) => setBatchSize(Math.max(1, Math.min(25, Number(e.target.value) || 10)))}
            className="w-14 rounded border border-slate-300 px-2 py-1 text-xs"
          />
        </label>
        <button
          type="button"
          disabled={Boolean(busy) || stats?.paused}
          onClick={() => runAction('backfill', 'admin=backfill', 'POST', { batchSize })}
          className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-3 py-1.5 text-xs sm:text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
        >
          <Play size={14} /> {busy === 'backfill' ? 'Running…' : 'Start / Run Batch'}
        </button>
        <button
          type="button"
          className={btnCls}
          disabled={Boolean(busy)}
          onClick={() => runAction('toggle', stats?.paused ? 'admin=resume' : 'admin=pause')}
        >
          {stats?.paused ? <><Play size={14} /> Resume</> : <><Pause size={14} /> Pause</>}
        </button>
        <button type="button" className={btnCls} disabled={Boolean(busy)} onClick={() => runAction('retry', 'admin=retry_failed')}>
          <RotateCcw size={14} /> Retry Failed
        </button>
      </div>

      {stats?.lastSuccessAt && (
        <p className="text-xs text-slate-500">
          Last mirrored: {new Date(stats.lastSuccessAt).toLocaleString('en-IN')}
        </p>
      )}
      {lastBatchMsg && <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-xs text-green-800">{lastBatchMsg}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">{error}</p>}

      {stats?.records?.length > 0 && (
        <div className="space-y-1.5 border-t border-slate-200 pt-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600">
            <span>Recent Failed / Unsupported ({stats.counts.failed + stats.counts.unsupported})</span>
            <div className="flex gap-2">
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="underline disabled:opacity-40">
                Prev
              </button>
              <button type="button" disabled={stats.records.length < 10} onClick={() => setPage((p) => p + 1)} className="underline disabled:opacity-40">
                Next
              </button>
            </div>
          </div>
          <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 text-xs">
            {stats.records.map((r) => (
              <div key={r.notification_id} className="py-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-slate-700 truncate max-w-[220px]">{r.notification_id}</span>
                <span className="text-slate-500">{r.source_host || 'unknown'}</span>
                <span className="text-red-700 truncate max-w-[320px]">{r.error_reason || r.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
