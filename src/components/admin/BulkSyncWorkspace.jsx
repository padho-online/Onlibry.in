import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import readXlsxFile from 'read-excel-file/browser';
import {
  BULK_OPERATIONS,
  chunkArray,
  parseCsvText,
  toSafeCsv,
} from '../../../lib/bulk-sync-core.js';

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none';
const btnPrimary = 'inline-flex items-center justify-center rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50';
const btnSecondary = 'inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50';

const TABS = [
  { id: 'editor', label: 'Native Bulk Editor' },
  { id: 'sheets', label: 'Google Sheets & CSV/XLSX' },
  { id: 'preview', label: 'Preview & Apply' },
  { id: 'history', label: 'History & Rollback' },
  { id: 'taxonomy', label: 'Taxonomy' },
  { id: 'settings', label: 'Settings' },
];

export default function BulkSyncWorkspace({
  title,
  subtitle,
  backTo,
  backLabel,
  storageKey,
  idField,
  columns,
  editableFields,
  taxonomyFields,
  adapter,
  onAfterMutate,
}) {
  const [activeTab, setActiveTab] = useState('editor');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState(null);

  const [catalog, setCatalog] = useState([]);
  const [summary, setSummary] = useState({});
  const [taxonomy, setTaxonomy] = useState({});
  const [settings, setSettings] = useState({
    spreadsheetId: '',
    appsScriptUrl: '',
    gasSecret: '',
    gasSecretConfigured: false,
    batchSize: 10,
    autoImport: false,
    autoPublish: false,
  });
  const [history, setHistory] = useState({ jobs: [], logs: [], backups: [] });

  // Native editor filters & selection
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [accessFilter, setAccessFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [sortKey, setSortKey] = useState('updatedAt');
  const [sortDir, setSortDir] = useState('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [selectedIds, setSelectedIds] = useState(() => new Set());

  // Bulk operation builder
  const [bulkOp, setBulkOp] = useState('UPDATE');
  const [bulkDraft, setBulkDraft] = useState({});
  const [clearField, setClearField] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');

  // Preview & Progress state
  const [pendingRows, setPendingRows] = useState([]);
  const [previewData, setPreviewData] = useState(null);
  const [selectedPreviewIdx, setSelectedPreviewIdx] = useState(() => new Set());
  const [progress, setProgress] = useState(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  // Taxonomy editor state
  const [taxField, setTaxField] = useState(taxonomyFields[0] || 'category');
  const [taxValue, setTaxValue] = useState('');
  const [taxAliases, setTaxAliases] = useState('');

  const persistProgress = useCallback((next) => {
    setProgress(next);
    try {
      if (next) localStorage.setItem(storageKey, JSON.stringify(next));
      else localStorage.removeItem(storageKey);
    } catch { /* ignore */ }
  }, [storageKey]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [exp, hist, cfg] = await Promise.all([
        adapter.exportCatalog(),
        adapter.getHistory(),
        adapter.getSettings(),
      ]);
      setCatalog(exp.items || []);
      setSummary(exp.summary || {});
      setTaxonomy(exp.taxonomy || {});
      setHistory(hist || { jobs: [], logs: [], backups: [] });
      setSettings(prev => ({ ...prev, ...cfg, gasSecret: '' }));
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to load bulk workspace data' });
    } finally {
      setLoading(false);
    }
  }, [adapter]);

  useEffect(() => {
    const timer = setTimeout(() => { loadAll(); }, 0);
    return () => clearTimeout(timer);
  }, [loadAll]);

  const categories = useMemo(
    () => [...new Set(catalog.map(item => item.category).filter(Boolean))].sort(),
    [catalog]
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = catalog.filter(item => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      const itemAccess = item.readingAccess ?? (item.free ? 'free' : 'restricted');
      if (accessFilter !== 'all' && itemAccess !== accessFilter) return false;
      if (categoryFilter !== 'all' && (item.category || '') !== categoryFilter) return false;
      if (!q) return true;
      return [
        item[idField],
        item.slug,
        item.title,
        item.category,
        item.subject,
        item.author,
        Array.isArray(item.tags) ? item.tags.join(' ') : '',
      ].some(v => String(v || '').toLowerCase().includes(q));
    });

    list.sort((a, b) => {
      const av = a[sortKey] ?? '';
      const bv = b[sortKey] ?? '';
      const cmp = typeof av === 'number' && typeof bv === 'number'
        ? av - bv
        : String(av).localeCompare(String(bv), undefined, { sensitivity: 'base' });
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return list;
  }, [catalog, search, statusFilter, accessFilter, categoryFilter, sortKey, sortDir, idField]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const pagedItems = useMemo(() => {
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [filteredItems, page, pageSize, totalPages]);

  const toggleSelect = (id) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllMatching = () => {
    setSelectedIds(new Set(filteredItems.map(item => item[idField])));
  };

  const clearSelection = () => setSelectedIds(new Set());

  const runPreview = useCallback(async (rows) => {
    if (!rows.length) {
      setBanner({ type: 'error', text: 'No rows to preview.' });
      return;
    }
    setBusy(true);
    setBanner(null);
    try {
      const data = await adapter.preview(rows);
      setPendingRows(rows);
      setPreviewData(data);
      const validSet = new Set();
      (data.previews || []).forEach(p => {
        if (p.valid) validSet.add(p.rowIndex);
      });
      setSelectedPreviewIdx(validSet);
      setActiveTab('preview');
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Preview failed' });
    } finally {
      setBusy(false);
    }
  }, [adapter]);

  const handleStageNativeBulk = () => {
    if (!selectedIds.size) {
      setBanner({ type: 'error', text: 'Select at least one record first.' });
      return;
    }
    if (bulkOp === 'DELETE' && deleteConfirmText !== 'DELETE') {
      setBanner({ type: 'error', text: 'Type DELETE in the confirmation box to stage permanent deletion.' });
      return;
    }
    const selectedItems = catalog.filter(item => selectedIds.has(item[idField]));
    const rows = selectedItems.map(item => ({
      [idField]: item[idField],
      ...(item.identityKind ? { identityKind: item.identityKind } : {}),
      ...(item.versionId ? { versionId: item.versionId } : {}),
      ...(item.revision !== undefined ? { revision: item.revision } : {}),
      operation: bulkOp,
      ...(bulkOp === 'CLEAR_FIELD' ? { clearField } : {}),
      ...(bulkOp === 'DELETE' ? { confirmDelete: true, confirmation: item.slug } : {}),
      ...bulkDraft,
    }));
    runPreview(rows);
  };

  const executeRows = async (rowsToApply, resumeJobId = '') => {
    if (!rowsToApply.length) return;
    setBusy(true);
    setBanner(null);
    const batchSize = Math.max(1, Math.min(50, Number(settings.batchSize) || 10));
    const batches = chunkArray(rowsToApply, batchSize);
    const jobId = resumeJobId || crypto.randomUUID();
    const idempotencyKey = `bulk-${jobId}-${rowsToApply.length}`;

    let totalSucceeded = 0;
    let totalFailed = 0;
    const allResults = [];

    try {
      for (let b = 0; b < batches.length; b++) {
        persistProgress({
          jobId,
          status: 'running',
          processed: b * batchSize,
          total: rowsToApply.length,
          succeeded: totalSucceeded,
          failed: totalFailed,
          pendingRows: rowsToApply.slice(b * batchSize),
        });
        const res = await adapter.apply({
          rows: batches[b],
          jobId: `${jobId}-b${b}`,
          idempotencyKey: `${idempotencyKey}-b${b}`,
          batchSize,
        });
        totalSucceeded += res.succeeded || 0;
        totalFailed += res.failed || 0;
        const offset = b * batchSize;
        allResults.push(...(res.results || []).map(r => ({ ...r, globalRowIndex: offset + r.rowIndex })));
      }

      // Acknowledge successful Google Sheet rows if any came from Sheets
      const succeededSheetRows = allResults
        .filter(r => r.status === 'success' || r.status === 'skipped')
        .map(r => rowsToApply[r.globalRowIndex]?._sheetRow)
        .filter(Boolean);
      if (succeededSheetRows.length && settings.appsScriptUrl) {
        await adapter.callGas({
          action: 'acknowledgeEditor',
          succeededSheetRows,
          logs: allResults.map(r => ({
            jobId,
            [idField]: r[idField] || r.id || r.paperId,
            operation: r.operation || 'UPDATE',
            status: r.status,
            message: r.error || 'Applied',
          })),
          errors: allResults.filter(r => r.status === 'failed').map(r => ({
            [idField]: r[idField] || r.id || r.paperId,
            operation: r.operation || 'UPDATE',
            error: r.error,
            row: rowsToApply[r.globalRowIndex],
          })),
        }).catch(() => null);
      }

      const failedApplyRows = allResults
        .filter(r => r.status === 'failed')
        .map(r => ({ row: rowsToApply[r.globalRowIndex], error: r.error, code: r.code || null }))
        .filter(item => Boolean(item.row));
      if (failedApplyRows.length > 0) {
        setPendingRows(failedApplyRows.map(f => f.row));
        setPreviewData({
          total: failedApplyRows.length,
          validCount: 0,
          invalidCount: failedApplyRows.length,
          conflictCount: failedApplyRows.filter(f => f.code === 'STALE_CONFLICT').length,
          previews: failedApplyRows.map((f, idx) => ({
            rowIndex: idx,
            [idField]: f.row[idField] || '',
            title: f.row.title || f.row[idField] || '',
            operation: f.row.operation || 'UPDATE',
            valid: false,
            error: f.error,
            code: f.code,
            changes: [],
          })),
        });
        setSelectedPreviewIdx(new Set());
      } else {
        setPendingRows([]);
        setPreviewData(null);
        setSelectedPreviewIdx(new Set());
      }

      persistProgress(null);
      setBanner({
        type: totalFailed ? 'warning' : 'success',
        text: `Sync complete: ${totalSucceeded} succeeded, ${totalFailed} failed.`,
      });
      await loadAll();
      if (onAfterMutate) onAfterMutate();
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Batch apply interrupted; you can safely resume.' });
    } finally {
      setBusy(false);
    }
  };

  const handleApplySelected = () => {
    const chosen = pendingRows.filter((_, idx) => selectedPreviewIdx.has(idx));
    if (!chosen.length) return;
    executeRows(chosen);
  };

  const handleApplyAllValid = () => {
    const validIdx = new Set((previewData?.previews || []).filter(p => p.valid).map(p => p.rowIndex));
    const chosen = pendingRows.filter((_, idx) => validIdx.has(idx));
    if (!chosen.length) return;
    executeRows(chosen);
  };

  const handleRetryFailed = () => {
    const failedIdx = new Set((previewData?.previews || []).filter(p => !p.valid).map(p => p.rowIndex));
    const failedRows = pendingRows.filter((_, idx) => failedIdx.has(idx));
    if (!failedRows.length) return;
    runPreview(failedRows);
  };

  const handleExportCsv = () => {
    const csv = toSafeCsv(filteredItems, columns);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${storageKey}-export-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      let rows = [];
      if (file.name.toLowerCase().endsWith('.xlsx')) {
        const sheetRows = await readXlsxFile(file);
        if (sheetRows.length > 1) {
          const headers = sheetRows[0].map(h => String(h ?? '').trim());
          rows = sheetRows.slice(1).map(r => {
            const obj = {};
            headers.forEach((h, i) => { if (h) obj[h] = r[i] ?? ''; });
            return obj;
          });
        }
      } else {
        const text = await file.text();
        rows = parseCsvText(text);
      }
      if (!rows.length) throw new Error('No data rows found in file.');
      await runPreview(rows);
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to parse file' });
      setBusy(false);
    }
  };

  const handleTestGas = async () => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await adapter.callGas({
        action: 'ping',
        appsScriptUrl: settings.appsScriptUrl,
        ...(settings.gasSecret ? { gasSecret: settings.gasSecret } : {}),
      });
      if (!res?.success) throw new Error(res?.error || 'Apps Script ping failed');
      setBanner({ type: 'success', text: `Connected to "${res.spreadsheetName || 'Google Sheet'}" (${res.engine}).` });
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Connection test failed' });
    } finally {
      setBusy(false);
    }
  };

  const handleExportToSheets = async () => {
    setBusy(true);
    setBanner(null);
    try {
      const exp = await adapter.exportCatalog();
      const res = await adapter.callGas({
        action: 'exportCatalog',
        rows: exp.sheetRows || exp.items,
        taxonomy: exp.taxonomy,
      });
      if (!res?.success) throw new Error(res?.error || 'Export to Google Sheets failed');
      setBanner({ type: 'success', text: `Exported ${res.exported} active and ${res.archived || 0} archived records to Google Sheets.` });
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Export to Sheets failed' });
    } finally {
      setBusy(false);
    }
  };

  const handleImportFromSheets = async () => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await adapter.callGas({ action: 'readEditor' });
      if (!res?.success) throw new Error(res?.error || 'Failed to read Editor sheet');
      if (!res.rows?.length) {
        setBanner({ type: 'info', text: 'Editor sheet has no pending rows.' });
        setBusy(false);
        return;
      }
      await runPreview(res.rows);
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to import Editor sheet' });
      setBusy(false);
    }
  };

  // FilesManager-style 1-click Bulk Update from Sheet (reads Editor -> validates -> applies to D1 -> clears succeeded Editor rows)
  const handleBulkUpdateFromSheetDirect = async () => {
    if (!window.confirm('This will read the "Editor" sheet, update matching records in D1 (blank cells stay unchanged), and clear succeeded rows. Continue?')) return;
    setBusy(true);
    setBanner({ type: 'info', text: 'Reading Editor sheet...' });
    try {
      const res = await adapter.callGas({ action: 'readEditor' });
      if (!res?.success) throw new Error(res?.error || 'Failed to read Editor sheet');
      const rows = res.rows || [];
      if (!rows.length) {
        setBanner({ type: 'info', text: 'Editor sheet has no pending rows.' });
        setBusy(false);
        return;
      }
      await executeRows(rows);
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Bulk Update from Sheet failed' });
      setBusy(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      const saved = await adapter.saveSettings(settings);
      setSettings(prev => ({ ...prev, ...saved, gasSecret: '' }));
      setBanner({ type: 'success', text: 'Sync settings saved.' });
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to save settings' });
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async (backupId) => {
    if (!window.confirm('Restore this record to its pre-sync metadata snapshot?')) return;
    setBusy(true);
    try {
      await adapter.rollback(backupId);
      setBanner({ type: 'success', text: 'Metadata rolled back from snapshot.' });
      await loadAll();
      if (onAfterMutate) onAfterMutate();
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Rollback failed' });
    } finally {
      setBusy(false);
    }
  };

  const handleAddTaxonomy = async (e) => {
    e.preventDefault();
    if (!taxValue.trim()) return;
    setBusy(true);
    try {
      const res = await adapter.saveTaxonomy({
        field: taxField,
        value: taxValue.trim(),
        aliases: taxAliases.split(',').map(s => s.trim()).filter(Boolean),
      });
      setTaxonomy(res.taxonomy || {});
      setTaxValue('');
      setTaxAliases('');
      setBanner({ type: 'success', text: 'Canonical taxonomy entry saved.' });
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to save taxonomy' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTaxonomy = async (field, value) => {
    setBusy(true);
    try {
      const res = await adapter.deleteTaxonomy({ field, value });
      setTaxonomy(res.taxonomy || {});
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to remove taxonomy entry' });
    } finally {
      setBusy(false);
    }
  };

  const sheetUrl = settings.spreadsheetId
    ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(settings.spreadsheetId)}/edit`
    : '';

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-3 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            {backTo && (
              <Link to={backTo} className="text-sm font-medium text-indigo-600 hover:underline">
                ← {backLabel || 'Back'}
              </Link>
            )}
          </div>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">{title}</h1>
          <p className="text-sm text-slate-600">{subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={handleBulkUpdateFromSheetDirect} disabled={busy || loading} className={btnPrimary}>
            {busy ? 'Syncing...' : 'Bulk Update from Sheet'}
          </button>
          <button type="button" onClick={handleExportToSheets} disabled={busy || loading} className={btnSecondary}>
            Export Catalog to Sheet
          </button>
          <button type="button" onClick={loadAll} disabled={busy || loading} className={btnSecondary}>
            Refresh
          </button>
          {sheetUrl && (
            <a href={sheetUrl} target="_blank" rel="noopener noreferrer" className={btnSecondary}>
              Open Google Sheet ↗
            </a>
          )}
        </div>
      </div>

      {banner && (
        <div className={`rounded-xl border px-4 py-3 text-sm ${
          banner.type === 'error' ? 'border-red-200 bg-red-50 text-red-800'
            : banner.type === 'warning' ? 'border-amber-200 bg-amber-50 text-amber-800'
            : 'border-emerald-200 bg-emerald-50 text-emerald-800'
        }`}>
          {banner.text}
        </div>
      )}

      {progress && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-medium text-indigo-900">
              Sync job {progress.jobId.slice(0, 8)} — {progress.processed} / {progress.total} processed
              ({progress.succeeded} ok, {progress.failed} failed)
            </div>
            <div className="flex gap-2">
              {!busy && progress.pendingRows?.length > 0 && (
                <button type="button" className={btnPrimary} onClick={() => executeRows(progress.pendingRows, progress.jobId)}>
                  Resume Interrupted Sync
                </button>
              )}
              <button type="button" className={btnSecondary} onClick={() => persistProgress(null)}>
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {[
          ['Total', summary.total ?? 0],
          ['Published', summary.published ?? 0],
          ['Drafts', summary.draft ?? 0],
          ['Archived', summary.archived ?? 0],
          ['Free', summary.free ?? 0],
          ['Premium', summary.premium ?? 0],
          ['Hidden', summary.hidden ?? 0],
        ].map(([label, val]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
            <div className="text-xs font-medium text-slate-500">{label}</div>
            <div className="mt-1 text-xl font-bold text-slate-900">{val}</div>
          </div>
        ))}
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {TABS.map(t => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={activeTab === t.id ? btnPrimary : btnSecondary}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Native Admin Bulk Editor */}
      {activeTab === 'editor' && (
        <div className="space-y-4">
          <div className="grid gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-2 lg:grid-cols-6">
            <input
              className={inputCls}
              placeholder="Search title, ID, slug, tags..."
              value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }}
            />
            <select className={inputCls} value={statusFilter} onChange={e => { setStatusFilter(e.target.value); setPage(1); }}>
              <option value="all">All statuses</option>
              <option value="published">Published</option>
              <option value="draft">Draft</option>
              <option value="unpublished">Unpublished</option>
              <option value="archived">Archived</option>
            </select>
            <select className={inputCls} value={accessFilter} onChange={e => { setAccessFilter(e.target.value); setPage(1); }}>
              <option value="all">All access</option>
              <option value="free">Free</option>
              <option value="restricted">Premium / Paid</option>
            </select>
            <select className={inputCls} value={categoryFilter} onChange={e => { setCategoryFilter(e.target.value); setPage(1); }}>
              <option value="all">All categories</option>
              {categories.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <select className={inputCls} value={sortKey} onChange={e => setSortKey(e.target.value)}>
              <option value="updatedAt">Sort: Updated</option>
              <option value="title">Sort: Title</option>
              <option value="category">Sort: Category</option>
              <option value="price">Sort: Price</option>
            </select>
            <select className={inputCls} value={sortDir} onChange={e => setSortDir(e.target.value)}>
              <option value="desc">Descending</option>
              <option value="asc">Ascending</option>
            </select>
          </div>

          {/* Bulk Field Update Bar */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-slate-800">
                Selected: {selectedIds.size} of {filteredItems.length} matching
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btnSecondary} onClick={selectAllMatching}>
                  Select all matching ({filteredItems.length})
                </button>
                <button type="button" className={btnSecondary} onClick={clearSelection}>
                  Clear selection
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="block text-xs font-medium text-slate-600">
                Bulk Operation
                <select className={inputCls + ' mt-1'} value={bulkOp} onChange={e => setBulkOp(e.target.value)}>
                  {BULK_OPERATIONS.map(op => <option key={op} value={op}>{op}</option>)}
                </select>
              </label>

              {bulkOp === 'CLEAR_FIELD' && (
                <label className="block text-xs font-medium text-slate-600">
                  Field to Clear
                  <select className={inputCls + ' mt-1'} value={clearField} onChange={e => setClearField(e.target.value)}>
                    <option value="">Select field...</option>
                    {editableFields.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
                  </select>
                </label>
              )}

              {bulkOp === 'DELETE' && (
                <label className="block text-xs font-medium text-red-700">
                  Type DELETE to confirm
                  <input className={inputCls + ' mt-1'} value={deleteConfirmText} onChange={e => setDeleteConfirmText(e.target.value)} placeholder="DELETE" />
                </label>
              )}

              {['UPDATE', 'ADD_TAGS', 'REMOVE_TAGS', 'REPLACE_TAGS'].includes(bulkOp) && editableFields.map(field => (
                <label key={field.key} className="block text-xs font-medium text-slate-600">
                  {field.label}
                  {field.type === 'select' ? (
                    <select
                      className={inputCls + ' mt-1'}
                      value={bulkDraft[field.key] ?? ''}
                      onChange={e => setBulkDraft(prev => ({ ...prev, [field.key]: e.target.value }))}
                    >
                      <option value="">(unchanged)</option>
                      {field.options.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                    </select>
                  ) : (
                    <>
                      <input
                        className={inputCls + ' mt-1'}
                        list={`tax-${storageKey}-${field.key}`}
                        placeholder="(unchanged)"
                        value={bulkDraft[field.key] ?? ''}
                        onChange={e => setBulkDraft(prev => ({ ...prev, [field.key]: e.target.value }))}
                      />
                      {taxonomy[field.key]?.length > 0 && (
                        <datalist id={`tax-${storageKey}-${field.key}`}>
                          {taxonomy[field.key].map(entry => <option key={entry.value} value={entry.value} />)}
                        </datalist>
                      )}
                    </>
                  )}
                </label>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy || !selectedIds.size} onClick={handleStageNativeBulk} className={btnPrimary}>
                Preview & Validate Selected ({selectedIds.size})
              </button>
              <button type="button" onClick={() => setBulkDraft({})} className={btnSecondary}>
                Reset Fields
              </button>
            </div>
          </div>

          {/* Data Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="p-2.5"><input type="checkbox" checked={pagedItems.length > 0 && pagedItems.every(i => selectedIds.has(i[idField]))} onChange={e => {
                    if (e.target.checked) setSelectedIds(prev => new Set([...prev, ...pagedItems.map(i => i[idField])]));
                    else setSelectedIds(prev => { const n = new Set(prev); pagedItems.forEach(i => n.delete(i[idField])); return n; });
                  }} /></th>
                  <th className="p-2.5">Title & ID</th>
                  <th className="p-2.5">Category / Subject</th>
                  <th className="p-2.5">Access & Price</th>
                  <th className="p-2.5">Status</th>
                  <th className="p-2.5">Visibility</th>
                  <th className="p-2.5">Tags</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={7} className="p-6 text-center text-slate-500">Loading catalog...</td></tr>
                ) : pagedItems.length === 0 ? (
                  <tr><td colSpan={7} className="p-6 text-center text-slate-500">No matching records.</td></tr>
                ) : pagedItems.map(item => {
                  const id = item[idField];
                  const isFree = item.readingAccess ? item.readingAccess === 'free' : Boolean(item.free);
                  return (
                    <tr key={id} className="hover:bg-slate-50">
                      <td className="p-2.5"><input type="checkbox" checked={selectedIds.has(id)} onChange={() => toggleSelect(id)} /></td>
                      <td className="p-2.5">
                        <div className="font-medium text-slate-900">{item.title || '—'}</div>
                        <div className="text-[11px] text-slate-500">{id} · /{item.slug}</div>
                      </td>
                      <td className="p-2.5 text-slate-700">{item.category || '—'}{item.subject ? ` · ${item.subject}` : ''}</td>
                      <td className="p-2.5">{isFree ? 'Free' : 'Premium'} {item.price ? `(₹${item.price})` : ''}</td>
                      <td className="p-2.5">
                        <span className={`inline-block rounded-full px-2 py-0.5 font-medium ${
                          item.status === 'published' ? 'bg-emerald-100 text-emerald-800'
                            : item.status === 'archived' ? 'bg-red-100 text-red-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}>{item.status}</span>
                      </td>
                      <td className="p-2.5">{item.visibility || 'visible'}</td>
                      <td className="p-2.5 text-slate-600">{Array.isArray(item.tags) ? item.tags.join(', ') : ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
            <div>Page {page} of {totalPages} ({filteredItems.length} records)</div>
            <div className="flex items-center gap-2">
              <select className="rounded border border-slate-300 px-2 py-1 text-xs" value={pageSize} onChange={e => { setPageSize(Number(e.target.value)); setPage(1); }}>
                {[25, 50, 100].map(n => <option key={n} value={n}>{n} / page</option>)}
              </select>
              <button type="button" className={btnSecondary} disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}>Prev</button>
              <button type="button" className={btnSecondary} disabled={page >= totalPages} onClick={() => setPage(p => Math.min(totalPages, p + 1))}>Next</button>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Google Sheets & CSV/XLSX */}
      {activeTab === 'sheets' && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-base font-semibold text-slate-900">Google Sheets Sync</h2>
            <p className="text-xs text-slate-600">
              Workflow: Export Catalog → Edit in &quot;Editor&quot; sheet → Import Pending Changes → Preview & Validate → Confirm → Apply.
              Exporting never overwrites pending Editor rows.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={handleTestGas} className={btnSecondary}>Test Connection</button>
              <button type="button" disabled={busy} onClick={handleExportToSheets} className={btnPrimary}>Export Database Catalog to Sheets</button>
              <button type="button" disabled={busy} onClick={handleImportFromSheets} className={btnSecondary}>Import Pending Sheet Changes</button>
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-base font-semibold text-slate-900">CSV / XLSX Import & Export</h2>
            <p className="text-xs text-slate-600">
              Download a formula-safe CSV of the current filtered catalog, or upload a `.csv` / `.xlsx` file into Preview & Validate.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={handleExportCsv} className={btnSecondary}>Export Safe CSV ({filteredItems.length})</button>
              <label className={btnPrimary + ' cursor-pointer'}>
                Import CSV / XLSX
                <input type="file" accept=".csv,.xlsx" className="hidden" onChange={handleImportFile} />
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Preview & Apply */}
      {activeTab === 'preview' && (
        <div className="space-y-4">
          {!previewData ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
              Stage changes from the Native Bulk Editor, Google Sheets Editor, or CSV/XLSX import to preview field-level diffs.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
                <div className="text-sm text-slate-700">
                  Total: <strong>{previewData.total}</strong> · Valid: <strong className="text-emerald-700">{previewData.validCount}</strong> ·
                  Invalid: <strong className="text-red-700">{previewData.invalidCount}</strong> · Conflicts: <strong className="text-amber-700">{previewData.conflictCount}</strong>
                </div>
                <div className="flex flex-wrap gap-2">
                  {previewData.invalidCount > 0 && (
                    <button type="button" disabled={busy} onClick={handleRetryFailed} className={btnSecondary}>
                      Re-validate Failed ({previewData.invalidCount})
                    </button>
                  )}
                  <button type="button" disabled={busy || selectedPreviewIdx.size === 0} onClick={handleApplySelected} className={btnSecondary}>
                    Apply Selected ({selectedPreviewIdx.size})
                  </button>
                  <button type="button" disabled={busy || previewData.validCount === 0} onClick={handleApplyAllValid} className={btnPrimary}>
                    Confirm & Apply All Valid ({previewData.validCount})
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="p-2.5">Apply</th>
                      <th className="p-2.5">Record</th>
                      <th className="p-2.5">Operation</th>
                      <th className="p-2.5">Field Changes / Validation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(previewData.previews || []).map(p => (
                      <tr key={p.rowIndex} className={p.valid ? '' : 'bg-red-50/60'}>
                        <td className="p-2.5">
                          <input
                            type="checkbox"
                            disabled={!p.valid}
                            checked={selectedPreviewIdx.has(p.rowIndex)}
                            onChange={e => {
                              setSelectedPreviewIdx(prev => {
                                const n = new Set(prev);
                                if (e.target.checked) n.add(p.rowIndex);
                                else n.delete(p.rowIndex);
                                return n;
                              });
                            }}
                          />
                        </td>
                        <td className="p-2.5">
                          <div className="font-medium text-slate-900">{p.title || '—'}</div>
                          <div className="text-[11px] text-slate-500">{p[idField] || p.paperId || p.id}</div>
                        </td>
                        <td className="p-2.5 font-medium">{p.operation || 'UPDATE'}</td>
                        <td className="p-2.5">
                          {!p.valid ? (
                            <span className="font-medium text-red-700">{p.error}</span>
                          ) : p.changes?.length === 0 ? (
                            <span className="text-slate-500">No changes</span>
                          ) : (
                            <ul className="space-y-1">
                              {p.changes.map(c => (
                                <li key={c.field}>
                                  <strong>{c.field}:</strong>{' '}
                                  <span className="text-slate-500 line-through">{Array.isArray(c.before) ? c.before.join(', ') : String(c.before ?? '—')}</span>{' '}
                                  → <span className="font-medium text-emerald-700">{Array.isArray(c.after) ? c.after.join(', ') : String(c.after ?? '—')}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* Tab 4: History & Rollback */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Recent Sync Jobs</h2>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50">
                  <tr><th className="p-2">Job ID</th><th className="p-2">Status</th><th className="p-2">Processed</th><th className="p-2">Succeeded / Failed</th><th className="p-2">Time</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(history.jobs || []).map(j => (
                    <tr key={j.id}>
                      <td className="p-2 font-mono">{j.id.slice(0, 8)}</td>
                      <td className="p-2">{j.status}</td>
                      <td className="p-2">{j.processed_rows} / {j.total_rows}</td>
                      <td className="p-2">{j.succeeded_rows} / {j.failed_rows}</td>
                      <td className="p-2">{new Date(j.created_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Metadata Backup Snapshots (Rollback)</h2>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50">
                  <tr><th className="p-2">Record ID</th><th className="p-2">Job</th><th className="p-2">Created</th><th className="p-2">Action</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(history.backups || []).map(b => (
                    <tr key={b.id}>
                      <td className="p-2 font-mono">{b.paper_id || b.book_id}</td>
                      <td className="p-2 font-mono">{String(b.job_id || '').slice(0, 8)}</td>
                      <td className="p-2">{new Date(b.created_at).toLocaleString()}</td>
                      <td className="p-2">
                        <button type="button" disabled={busy} onClick={() => handleRollback(b.id)} className={btnSecondary}>
                          Rollback
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Operation Audit Logs</h2>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50">
                  <tr><th className="p-2">Record</th><th className="p-2">Operation</th><th className="p-2">Status</th><th className="p-2">Error / Notes</th><th className="p-2">Time</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(history.logs || []).map(l => (
                    <tr key={l.id}>
                      <td className="p-2 font-mono">{l.paper_key || l.book_id}</td>
                      <td className="p-2">{l.operation}</td>
                      <td className="p-2">{l.status}</td>
                      <td className="p-2 text-red-700">{l.error_message || '—'}</td>
                      <td className="p-2">{new Date(l.created_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 5: Taxonomy */}
      {activeTab === 'taxonomy' && (
        <div className="space-y-4">
          <form onSubmit={handleAddTaxonomy} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-4">
            <select className={inputCls} value={taxField} onChange={e => setTaxField(e.target.value)}>
              {taxonomyFields.map(f => <option key={f} value={f}>{f}</option>)}
            </select>
            <input className={inputCls} placeholder="Canonical value (e.g. Osmania University)" value={taxValue} onChange={e => setTaxValue(e.target.value)} required />
            <input className={inputCls} placeholder="Aliases comma-separated (e.g. OU, Osmania)" value={taxAliases} onChange={e => setTaxAliases(e.target.value)} />
            <button type="submit" disabled={busy} className={btnPrimary}>Save Canonical Entry</button>
          </form>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {taxonomyFields.map(field => (
              <div key={field} className="rounded-xl border border-slate-200 bg-white p-4">
                <h3 className="text-sm font-semibold text-slate-900">{field}</h3>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {(taxonomy[field] || []).length === 0 ? (
                    <span className="text-xs text-slate-400">No entries</span>
                  ) : (taxonomy[field] || []).map(entry => (
                    <span key={entry.value} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700">
                      {entry.value}
                      <button type="button" onClick={() => handleDeleteTaxonomy(field, entry.value)} className="text-slate-400 hover:text-red-600">×</button>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 6: Settings */}
      {activeTab === 'settings' && (
        <form onSubmit={handleSaveSettings} className="max-w-2xl space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-base font-semibold text-slate-900">Independent Google Sheets Connection Settings</h2>
          <label className="block text-sm font-medium text-slate-700">
            Google Spreadsheet ID
            <input className={inputCls + ' mt-1'} value={settings.spreadsheetId} onChange={e => setSettings(s => ({ ...s, spreadsheetId: e.target.value }))} placeholder="1AbC..." />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Google Apps Script Web App URL
            <input className={inputCls + ' mt-1'} value={settings.appsScriptUrl} onChange={e => setSettings(s => ({ ...s, appsScriptUrl: e.target.value }))} placeholder="https://script.google.com/macros/s/.../exec" />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Apps Script Shared Secret {settings.gasSecretConfigured && <span className="text-xs text-emerald-700">(configured)</span>}
            <input type="password" className={inputCls + ' mt-1'} value={settings.gasSecret} onChange={e => setSettings(s => ({ ...s, gasSecret: e.target.value }))} placeholder="Leave blank to keep existing secret" />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Batch Size (1–50)
            <input type="number" min="1" max="50" className={inputCls + ' mt-1'} value={settings.batchSize} onChange={e => setSettings(s => ({ ...s, batchSize: Number(e.target.value) || 10 }))} />
          </label>
          <div className="space-y-2 text-sm text-slate-700">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={Boolean(settings.autoImport)} onChange={e => setSettings(s => ({ ...s, autoImport: e.target.checked }))} />
              Enable automatic import (default disabled; manual Preview → Confirm recommended)
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={Boolean(settings.autoPublish)} onChange={e => setSettings(s => ({ ...s, autoPublish: e.target.checked }))} />
              Enable automatic publishing (default disabled)
            </label>
          </div>
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className={btnPrimary}>Save Settings</button>
            <button type="button" disabled={busy} onClick={handleTestGas} className={btnSecondary}>Test Connection</button>
          </div>
        </form>
      )}
    </div>
  );
}
