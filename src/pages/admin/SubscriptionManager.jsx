// src/pages/admin/SubscriptionManager.jsx
// SubscriptionX admin console: 21 tabs covering catalog, subscriptions,
// payments, CRM, analytics, recommendations, notifications and settings.

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { booksEnabled } from '../../booksenginex/client';
import { bookIdPattern, bookPermissions } from '../../../booksenginex/permissions.mjs';
import {
  Activity, AlertTriangle, BarChart3, Bell, Brain, Check, CreditCard, Download,
  Eye, FileText, Gift, LayoutDashboard, Loader2, Package, Pencil, Plus,
  RefreshCw, Search, Settings, Shield, Tag, TrendingUp, Trash2, Users, X
} from 'lucide-react';
import {
  adminArchivePackage, adminArchivePlan, adminCreateRefund, adminFetchAnalytics,
  adminProposeCommercialForm, adminFetchAuditLogs, adminFetchCatalog, adminFetchCoupons, adminFetchCustomers,
  adminFetchCustomerProfile, adminFetchEntitlements, adminFetchEvents, adminFetchNotifications, adminFetchPackages,
  adminFetchPayments, adminFetchPlans, adminFetchPlanVersions, adminFetchPackageVersions, adminFetchRefunds, adminFetchSettings,
  adminFetchSubscriptions, adminGrantAccess, adminRevokeEntitlement,
  adminSaveCoupon, adminSaveCustomer, adminSavePackage, adminSavePlan,
  adminSaveSettings, adminSendNotification, adminToggleCoupon, adminUpdateSubscription,
  adminFetchBenefits, adminSaveBenefit, adminArchiveBenefit,
  adminFetchContentPrices, adminSyncContentPrices, adminSaveContentPrice,
  adminFetchFileAccessRequests, adminDownloadEventsCsv
} from '../../services/subscriptionService';

const TABS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'individual', label: 'Individual Pricing', icon: Tag },
  { id: 'benefits', label: 'Benefits', icon: Gift },
  { id: 'plans', label: 'Plan Manager', icon: CrownIcon },
  { id: 'packages', label: 'Package Manager', icon: Package },
  { id: 'subscriptions', label: 'Subscriptions', icon: Users },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'payments', label: 'Payments', icon: CreditCard },
  { id: 'refunds', label: 'Refunds', icon: RefreshCw },
  { id: 'coupons', label: 'Coupons', icon: Tag },
  { id: 'access', label: 'Access Control', icon: Shield },
  { id: 'file-requests', label: 'File Requests', icon: FileText },
  { id: 'logger', label: 'LoggerX', icon: Activity },
  { id: 'crm', label: 'CRM Analytics', icon: Users },
  { id: 'revenue', label: 'Revenue Analytics', icon: TrendingUp },
  { id: 'content', label: 'Content Analytics', icon: FileText },
  { id: 'search', label: 'Search Analytics', icon: Search },
  { id: 'exams', label: 'Exam Analytics', icon: BarChart3 },
  { id: 'funnel', label: 'Funnel', icon: TrendingUp },
  { id: 'retention', label: 'Retention', icon: BarChart3 },
  { id: 'recommendations', label: 'Recommendations', icon: Brain },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'audit', label: 'Audit Logs', icon: Eye },
  { id: 'settings', label: 'Settings', icon: Settings }
];

const money = (value) => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const number = (value) => Number(value || 0).toLocaleString('en-IN');
const dateLabel = (value) => {
  if (!value) return '—';
  const date = new Date(Number(value));
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};
const dateTimeLabel = (value) => {
  if (!value) return '—';
  const date = new Date(Number(value));
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
const inputDate = (value) => {
  if (!value) return '';
  const date = new Date(Number(value));
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
};
// LoggerX displays IST for operators while storing UTC epoch milliseconds.
const istDateTimeLabel = (value) => {
  if (!value) return '—';
  const date = new Date(Number(value));
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

function CrownIcon(props) {
  return <Gift {...props} />;
}

function downloadCsv(filename, rows, columns) {
  if (!rows?.length) return;
  const escape = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const content = [
    columns.map((column) => escape(column.label)).join(','),
    ...rows.map((row) => columns.map((column) => escape(column.value(row))).join(','))
  ].join('\n');
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function useAdminData(fetcher, deps = []) {
  const fetchRef = useRef(fetcher);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const depsKey = JSON.stringify(deps || []);

  useEffect(() => {
    fetchRef.current = fetcher;
  });

  const reload = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      const result = await fetchRef.current();
      setData(result);
      return result;
    } catch (loadError) {
      setError(loadError.message || 'Could not load data');
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) reload();
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depsKey]);
  return { data, loading, error, reload, setData };
}

function Panel({ title, description, actions, children }) {
  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title && <h2 className="text-base font-bold text-gray-900">{title}</h2>}
            {description && <p className="mt-1 text-xs text-gray-500">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

function Button({ children, icon: Icon, variant = 'primary', className = '', ...props }) {
  const styles = {
    primary: 'bg-green-600 text-white hover:bg-green-700',
    secondary: 'border border-gray-300 bg-white text-gray-700 hover:bg-gray-50',
    danger: 'bg-red-600 text-white hover:bg-red-700',
    ghost: 'text-green-700 hover:bg-green-50'
  };
  return (
    <button
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${styles[variant]} ${className}`}
      {...props}
    >
      {Icon && <Icon size={14} />}
      {children}
    </button>
  );
}

function Badge({ children, tone = 'gray' }) {
  const styles = {
    green: 'bg-green-100 text-green-800',
    red: 'bg-red-100 text-red-700',
    amber: 'bg-amber-100 text-amber-800',
    blue: 'bg-blue-100 text-blue-800',
    purple: 'bg-purple-100 text-purple-800',
    gray: 'bg-gray-100 text-gray-700'
  };
  return <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${styles[tone] || styles.gray}`}>{children}</span>;
}

function Stat({ label, value, hint, tone = 'green' }) {
  const tones = {
    green: 'from-green-50 to-white text-green-700',
    blue: 'from-blue-50 to-white text-blue-700',
    purple: 'from-purple-50 to-white text-purple-700',
    amber: 'from-amber-50 to-white text-amber-700'
  };
  return (
    <div className={`rounded-xl border border-gray-200 bg-gradient-to-br p-3 ${tones[tone] || tones.green}`}>
      <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</p>
      <p className="mt-1 text-xl font-extrabold text-gray-900">{value}</p>
      {hint && <p className="mt-0.5 text-[10px] text-gray-500">{hint}</p>}
    </div>
  );
}

function Table({ columns, rows, empty = 'No records found.', onRowClick, isExpanded, renderExpanded }) {
  if (!rows?.length) return <div className="rounded-xl border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500">{empty}</div>;
  return (
    <div className="overflow-x-auto rounded-xl border border-gray-200">
      <table className="min-w-full text-left text-xs">
        <thead className="bg-gray-50 text-[10px] uppercase tracking-wide text-gray-500">
          <tr>{columns.map((column) => <th key={column.key} className="whitespace-nowrap px-3 py-2 font-bold">{column.label}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-gray-100 bg-white">
          {rows.map((row, index) => (
            <Fragment key={row.id || row.event_id || row.key || index}>
              <tr
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={`hover:bg-gray-50 ${onRowClick ? 'cursor-pointer' : ''}`}
              >
                {columns.map((column) => (
                  <td key={column.key} className="whitespace-nowrap px-3 py-2 text-gray-700">{column.render ? column.render(row) : row[column.key]}</td>
                ))}
              </tr>
              {renderExpanded && isExpanded?.(row) ? (
                <tr className="bg-gray-50">
                  <td colSpan={columns.length} className="px-3 py-3">{renderExpanded(row)}</td>
                </tr>
              ) : null}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ErrorBox({ message }) {
  if (!message) return null;
  return (
    <div className="mb-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
      <AlertTriangle size={15} className="mt-0.5 shrink-0" /> {message}
    </div>
  );
}

function Loading() {
  return <div className="flex items-center justify-center py-10"><Loader2 size={24} className="animate-spin text-green-600" /></div>;
}

function Modal({ title, onClose, children, wide = false }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onClick={onClose}>
      <div
        className={`max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl sm:rounded-2xl ${wide ? 'max-w-3xl' : 'max-w-xl'}`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-bold text-gray-900">{title}</h3>
          <button onClick={onClose} className="rounded-lg p-1 text-gray-500 hover:bg-gray-100"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Field({ label, children, hint }) {
  return (
    <label className="block">
      <span className="text-[11px] font-semibold text-gray-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[10px] text-gray-500">{hint}</span>}
    </label>
  );
}

const inputClass = 'mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-green-500';

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

function OverviewTab() {
  const { data, loading, error, reload } = useAdminData(() => adminFetchAnalytics('overview'), []);
  const stats = data || {};
  return (
    <div className="space-y-4">
      <Panel
        title="SubscriptionX overview"
        description="Live revenue, subscriptions and customer health."
        actions={<Button icon={RefreshCw} variant="secondary" onClick={() => reload()}>Refresh</Button>}
      >
        <ErrorBox message={error} />
        {loading ? <Loading /> : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Total revenue" value={money(stats.totalRevenue)} hint={`${money(stats.revenue30d)} in 30 days`} />
            <Stat label="Paid orders" value={number(stats.paidOrders)} hint={`${stats.conversionRate || 0}% order conversion`} tone="blue" />
            <Stat label="Active subscriptions" value={number(stats.activeSubscriptions)} hint={`${number(stats.expiringSoon)} expiring soon`} tone="purple" />
            <Stat label="Customers" value={number(stats.customers)} hint={`${number(stats.newCustomers30d)} new in 30 days`} tone="amber" />
            <Stat label="Average order value" value={money(stats.averageOrderValue)} />
            <Stat label="Refunds" value={money(stats.refunds)} tone="amber" />
            <Stat label="Events (30d)" value={number(stats.events30d)} tone="blue" />
            <Stat label="All orders" value={number(stats.orders)} tone="purple" />
          </div>
        )}
      </Panel>
      <Panel title="Operating notes">
        <ul className="space-y-2 text-xs text-gray-600">
          <li className="flex gap-2"><Check size={14} className="mt-0.5 shrink-0 text-green-600" /> Prices and coupon discounts are resolved on the server; the browser never sends an amount.</li>
          <li className="flex gap-2"><Check size={14} className="mt-0.5 shrink-0 text-green-600" /> Razorpay signatures and webhooks are verified before access is granted.</li>
          <li className="flex gap-2"><AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-600" /> Refunds create a real gateway refund. Use the Refunds tab only after confirming the payment id.</li>
          <li className="flex gap-2"><AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-600" /> Keep the legacy <code className="rounded bg-gray-100 px-1">/pricing</code> route live until SubscriptionX catalog and reconciliation are approved.</li>
        </ul>
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Individual pricing
// ---------------------------------------------------------------------------

const EMPTY_CONTENT_PRICE = { contentType: 'file', contentId: '', name: '', freeMark: null, sourcePrice: null, individualPrice: '', sellable: false };

function IndividualPricingTab() {
  const [filters, setFilters] = useState({ type: '', review: '', search: '' });
  const [query, setQuery] = useState({ type: '', review: '', search: '' });
  const { data, loading, error, reload } = useAdminData(() => adminFetchContentPrices(query), [query]);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');

  const sync = async () => {
    setNotice('');
    try {
      const result = await adminSyncContentPrices();
      const counts = result.counts || {};
      const summary = `Synced ${result.synced || 0} items: ${counts.mock || 0} mock tests, ${counts.quiz || 0} quizzes, ${counts.file || 0} files.`;
      setNotice(result.warnings?.length ? `${summary} ${result.warnings.join('; ')}` : summary);
      await reload(true);
    } catch (syncError) {
      setFormError(syncError.message);
    }
  };

  const save = async () => {
    setSaving(true);
    setFormError('');
    try {
      await adminSaveContentPrice({
        contentType: editing.content_type,
        contentId: editing.content_id,
        individualPrice: editing.individual_price === '' ? null : Number(editing.individual_price),
        sellable: Boolean(editing.sellable)
      });
      setEditing(null);
      await reload(true);
    } catch (saveError) {
      setFormError(saveError.message);
    } finally {
      setSaving(false);
    }
  };

  const totals = data?.totals || [];
  const reviewCount = (review) => totals.filter((row) => row.review === review).reduce((sum, row) => sum + Number(row.count || 0), 0);

  return (
    <Panel
      title="Individual pricing"
      description="Server-verified prices for buying one file, mock test, quiz or book. The browser never supplies the amount."
      actions={<Button icon={Download} onClick={sync}>Sync live catalog</Button>}
    >
      <ErrorBox message={error || formError} />
      {notice && <p className="mb-2 rounded border border-green-200 bg-green-50 p-2 text-xs text-green-800">{notice}</p>}
      <div className="mb-3 grid gap-2 sm:grid-cols-3">
        <Stat label="Paid with invalid price" value={reviewCount('invalid_price') + reviewCount('missing_price') + reviewCount('missing_mark')} tone="amber" />
        <Stat label="Sellable individually" value={(data?.prices || []).filter((row) => row.sellable).length} tone="green" />
        <Stat label="Last synced" value={data?.syncedAt ? dateTimeLabel(data.syncedAt) : 'Never'} />
      </div>
      <div className="mb-3 flex flex-wrap gap-2">
        <select className={inputClass} value={filters.type} onChange={(e) => setFilters({ ...filters, type: e.target.value })}>
          <option value="">All content types</option><option value="file">Files</option><option value="mock">Mock tests</option><option value="quiz">Quizzes</option><option value="book">Onlibry Books</option>
        </select>
        <select className={inputClass} value={filters.review} onChange={(e) => setFilters({ ...filters, review: e.target.value })}>
          <option value="">All price states</option><option value="invalid_price">Invalid price</option><option value="missing_price">Missing price</option><option value="missing_mark">Missing marking</option><option value="ok">Valid</option>
        </select>
        <input className={inputClass} placeholder="Search name, id or category" value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} />
        <Button variant="secondary" icon={Search} onClick={() => setQuery(filters)}>Search</Button>
      </div>
      {loading ? <Loading /> : (
        <Table
          rows={data?.prices || []}
          empty="No synced content yet. Use Sync live catalog."
          columns={[
            { key: 'name', label: 'Content', render: (row) => <div><p className="font-semibold text-gray-900">{row.name || row.content_id}</p><p className="text-[10px] text-gray-500">{row.content_type} · {row.content_id}</p></div> },
            { key: 'category', label: 'Category', render: (row) => row.category || '-' },
            { key: 'mark', label: 'Marking', render: (row) => row.free_mark === 1 ? <Badge tone="green">Free</Badge> : row.free_mark === 0 ? <Badge tone="blue">Paid</Badge> : <Badge tone="amber">Missing</Badge> },
            { key: 'source', label: 'Catalog price', render: (row) => row.source_price === null ? '-' : money(row.source_price) },
            { key: 'review', label: 'Review', render: (row) => <Badge tone={row.review === 'ok' ? 'green' : 'amber'}>{row.review.replace(/_/g, ' ')}</Badge> },
            { key: 'sell', label: 'Individual', render: (row) => row.sellable ? <Badge tone="green">{money(row.individual_price ?? row.source_price)}</Badge> : <span className="text-xs text-gray-400">Not sold</span> },
            { key: 'actions', label: '', render: (row) => row.content_type === 'file' ? <Link className="underline" to="/admin/files">Edit in Files</Link> : row.content_type === 'book' ? <Link className="underline" to={'/admin/books/' + row.content_id + '/edit?open=pricing'}>Edit in Books</Link> : <Button variant="ghost" icon={Pencil} onClick={() => { setFormError(''); setEditing({ ...row, individual_price: row.individual_price ?? '' }); }}>Edit</Button> }
          ]}
        />
      )}
      {editing && (
        <Modal title="Individual sale settings" onClose={() => setEditing(null)}>
          <ErrorBox message={formError} />
          <p className="mb-3 text-xs text-gray-600">{editing.name} · {editing.content_type}</p>
          <div className="grid gap-3">
            <Field label="Individual price (₹)" hint="Leave blank to use the live catalog price.">
              <input type="number" min="0" className={inputClass} value={editing.individual_price} onChange={(e) => setEditing({ ...editing, individual_price: e.target.value })} />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={Boolean(editing.sellable)} onChange={(e) => setEditing({ ...editing, sellable: e.target.checked })} />
              Sell this item individually
            </label>
            <p className="text-[11px] text-gray-500">Only Paid content with a positive price can be sold. Free content stays free.</p>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
            <Button icon={saving ? Loader2 : Check} onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
          </div>
        </Modal>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Benefits
// ---------------------------------------------------------------------------

const emptyBenefit = {
  name: '', description: '', benefit_type: 'download', price: 0, original_price: 0,
  validity_duration: 30, validity_unit: 'days', is_lifetime: false, scopeMode: 'all',
  category: '', bookId: '', free_allowance: 0, reset_policy: 'lifetime', status: 'active',
  visibility: 'public', display_order: 0
};

function benefitScope(benefit) {
  const scope = benefit.scope || [];
  if (scope.length === 1 && scope[0].type === 'all_website' && scope[0].id === '*') return { scopeMode: 'all', category: '' };
  if (scope.length === 1 && scope[0].type === 'file' && scope[0].id === '*') return { scopeMode: 'files', category: '' };
  if (scope.length === 1 && scope[0].type === 'mock' && scope[0].id === '*') return { scopeMode: 'mocks', category: '' };
  if (scope.length === 1 && scope[0].type === 'quiz' && scope[0].id === '*') return { scopeMode: 'quizzes', category: '' };
  if (scope.length === 1 && scope[0].type === 'book') return {
    scopeMode: scope[0].id === '*' ? 'books' : 'book', bookId: scope[0].id === '*' ? '' : scope[0].id, category: ''
  };
  if (scope.length === 1 && scope[0].type === 'category') return { scopeMode: 'category', category: scope[0].id };
  return { scopeMode: 'existing', category: '' };
}

function scopeFromForm(form) {
  if (form.scopeMode === 'existing') return form.scope || [];
  if (form.scopeMode === 'all') return [{type:'all_website',id:'*'}];
  if (form.scopeMode === 'files') return [{ type: 'file', id: '*' }];
  if (form.scopeMode === 'mocks') return [{ type: 'mock', id: '*' }];
  if (form.scopeMode === 'quizzes') return [{ type: 'quiz', id: '*' }];
  if (form.scopeMode === 'books') return [{ type: 'book', id: '*' }];
  if (form.scopeMode === 'book' && form.bookId?.trim()) return [{ type: 'book', id: form.bookId.trim() }];
  if (form.scopeMode === 'category' && form.category.trim()) return [{ type: 'category', id: form.category.trim() }];
  return [];
}

function BenefitEditor({ benefit, onClose, onSaved }) {
  const [form, setForm] = useState(() => benefit?.id ? { ...benefit, ...benefitScope(benefit) } : { ...emptyBenefit });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const bookBenefit = form.benefit_type.startsWith('book_');

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await adminSaveBenefit({
        id: form.id, name: form.name, description: form.description, benefit_type: form.benefit_type,
        price: form.price, original_price: form.original_price,
        validity_duration: form.validity_duration, validity_unit: form.validity_unit,
        is_lifetime: Boolean(form.is_lifetime), scope: scopeFromForm(form),
        free_allowance: form.free_allowance, reset_policy: form.reset_policy,
        status: form.status, visibility: form.visibility, display_order: form.display_order
      });
      await onSaved();
      onClose();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={form.id ? 'Edit benefit' : 'Create benefit'} onClose={onClose} wide>
      <ErrorBox message={error} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Benefit name"><input className={inputClass} value={form.name} onChange={(e) => update('name', e.target.value)} /></Field>
        <Field label="Benefit type">
          <select className={inputClass} value={form.benefit_type} onChange={(e) => {
            const type=e.target.value;
            setForm(current => ({ ...current, benefit_type: type,
              scopeMode: type.startsWith('book_') && !['books','book','existing'].includes(current.scopeMode) ? 'books' :
                ['download','explanation'].includes(type) && ['books','book'].includes(current.scopeMode) ? 'all' : current.scopeMode }));
          }}>
            <option value="download">Download access</option>
            <option value="ad_free">Go ad-free</option>
            <option value="explanation">Explanation access</option>
            <option value="book_read">Book reading</option>
            <option value="book_pdf">Book PDF download</option>
            <option value="book_offline">Offline books</option>
          </select>
        </Field>
        <Field label="Selling price (₹)"><input type="number" min="0" className={inputClass} value={form.price} onChange={(e) => update('price', e.target.value)} /></Field>
        <Field label="Original price (₹)"><input type="number" min="0" className={inputClass} value={form.original_price} onChange={(e) => update('original_price', e.target.value)} /></Field>
        <Field label="Validity">
          <div className="mt-1 flex gap-2">
            <input type="number" min="1" className="w-24 rounded-lg border border-gray-300 px-3 py-2 text-sm" value={form.validity_duration} onChange={(e) => update('validity_duration', e.target.value)} />
            <select className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm" value={form.validity_unit} onChange={(e) => update('validity_unit', e.target.value)}>
              <option value="days">Days</option><option value="weeks">Weeks</option><option value="months">Months</option><option value="years">Years</option><option value="lifetime">Lifetime</option>
            </select>
          </div>
        </Field>
        <Field label="Status">
          <select className={inputClass} value={form.status} onChange={(e) => update('status', e.target.value)}>
            <option value="active">Active</option><option value="inactive">Inactive</option><option value="archived">Archived</option>
          </select>
        </Field>
        <Field label="Visibility">
          <select className={inputClass} value={form.visibility} onChange={(e) => update('visibility', e.target.value)}>
            <option value="public">Public</option><option value="hidden">Hidden</option>
          </select>
        </Field>
        <Field label="Applicable content">
          <select className={inputClass} value={form.scopeMode} onChange={(e) => update('scopeMode', e.target.value)}>
            {!bookBenefit && <><option value="all">All applicable content</option>
              <option value="files">All free files</option><option value="mocks">All mock tests</option>
              <option value="quizzes">All quizzes</option><option value="category">One category</option></>}
            {form.scopeMode === 'existing' && <option value="existing">Keep existing scope</option>}
            {(bookBenefit || form.benefit_type === 'ad_free') && <>
              <option value="books">All Onlibry Books</option><option value="book">One book</option>
            </>}
          </select>
        </Field>
        {form.scopeMode === 'book' && <Field label="Book ID">
          <input className={inputClass} value={form.bookId || ''} onChange={(e) => update('bookId', e.target.value)} />
        </Field>}
        {form.scopeMode === 'category' && (
          <Field label="Category name"><input className={inputClass} value={form.category} onChange={(e) => update('category', e.target.value)} /></Field>
        )}
        <Field label="Display order"><input type="number" className={inputClass} value={form.display_order} onChange={(e) => update('display_order', e.target.value)} /></Field>
        {form.benefit_type === 'explanation' && (
          <Field label="Reference free allowance" hint="The global allowance in Settings controls the actual free quota.">
            <input type="number" min="0" className={inputClass} value={form.free_allowance} onChange={(e) => update('free_allowance', e.target.value)} />
          </Field>
        )}
        <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
          <label className="flex items-center gap-2 text-xs font-medium text-gray-700"><input type="checkbox" checked={Boolean(form.is_lifetime)} onChange={(e) => update('is_lifetime', e.target.checked)} /> Lifetime access</label>
        </div>
        <div className="sm:col-span-2"><Field label="Description"><textarea className={inputClass} rows="2" value={form.description} onChange={(e) => update('description', e.target.value)} /></Field></div>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button icon={saving ? Loader2 : Check} onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save benefit'}</Button>
      </div>
    </Modal>
  );
}

function BenefitsTab() {
  const { data: benefits, loading, error, reload } = useAdminData(() => adminFetchBenefits(), []);
  const [editing, setEditing] = useState(null);

  const archive = async (benefit) => {
    if (!window.confirm(`Archive ${benefit.name}? Existing active grants stay intact.`)) return;
    await adminArchiveBenefit(benefit.id, 'archived');
    await reload(true);
  };

  return (
    <Panel title="Independent benefits" description="Download, ad-free and explanation products sold without a full subscription." actions={<Button icon={Plus} onClick={() => setEditing({})}>New benefit</Button>}>
      <ErrorBox message={error} />
      {loading ? <Loading /> : (
        <Table
          rows={benefits || []}
          empty="No benefits yet."
          columns={[
            { key: 'name', label: 'Benefit', render: (row) => <div><p className="font-semibold text-gray-900">{row.name}</p><p className="text-[10px] text-gray-500">{row.id}</p></div> },
            { key: 'type', label: 'Type', render: (row) => <Badge tone="purple">{row.benefit_type}</Badge> },
            { key: 'price', label: 'Price', render: (row) => money(row.price) },
            { key: 'validity', label: 'Validity', render: (row) => row.is_lifetime ? 'Lifetime' : `${row.validity_duration} ${row.validity_unit}` },
            { key: 'scope', label: 'Scope', render: (row) => (row.scope || []).length ? row.scope.map((item) => `${item.type}:${item.id}`).join(', ') : 'Scope unspecified' },
            { key: 'status', label: 'Status', render: (row) => <Badge tone={row.status === 'active' ? 'green' : row.status === 'archived' ? 'red' : 'amber'}>{row.status}</Badge> },
            { key: 'actions', label: '', render: (row) => (
              <div className="flex gap-1">
                <Button variant="ghost" icon={Pencil} onClick={() => setEditing(row)}>Edit</Button>
                {row.status !== 'archived' && <Button variant="ghost" icon={Trash2} onClick={() => archive(row)}>Archive</Button>}
              </div>
            ) }
          ]}
        />
      )}
      {editing && <BenefitEditor benefit={editing} onClose={() => setEditing(null)} onSaved={() => reload(true)} />}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Plans
// ---------------------------------------------------------------------------

const emptyPlan = {
  name: '', description: '', category: 'website', plan_type: 'custom', original_price: 0,
  selling_price: 0, validity_duration: 30, validity_unit: 'days', is_lifetime: false,
  is_renewable: true, is_featured: false, popular_label: '', display_order: 0,
  status: 'active', visibility: 'hidden', included_benefits: [], excluded_benefits: [],
  terms_conditions: '', packageIds: []
};

function CommercialProposal({kind,onApply,current,packages}) {
  const [prompt,setPrompt]=useState('');
  const [message,setMessage]=useState('');
  const [proposal,setProposal]=useState(null);
  const [meta,setMeta]=useState(null);
  const [busy,setBusy]=useState(false);
  const placeholder=kind==='plan'
    ? 'e.g. ₹499 for 3 months with CPGET files, mocks and quizzes, ad-free but no downloads'
    : 'e.g. All PDFs and all mock tests for 30 days at ₹199, ad-free, downloads allowed';

  async function generate() {
    setBusy(true);
    setProposal(null);
    setMeta(null);
    setMessage('');
    try {
      const result=await adminProposeCommercialForm(kind,prompt.trim(),current||null);
      const patch=result.patch||{};
      setProposal(Object.keys(patch).length?patch:null);
      setMeta(result);
      setMessage(
        !Object.keys(patch).length
          ? (result.clarification || 'No supported changes were found. Add a price, validity or access scope and try again.')
          : result.clarification || (result.source==='gemini' ? 'Gemini draft ready. Review it, then apply to the form.' : 'Draft ready from the local instruction parser. Review it, then apply to the form.')
      );
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  const packageNames=new Map((packages||[]).map(pkg=>[pkg.id,pkg.name]));
  const rows=[];
  if(proposal){
    if(proposal.name!==undefined) rows.push(['Name',proposal.name,'name','text']);
    if(proposal.category!==undefined) rows.push(['Category',proposal.category,'category','text']);
    if(proposal.plan_type!==undefined) rows.push(['Plan type',proposal.plan_type,'plan_type','select',['custom','category','complete','all_website']]);
    if(proposal.inclusion_mode!==undefined) rows.push(['Inclusion',proposal.inclusion_mode,'inclusion_mode','select',['static','dynamic']]);
    if(proposal.selling_price!==undefined) rows.push(['Selling price',money(proposal.selling_price),'selling_price','number']);
    if(proposal.original_price!==undefined) rows.push(['Original price',money(proposal.original_price),'original_price','number']);
    if(proposal.validity_duration!==undefined) rows.push(['Validity duration',proposal.validity_duration,'validity_duration','number']);
    if(proposal.validity_unit!==undefined) rows.push(['Validity unit',proposal.validity_unit,'validity_unit','select',['days','weeks','months','years','lifetime']]);
    if(proposal.packageIds?.length) rows.push(['Packages',proposal.packageIds.map(id=>packageNames.get(id)||id).join(', ')]);
    if(proposal.included_content?.length) rows.push(['Content',proposal.included_content.map(item=>`${item.type}: ${item.id==='*'?'all':item.id}`).join(', ')]);
    if(proposal.included_benefits?.length) rows.push(['Included benefits',proposal.included_benefits.join(', ')]);
    if(proposal.excluded_benefits?.length) rows.push(['Excluded benefits',proposal.excluded_benefits.join(', ')]);
    if(typeof proposal.ad_free_benefits==='boolean') rows.push(['Ad-free',proposal.ad_free_benefits?'Yes':'No','ad_free_benefits','checkbox']);
    if(typeof proposal.download_permissions==='boolean') rows.push(['Downloads',proposal.download_permissions?'Yes':'No','download_permissions','checkbox']);
    if(proposal.status!==undefined) rows.push(['Status',proposal.status,'status','select',['active','inactive','archived']]);
    if(proposal.visibility!==undefined) rows.push(['Visibility',proposal.visibility,'visibility','select',['public','hidden']]);
    if(typeof proposal.is_featured==='boolean') rows.push(['Featured',proposal.is_featured?'Yes':'No','is_featured','checkbox']);
    if(proposal.description!==undefined) rows.push(['Description',proposal.description,'description','textarea']);
  }
  const updateProposal=(key,type,value)=>setProposal(current=>current&&{...current,[key]:type==='number'?(value===''?'':Number(value)):type==='checkbox'?Boolean(value):value});

  return (
    <details className="mb-3 rounded-lg border border-gray-200 p-3" open={Boolean(proposal)}>
      <summary className="cursor-pointer text-sm font-semibold">Describe a {kind} with Gemini</summary>
      <label className="mt-2 block text-xs text-gray-600">
        Write in English, Hindi or Hinglish. The instruction is resolved against the live categories, packages and content catalog.
        <textarea className={inputClass} maxLength={1800} rows={3} placeholder={placeholder} value={prompt} onChange={event=>{setPrompt(event.target.value);setProposal(null);setMeta(null);setMessage('');}} />
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button variant="secondary" disabled={busy || !prompt.trim()} onClick={generate}>{busy?'Generating…':'Generate draft'}</Button>
        {proposal && <Button variant="secondary" onClick={()=>{onApply(proposal);setProposal(null);setMeta(null);setMessage('Draft applied. Review the form before saving.');}}>Apply draft to form</Button>}
      </div>
      {meta?.source && <p className="mt-2 text-[11px] text-gray-500">Source: {meta.source==='gemini'?'Gemini':'Local instruction parser'}{meta.warning?' · '+meta.warning:''}</p>}
      {meta?.unresolved?.length>0 && <p className="mt-2 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800">Select manually: {meta.unresolved.join(', ')}</p>}
      {rows.length>0 && <div className="mt-3 rounded-lg border border-green-200 bg-green-50/60 p-3">
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-green-800">Editable {kind} preview</p>
        <p className="mb-2 text-[11px] text-green-900">Edit any draft value below before applying it to the form.</p>
        <dl className="grid gap-2 text-xs sm:grid-cols-2">
          {rows.map(([label,value,key,type,options])=><div key={label} className="flex min-w-0 flex-col gap-1">
            <dt className="font-medium text-gray-700">{label}:</dt>
            <dd className="min-w-0 break-words text-gray-800">
              {!key ? String(value)
                : type==='select' ? <select className={inputClass} value={proposal[key]??''} onChange={event=>updateProposal(key,type,event.target.value)}>{options.map(option=><option key={option} value={option}>{option}</option>)}</select>
                : type==='checkbox' ? <label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(proposal[key])} onChange={event=>updateProposal(key,type,event.target.checked)}/>{proposal[key]?'Yes':'No'}</label>
                : type==='textarea' ? <textarea className={inputClass} rows={2} maxLength={800} value={proposal[key]??''} onChange={event=>updateProposal(key,type,event.target.value)}/>
                : <input className={inputClass} type={type==='number'?'number':'text'} min={type==='number'?0:undefined} value={proposal[key]??''} onChange={event=>updateProposal(key,type,event.target.value)}/>}
            </dd>
          </div>)}
        </dl>
      </div>}
      {message && <p role="status" className="mt-2 text-xs text-gray-700">{message}</p>}
    </details>
  );
}

function PlanEditor({ plan, packages, onClose, onSaved }) {
  const [form, setForm] = useState(() => ({
    ...emptyPlan,
    ...plan,
    included_benefits: plan?.included_benefits || [],
    excluded_benefits: plan?.excluded_benefits || [],
    packageIds: plan?.packageIds || []
  }));
  const [benefits, setBenefits] = useState((plan?.included_benefits || []).join('\n'));
  const [excluded, setExcluded] = useState((plan?.excluded_benefits || []).join('\n'));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const togglePackage = (id) => setForm((current) => ({
    ...current,
    packageIds: current.packageIds.includes(id) ? current.packageIds.filter((item) => item !== id) : [...current.packageIds, id]
  }));

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await adminSavePlan({
        ...form,
        included_benefits: benefits.split('\n').map((line) => line.trim()).filter(Boolean),
        excluded_benefits: excluded.split('\n').map((line) => line.trim()).filter(Boolean)
      });
      await onSaved();
      onClose();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={plan?.id ? 'Edit plan' : 'Create plan'} onClose={onClose} wide>
      <ErrorBox message={error} />
      <CommercialProposal kind="plan" current={form} packages={packages} onApply={({included_benefits, excluded_benefits, ...patch}) => {
        setForm(current => ({...current, ...patch}));
        if (included_benefits) setBenefits(included_benefits.join('\n'));
        if (excluded_benefits) setExcluded(excluded_benefits.join('\n'));
      }} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Plan name"><input className={inputClass} value={form.name} onChange={(e) => update('name', e.target.value)} /></Field>
        <Field label="Category"><input className={inputClass} value={form.category} onChange={(e) => update('category', e.target.value)} placeholder="CPGET, NEET, website…" /></Field>
        <Field label="Plan type">
          <select className={inputClass} value={form.plan_type} onChange={(e) => update('plan_type', e.target.value)}>
            <option value="custom">Custom (selected packages)</option>
            <option value="category">Category access</option>
            <option value="complete">Complete website</option>
            <option value="all_website">All website</option>
          </select>
        </Field>
        <Field label="Status">
          <select className={inputClass} value={form.status} onChange={(e) => update('status', e.target.value)}>
            <option value="active">Active</option><option value="inactive">Inactive</option><option value="archived">Archived</option>
          </select>
        </Field>
        <Field label="Selling price (₹)"><input type="number" min="0" className={inputClass} value={form.selling_price} onChange={(e) => update('selling_price', e.target.value)} /></Field>
        <Field label="Original price (₹)"><input type="number" min="0" className={inputClass} value={form.original_price} onChange={(e) => update('original_price', e.target.value)} /></Field>
        <Field label="Validity">
          <div className="mt-1 flex gap-2">
            <input type="number" min="1" className="w-24 rounded-lg border border-gray-300 px-3 py-2 text-sm" value={form.validity_duration} onChange={(e) => update('validity_duration', e.target.value)} />
            <select className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm" value={form.validity_unit} onChange={(e) => update('validity_unit', e.target.value)}>
              <option value="days">Days</option><option value="weeks">Weeks</option><option value="months">Months</option><option value="years">Years</option><option value="lifetime">Lifetime</option>
            </select>
          </div>
        </Field>
        <Field label="Visibility">
          <select className={inputClass} value={form.visibility} onChange={(e) => update('visibility', e.target.value)}>
            <option value="public">Public</option><option value="hidden">Hidden</option>
          </select>
        </Field>
        <Field label="Popular label"><input className={inputClass} value={form.popular_label} onChange={(e) => update('popular_label', e.target.value)} placeholder="Most popular" /></Field>
        <Field label="Display order"><input type="number" className={inputClass} value={form.display_order} onChange={(e) => update('display_order', e.target.value)} /></Field>
        <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
          <label className="flex items-center gap-2 text-xs font-medium text-gray-700"><input type="checkbox" checked={Boolean(form.is_featured)} onChange={(e) => update('is_featured', e.target.checked)} /> Featured</label>
          <label className="flex items-center gap-2 text-xs font-medium text-gray-700"><input type="checkbox" checked={Boolean(form.is_lifetime)} onChange={(e) => update('is_lifetime', e.target.checked)} /> Lifetime</label>
          <label className="flex items-center gap-2 text-xs font-medium text-gray-700"><input type="checkbox" checked={Boolean(form.is_renewable)} onChange={(e) => update('is_renewable', e.target.checked)} /> Renewable</label>
        </div>
        <div className="sm:col-span-2">
          <Field label="Description"><textarea className={inputClass} rows="2" value={form.description} onChange={(e) => update('description', e.target.value)} /></Field>
        </div>
        <Field label="Included benefits (one per line)"><textarea className={inputClass} rows="4" value={benefits} onChange={(e) => setBenefits(e.target.value)} /></Field>
        <Field label="Excluded benefits (one per line)"><textarea className={inputClass} rows="4" value={excluded} onChange={(e) => setExcluded(e.target.value)} /></Field>
        <div className="sm:col-span-2">
          <Field label="Content packages">
            <div className="mt-1 max-h-44 space-y-1 overflow-y-auto rounded-lg border border-gray-200 p-2">
              {packages.length === 0 && <p className="text-xs text-gray-500">Create a package first.</p>}
              {packages.map((pkg) => (
                <label key={pkg.id} className="flex items-center gap-2 rounded px-1 py-0.5 text-xs text-gray-700 hover:bg-gray-50">
                  <input type="checkbox" checked={form.packageIds.includes(pkg.id)} onChange={() => togglePackage(pkg.id)} />
                  <span className="font-medium">{pkg.name}{pkg.book_permissions ? ' · Includes books' : ''}</span>
                  <span className="text-gray-400">{pkg.status}</span>
                </label>
              ))}
            </div>
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Terms & conditions"><textarea className={inputClass} rows="2" value={form.terms_conditions || ''} onChange={(e) => update('terms_conditions', e.target.value)} /></Field>
        </div>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button icon={saving ? Loader2 : Check} onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save plan'}</Button>
      </div>
    </Modal>
  );
}

function PlanPreviewModal({ plan, packages, onClose }) {
  const attached = (packages || []).filter((pkg) => (plan.packageIds || []).includes(pkg.id));
  return (
    <Modal title="Plan preview" onClose={onClose}>
      <div className="rounded-2xl border border-green-200 bg-gradient-to-br from-green-50 to-white p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-gray-900">{plan.name || 'Untitled plan'}</h3>
          {plan.is_featured ? <Badge tone="green">Featured</Badge> : null}
        </div>
        {plan.popular_label ? <p className="mt-1 text-xs font-semibold text-green-700">{plan.popular_label}</p> : null}
        <p className="mt-2 text-2xl font-extrabold text-gray-900">{money(plan.selling_price)}</p>
        {Number(plan.original_price) > Number(plan.selling_price) ? <p className="text-xs text-gray-400 line-through">{money(plan.original_price)}</p> : null}
        <p className="mt-1 text-xs text-gray-600">{plan.is_lifetime ? 'Lifetime access' : `${plan.validity_duration} ${plan.validity_unit}`} · {plan.category || 'website'}</p>
        {plan.description ? <p className="mt-3 text-xs text-gray-600">{plan.description}</p> : null}
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <p className="text-[10px] font-bold uppercase text-gray-500">Included</p>
            <ul className="mt-1 space-y-1 text-xs text-gray-700">
              {(plan.included_benefits || []).length ? plan.included_benefits.map((item) => <li key={item}>✓ {item}</li>) : <li className="text-gray-400">No benefits listed.</li>}
            </ul>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase text-gray-500">Excluded</p>
            <ul className="mt-1 space-y-1 text-xs text-gray-700">
              {(plan.excluded_benefits || []).length ? plan.excluded_benefits.map((item) => <li key={item}>✕ {item}</li>) : <li className="text-gray-400">Nothing excluded.</li>}
            </ul>
          </div>
        </div>
        <div className="mt-3">
          <p className="text-[10px] font-bold uppercase text-gray-500">Packages</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {attached.length ? attached.map((pkg) => <Badge key={pkg.id} tone="blue">{pkg.name}</Badge>) : <span className="text-xs text-gray-400">No packages attached.</span>}
          </div>
        </div>
      </div>
      <div className="mt-4 flex justify-end"><Button variant="secondary" onClick={onClose}>Close</Button></div>
    </Modal>
  );
}

function VersionHistoryModal({ title, id, loader, onClose }) {
  const { data, loading, error } = useAdminData(() => loader(id), [id]);
  return (
    <Modal title={title} onClose={onClose} wide>
      <ErrorBox message={error} />
      {loading ? <Loading /> : (
        <Table rows={data || []} empty="No saved versions yet. Versions are created whenever the item is saved." columns={[
          { key: 'version', label: 'Version', render: (row) => `v${row.version_number}` },
          { key: 'created', label: 'Created (IST)', render: (row) => istDateTimeLabel(row.created_at) },
          { key: 'snapshot', label: 'Snapshot', render: (row) => <details><summary className="cursor-pointer text-[11px] text-green-700">View</summary><pre className="mt-1 max-h-56 max-w-[520px] overflow-auto rounded bg-gray-50 p-2 text-[10px]">{JSON.stringify(row.snapshot, null, 2)}</pre></details> }
        ]} />
      )}
    </Modal>
  );
}

function PlansTab() {
  const { data: plans, loading, error, reload } = useAdminData(() => adminFetchPlans(), []);
  const { data: packages } = useAdminData(() => adminFetchPackages(), []);
  const [editing, setEditing] = useState(null);
  const [preview, setPreview] = useState(null);
  const [versions, setVersions] = useState(null);
  const [archiveBusy, setArchiveBusy] = useState('');

  const archive = async (plan) => {
    if (!window.confirm(`Archive ${plan.name}? Existing subscribers keep access.`)) return;
    setArchiveBusy(plan.id);
    try {
      await adminArchivePlan(plan.id, 'archived');
      await reload(true);
    } finally {
      setArchiveBusy('');
    }
  };

  return (
    <Panel
      title="Plan manager"
      description="Dynamic plans with versioned snapshots. Prices are always resolved server-side."
      actions={<Button icon={Plus} onClick={() => setEditing({})}>New plan</Button>}
    >
      <ErrorBox message={error} />
      {loading ? <Loading /> : (
        <Table
          rows={plans || []}
          empty="No plans yet. Create your first plan."
          columns={[
            { key: 'name', label: 'Plan', render: (row) => <div><p className="font-semibold text-gray-900">{row.name}</p><p className="text-[10px] text-gray-500">{row.id}</p></div> },
            { key: 'type', label: 'Type', render: (row) => <Badge tone="blue">{row.plan_type}</Badge> },
            { key: 'price', label: 'Price', render: (row) => <span>{money(row.selling_price)}<span className="block text-[10px] text-gray-400 line-through">{money(row.original_price)}</span></span> },
            { key: 'validity', label: 'Validity', render: (row) => `${row.validity_duration} ${row.validity_unit}` },
            { key: 'packages', label: 'Packages', render: (row) => (row.packages || []).length },
            { key: 'status', label: 'Status', render: (row) => <Badge tone={row.status === 'active' ? 'green' : row.status === 'archived' ? 'red' : 'amber'}>{row.status}</Badge> },
            { key: 'actions', label: '', render: (row) => (
              <div className="flex items-center gap-1">
                <Button variant="ghost" icon={Eye} onClick={() => setPreview(row)}>Preview</Button>
                <Button variant="ghost" icon={Pencil} onClick={() => setEditing(row)}>Edit</Button>
                <Button variant="ghost" icon={Plus} onClick={() => setEditing({ ...row, id: undefined, name: `${row.name} (copy)`, status: 'inactive' })}>Copy</Button>
                <Button variant="ghost" icon={Activity} onClick={() => setVersions(row)}>History</Button>
                {row.status !== 'archived' && <Button variant="ghost" icon={Trash2} onClick={() => archive(row)} disabled={archiveBusy === row.id}>Archive</Button>}
              </div>
            ) }
          ]}
        />
      )}
      {editing && (
        <PlanEditor plan={editing} packages={packages || []} onClose={() => setEditing(null)} onSaved={() => reload(true)} />
      )}
      {preview && <PlanPreviewModal plan={preview} packages={packages || []} onClose={() => setPreview(null)} />}
      {versions && (
        <VersionHistoryModal
          title={`Version history · ${versions.name}`}
          id={versions.id}
          loader={adminFetchPlanVersions}
          onClose={() => setVersions(null)}
        />
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Packages
// ---------------------------------------------------------------------------

const emptyPackage = {
  name: '', description: '', original_price: 0, selling_price: 0, validity_duration: 30,
  validity_unit: 'days', is_lifetime: false, is_featured: false, display_order: 0,
  status: 'active', visibility: 'hidden', inclusion_mode: 'static', included_content: [],
  excluded_content: [], ad_free_benefits: false, download_permissions: true,
  explanation_benefits: false, conditions: [], condition_operator: 'AND', book_permissions: null
};

const CONDITION_FIELD_OPTIONS = [
  { value: 'category', label: 'Category' },
  { value: 'subject', label: 'Subject' },
  { value: 'subcategory', label: 'Subcategory' },
  { value: 'type', label: 'Content type' },
  { value: 'folder', label: 'Folder id' },
  { value: 'tag', label: 'Tag' },
  { value: 'course', label: 'Book course' },
  { value: 'university', label: 'Book university' },
  { value: 'examination', label: 'Book examination' },
  { value: 'language', label: 'Book language' },
  { value: 'year', label: 'Year' },
  { value: 'title', label: 'Title contains' },
  { value: 'free', label: 'Free mark (true/false)' }
];

function ConditionRow({ condition, onChange, onRemove }) {
  const values = Array.isArray(condition.values) ? condition.values.join(', ') : '';
  return (
    <div className="grid gap-2 rounded-lg border border-gray-200 p-2 sm:grid-cols-[1fr_1fr_2fr_auto]">
      <select className={inputClass} value={condition.field} onChange={(e) => onChange({ ...condition, field: e.target.value })}>
        {CONDITION_FIELD_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <select className={inputClass} value={condition.operator} onChange={(e) => onChange({ ...condition, operator: e.target.value })}>
        <option value="in">is any of</option>
        <option value="not_in">is none of</option>
        <option value="equals">equals</option>
        <option value="contains">contains</option>
      </select>
      <input
        className={inputClass}
        placeholder="Comma separated values"
        value={values}
        onChange={(e) => onChange({ ...condition, values: e.target.value.split(',').map((value) => value.trim()).filter(Boolean) })}
      />
      <Button variant="ghost" icon={Trash2} onClick={onRemove} aria-label="Remove condition" />
    </div>
  );
}

function PackageEditor({ pkg, onClose, onSaved }) {
  const [form, setForm] = useState(() => ({ ...emptyPackage, ...pkg, included_content: pkg?.included_content || [] }));
  const [content, setContent] = useState(() => (pkg?.included_content || []).map((item) => ({ type: item.type, id: item.id })));
  const [conditions, setConditions] = useState(() => (pkg?.conditions || []).map((condition) => ({
    field: condition.field || 'category',
    operator: condition.operator || 'in',
    values: Array.isArray(condition.values) ? condition.values : []
  })));
  const [catalog, setCatalog] = useState(null);
  const [catalogBusy, setCatalogBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [bookId, setBookId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  const loadCatalog = async () => {
    setCatalogBusy(true);
    try {
      setCatalog(await adminFetchCatalog());
    } catch (catalogError) {
      setError(catalogError.message);
    } finally {
      setCatalogBusy(false);
    }
  };

  const toggleContent = (item) => {
    setContent(current => {
      const matches = entry => entry.type === item.type && entry.id === item.id;
      return current.some(matches)
        ? current.filter(entry => !matches(entry))
        : [...current, {type:item.type,id:item.id}];
    });
  };

  const allItems = useMemo(() => [
    ...(catalog?.categories || []).map(category=>({type:'category',id:category,name:category})),
    ...(catalog?.books || []),
    ...(catalog?.files || []),
    ...(catalog?.mocktests || []),
    ...(catalog?.quizzes || [])
  ], [catalog]);
  const catalogScopes = [
    { type: 'file', id: '*', name: 'All PDFs' },
    { type: 'mock', id: '*', name: 'All mock tests' },
    { type: 'quiz', id: '*', name: 'All quizzes' },
    ...(booksEnabled ? [{ type: 'book', id: '*', name: 'All books' }] : []),
  ];
  const labelFor = item => [...catalogScopes, ...allItems].find(entry=>entry.type===item.type && entry.id===item.id)?.name || item.id;

  const catalogItems = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (query ? allItems.filter(item=>`${item.name} ${item.category || ''}`.toLowerCase().includes(query)) : allItems).slice(0,80);
  }, [allItems,search]);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      if (form.inclusion_mode === 'dynamic' && conditions.length === 0) {
        throw new Error('Add at least one condition for a dynamic package.');
      }
      await adminSavePackage({ ...form, included_content: content, conditions, condition_operator: form.condition_operator });
      await onSaved();
      onClose();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={pkg?.id ? 'Edit package' : 'Create package'} onClose={onClose} wide>
      <ErrorBox message={error} />
      <CommercialProposal kind="package" current={form} onApply={({included_content,...patch})=>{
        setForm(current=>({...current,...patch}));
        if(included_content) setContent(included_content);
      }} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Package name"><input className={inputClass} value={form.name} onChange={(e) => update('name', e.target.value)} /></Field>
        <Field label="Status">
          <select className={inputClass} value={form.status} onChange={(e) => update('status', e.target.value)}>
            <option value="active">Active</option><option value="inactive">Inactive</option><option value="archived">Archived</option>
          </select>
        </Field>
        <Field label="Selling price (₹)"><input type="number" min="0" className={inputClass} value={form.selling_price} onChange={(e) => update('selling_price', e.target.value)} /></Field>
        <Field label="Original price (₹)"><input type="number" min="0" className={inputClass} value={form.original_price} onChange={(e) => update('original_price', e.target.value)} /></Field>
        <Field label="Validity">
          <div className="mt-1 flex gap-2">
            <input type="number" min="1" className="w-24 rounded-lg border border-gray-300 px-3 py-2 text-sm" value={form.validity_duration} onChange={(e) => update('validity_duration', e.target.value)} />
            <select className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm" value={form.validity_unit} onChange={(e) => update('validity_unit', e.target.value)}>
              <option value="days">Days</option><option value="weeks">Weeks</option><option value="months">Months</option><option value="years">Years</option><option value="lifetime">Lifetime</option>
            </select>
          </div>
        </Field>
        <Field label="Inclusion mode">
          <select className={inputClass} value={form.inclusion_mode} onChange={(e) => update('inclusion_mode', e.target.value)}>
            <option value="static">Static (selected content)</option><option value="dynamic">Dynamic (future content)</option>
          </select>
        </Field>
        <Field label="Visibility">
          <select className={inputClass} value={form.visibility} onChange={(e) => update('visibility', e.target.value)}>
            <option value="public">Public</option><option value="hidden">Hidden</option>
          </select>
        </Field>
        <Field label="Display order"><input type="number" className={inputClass} value={form.display_order} onChange={(e) => update('display_order', e.target.value)} /></Field>
        <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
          <label className="flex items-center gap-2 text-xs font-medium text-gray-700"><input type="checkbox" checked={Boolean(form.is_featured)} onChange={(e) => update('is_featured', e.target.checked)} /> Featured</label>
          <label className="flex items-center gap-2 text-xs font-medium text-gray-700"><input type="checkbox" checked={Boolean(form.is_lifetime)} onChange={(e) => update('is_lifetime', e.target.checked)} /> Lifetime</label>
          <label className="flex items-center gap-2 text-xs font-medium text-gray-700"><input type="checkbox" checked={Boolean(form.ad_free_benefits)} onChange={(e) => update('ad_free_benefits', e.target.checked)} /> Ad-free</label>
          <label className="flex items-center gap-2 text-xs font-medium text-gray-700"><input type="checkbox" checked={Boolean(form.download_permissions)} onChange={(e) => update('download_permissions', e.target.checked)} /> Downloads</label>
          <label className="flex items-center gap-2 text-xs font-medium text-gray-700"><input type="checkbox" checked={Boolean(form.explanation_benefits)} onChange={(e) => update('explanation_benefits', e.target.checked)} /> Explanations</label>
        </div>
        {booksEnabled && <fieldset className="sm:col-span-2">
          <legend>Onlibry Books benefits</legend>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.book_permissions != null}
            onChange={event => update('book_permissions', event.target.checked ? bookPermissions.read : null)} /> Include book benefits</label>
          {form.book_permissions != null && <>
            {Object.entries({ read: 'Book reading', pdf: 'Book PDF downloads', offline: 'Book offline access' }).map(([key, label]) =>
              <label key={key} className="flex items-center gap-2 text-xs"><input type="checkbox"
                checked={Boolean(form.book_permissions & bookPermissions[key])}
                onChange={() => update('book_permissions', form.book_permissions ^ bookPermissions[key])} /> {label}</label>)}
            <p className="text-xs text-gray-500">Select books below or use dynamic conditions. The Ad-free setting also applies to matching books.</p>
          </>}
        </fieldset>}
        {form.inclusion_mode === 'dynamic' && (
          <div className="sm:col-span-2">
            <Field
              label={`Dynamic conditions (${conditions.length})`}
              hint="Future content matching these conditions is included while the package is active. Purchased rule versions stay unchanged when the package is edited later."
            >
              <div className="mt-1 space-y-2">
                {conditions.map((condition, index) => (
                  <ConditionRow
                    key={index}
                    condition={condition}
                    onChange={(next) => setConditions((current) => current.map((entry, i) => (i === index ? next : entry)))}
                    onRemove={() => setConditions((current) => current.filter((_, i) => i !== index))}
                  />
                ))}
                {conditions.length === 0 && <p className="text-xs text-gray-500">No conditions yet.</p>}
              </div>
            </Field>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button variant="secondary" icon={Plus} onClick={() => setConditions((current) => [...current, { field: 'category', operator: 'in', values: [] }])}>Add condition</Button>
              <select className="rounded-lg border border-gray-300 px-2 py-1.5 text-xs" value={form.condition_operator} onChange={(e) => update('condition_operator', e.target.value)}>
                <option value="AND">Match all conditions</option>
                <option value="OR">Match any condition</option>
              </select>
            </div>
          </div>
        )}
        <div className="sm:col-span-2"><Field label="Description"><textarea className={inputClass} rows="2" value={form.description} onChange={(e) => update('description', e.target.value)} /></Field></div>
        <div className="sm:col-span-2">
          <Field label={`Included content (${content.length})`} hint="Select a content type or choose individual resources from the live catalog.">
            <div className="mt-1 flex flex-wrap gap-1 rounded-lg border border-gray-200 p-2">
              {content.length === 0 && <span className="text-xs text-gray-500">No content selected.</span>}
              {content.map((item) => (
                <span key={`${item.type}:${item.id}`} className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-1 text-[10px] font-semibold text-green-800">
                  {labelFor(item)}
                  <button aria-label={'Remove '+labelFor(item)} onClick={() => toggleContent(item)}><X size={11} /></button>
                </span>
              ))}
            </div>
          </Field>
          <div className="mt-2 flex flex-wrap gap-3">
            {catalogScopes.map(item => (
              <label key={item.type} className="flex items-center gap-1 text-xs">
                <input type="checkbox" checked={content.some(entry => entry.type === item.type && entry.id === '*')} onChange={() => toggleContent(item)} />
                {item.name}
              </label>
            ))}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <Button variant="secondary" icon={catalogBusy ? Loader2 : Download} onClick={loadCatalog} disabled={catalogBusy}>{catalogBusy ? 'Loading…' : 'Load live catalog'}</Button>
            {catalog && <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search catalog…" className="flex-1 rounded-lg border border-gray-300 px-2 py-1.5 text-xs" />}
          </div>
          {booksEnabled && form.book_permissions != null && <div className="mt-2 flex flex-wrap items-center gap-2">
            <input className={inputClass} aria-label="Book ID" placeholder="Book ID" value={bookId}
              onChange={event => setBookId(event.target.value.trim())} />
            <Button variant="secondary" disabled={!bookIdPattern.test(bookId) || content.some(item => item.type === 'book' && item.id === bookId)}
              onClick={() => { toggleContent({ type: 'book', id: bookId }); setBookId(''); }}>Add book by ID</Button>
            <Button variant="secondary" disabled={!bookIdPattern.test(bookId) || form.excluded_content.some(item => item.type === 'book' && item.id === bookId)}
              onClick={() => { update('excluded_content', [...form.excluded_content, { type: 'book', id: bookId }]); setBookId(''); }}>Exclude book by ID</Button>
            {form.excluded_content.filter(item => item.type === 'book').map(item => <button type="button" key={item.id}
              onClick={() => update('excluded_content', form.excluded_content.filter(entry => entry !== item))}>
              Remove book exclusion {labelFor(item)}
            </button>)}
          </div>}
          {catalog && (
            <div className="mt-2 max-h-44 space-y-1 overflow-y-auto rounded-lg border border-gray-200 p-2">
              {catalogItems.map(item=>(
                <label key={`${item.type}:${item.id}`} className="flex items-center gap-2 rounded px-2 py-1 text-xs hover:bg-green-50">
                  <input type="checkbox" checked={content.some(entry=>entry.type===item.type && entry.id===item.id)} onChange={()=>toggleContent(item)} />
                  <span className="truncate">{item.name} <span className="text-gray-500">({item.type})</span></span>
                </label>
              ))}
              {catalogItems.length === 0 && <p className="text-xs text-gray-500">No matching catalog items.</p>}
            </div>
          )}
        </div>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button icon={saving ? Loader2 : Check} onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save package'}</Button>
      </div>
    </Modal>
  );
}

function PackagePreviewModal({ pkg, onClose }) {
  const content = pkg.included_content || [];
  return (
    <Modal title="Package preview" onClose={onClose}>
      <div className="rounded-2xl border border-blue-200 bg-gradient-to-br from-blue-50 to-white p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-gray-900">{pkg.name || 'Untitled package'}</h3>
          {pkg.is_featured ? <Badge tone="blue">Featured</Badge> : null}
        </div>
        <p className="mt-2 text-2xl font-extrabold text-gray-900">{money(pkg.selling_price)}</p>
        {Number(pkg.original_price) > Number(pkg.selling_price) ? <p className="text-xs text-gray-400 line-through">{money(pkg.original_price)}</p> : null}
        <p className="mt-1 text-xs text-gray-600">{pkg.is_lifetime ? 'Lifetime access' : `${pkg.validity_duration} ${pkg.validity_unit}`} · {pkg.inclusion_mode === 'dynamic' ? 'Dynamic inclusion' : 'Static inclusion'}</p>
        {pkg.description ? <p className="mt-3 text-xs text-gray-600">{pkg.description}</p> : null}
        <div className="mt-3">
          <p className="text-[10px] font-bold uppercase text-gray-500">Included content ({content.length})</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {content.length ? content.map((item, index) => <Badge key={`${item.type}:${item.id}:${index}`} tone="blue">{item.type}:{item.id}</Badge>) : <span className="text-xs text-gray-400">No content attached.</span>}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {pkg.ad_free_benefits ? <Badge tone="purple">Ad-free</Badge> : null}
          {pkg.download_permissions ? <Badge tone="green">Downloads</Badge> : null}
          {pkg.explanation_benefits ? <Badge tone="blue">Explanations</Badge> : null}
        </div>
      </div>
      <div className="mt-4 flex justify-end"><Button variant="secondary" onClick={onClose}>Close</Button></div>
    </Modal>
  );
}

function PackagesTab() {
  const { data: packages, loading, error, reload } = useAdminData(() => adminFetchPackages(), []);
  const [editing, setEditing] = useState(null);
  const [preview, setPreview] = useState(null);
  const [versions, setVersions] = useState(null);

  const archive = async (pkg) => {
    if (!window.confirm(`Archive ${pkg.name}? Existing entitlements stay intact.`)) return;
    await adminArchivePackage(pkg.id, 'archived');
    await reload(true);
  };

  return (
    <Panel title="Package manager" description="Build reusable content collections from files, mock tests, quizzes, categories and subjects." actions={<Button icon={Plus} onClick={() => setEditing({})}>New package</Button>}>
      <ErrorBox message={error} />
      {loading ? <Loading /> : (
        <Table
          rows={packages || []}
          empty="No packages yet."
          columns={[
            { key: 'name', label: 'Package', render: (row) => <div><p className="font-semibold text-gray-900">{row.name}</p><p className="text-[10px] text-gray-500">{row.id}</p></div> },
            { key: 'content', label: 'Content', render: (row) => `${row.included_content?.length || 0} items` },
            { key: 'price', label: 'Price', render: (row) => money(row.selling_price) },
            { key: 'validity', label: 'Validity', render: (row) => `${row.validity_duration} ${row.validity_unit}` },
            { key: 'benefits', label: 'Benefits', render: (row) => <div className="flex gap-1">{row.ad_free_benefits && <Badge tone="purple">ad-free</Badge>}{row.download_permissions && <Badge tone="blue">downloads</Badge>}</div> },
            { key: 'status', label: 'Status', render: (row) => <Badge tone={row.status === 'active' ? 'green' : row.status === 'archived' ? 'red' : 'amber'}>{row.status}</Badge> },
            { key: 'actions', label: '', render: (row) => (
              <div className="flex flex-wrap gap-1">
                <Button variant="ghost" icon={Eye} onClick={() => setPreview(row)}>Preview</Button>
                <Button variant="ghost" icon={Pencil} onClick={() => setEditing(row)}>Edit</Button>
                <Button variant="ghost" icon={Plus} onClick={() => setEditing({ ...row, id: undefined, name: `${row.name} (copy)`, status: 'inactive' })}>Copy</Button>
                <Button variant="ghost" icon={Activity} onClick={() => setVersions(row)}>History</Button>
                {row.status !== 'archived' && <Button variant="ghost" icon={Trash2} onClick={() => archive(row)}>Archive</Button>}
              </div>
            ) }
          ]}
        />
      )}
      {editing && <PackageEditor pkg={editing} onClose={() => setEditing(null)} onSaved={() => reload(true)} />}
      {preview && <PackagePreviewModal pkg={preview} onClose={() => setPreview(null)} />}
      {versions && (
        <VersionHistoryModal
          title={`Version history · ${versions.name}`}
          id={versions.id}
          loader={adminFetchPackageVersions}
          onClose={() => setVersions(null)}
        />
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Subscriptions
// ---------------------------------------------------------------------------

function SubscriptionsTab() {
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState({ status: '', search: '' });
  const { data: subscriptions, loading, error, reload } = useAdminData(() => adminFetchSubscriptions(query), [query]);
  const [busy, setBusy] = useState('');

  const act = async (subscription, action) => {
    if (['cancel', 'revoke', 'expire'].includes(action) && !window.confirm(`${action} subscription for ${subscription.user_id}? This revokes active access.`)) return;
    let expiresAt;
    if (action === 'extend') {
      expiresAt = window.prompt('New expiry date (YYYY-MM-DD) or type "lifetime":', inputDate(subscription.expires_at));
      if (!expiresAt) return;
    }
    setBusy(subscription.id);
    try {
      await adminUpdateSubscription({ id: subscription.id, action, expiresAt });
      await reload(true);
    } catch (actionError) {
      window.alert(actionError.message);
    } finally {
      setBusy('');
    }
  };

  return (
    <Panel
      title="Subscriptions"
      description="Lifecycle controls: activate, extend, cancel, expire or revoke."
      actions={<Button icon={RefreshCw} variant="secondary" onClick={() => reload()}>Refresh</Button>}
    >
      <ErrorBox message={error} />
      <div className="mb-3 flex flex-wrap gap-2">
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-lg border border-gray-300 px-2 py-1.5 text-xs">
          <option value="">All statuses</option>
          {['active', 'trial', 'expiring_soon', 'expired', 'cancelled', 'suspended', 'refunded', 'revoked'].map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search user or plan…" className="min-w-[180px] flex-1 rounded-lg border border-gray-300 px-2 py-1.5 text-xs" />
        <Button variant="secondary" onClick={() => setQuery({ status, search })}>Apply filters</Button>
      </div>
      {loading ? <Loading /> : (
        <Table
          rows={subscriptions || []}
          empty="No subscriptions found."
          columns={[
            { key: 'user', label: 'User', render: (row) => <div><p className="font-semibold text-gray-900">{row.user_id}</p><p className="text-[10px] text-gray-500">{row.id}</p></div> },
            { key: 'plan', label: 'Plan', render: (row) => <div><p>{row.plan_name}</p><p className="text-[10px] text-gray-500">{row.plan_category}</p></div> },
            { key: 'status', label: 'Status', render: (row) => <Badge tone={row.status === 'active' ? 'green' : row.status === 'expiring_soon' ? 'amber' : row.status === 'revoked' ? 'red' : 'gray'}>{row.status}</Badge> },
            { key: 'dates', label: 'Period', render: (row) => <span>{dateLabel(row.starts_at)} → {row.expires_at ? dateLabel(row.expires_at) : 'Lifetime'}</span> },
            { key: 'actions', label: 'Actions', render: (row) => (
              <div className="flex flex-wrap gap-1">
                <Button variant="ghost" onClick={() => act(row, 'extend')} disabled={busy === row.id}>Extend</Button>
                {!['cancelled', 'revoked', 'expired'].includes(row.status) && <Button variant="ghost" onClick={() => act(row, 'cancel')} disabled={busy === row.id}>Cancel</Button>}
                {row.status !== 'revoked' && <Button variant="ghost" onClick={() => act(row, 'revoke')} disabled={busy === row.id}>Revoke</Button>}
              </div>
            ) }
          ]}
        />
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

function CustomersTab() {
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const { data: customers, loading, error, reload } = useAdminData(() => adminFetchCustomers(applied), [applied]);
  const [editing, setEditing] = useState(null);
  const [profileId, setProfileId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const saveCustomer = async () => {
    setSaving(true);
    setFormError('');
    try {
      await adminSaveCustomer({
        ...editing,
        segments: String(editing.segmentsText || '').split(',').map((value) => value.trim()).filter(Boolean)
      });
      setEditing(null);
      await reload(true);
    } catch (saveError) {
      setFormError(saveError.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel
      title="Customers (CRMX)"
      description="Customer profiles, spend, segments and private notes."
      actions={<Button icon={Search} variant="secondary" onClick={() => setApplied(search)}>Search</Button>}
    >
      <ErrorBox message={error} />
      <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by uid, name, email or phone…" className="mb-3 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
      {loading ? <Loading /> : (
        <Table
          rows={customers || []}
          empty="No customer profiles yet."
          onRowClick={(row) => setProfileId(row.user_id)}
          columns={[
            { key: 'user', label: 'Customer', render: (row) => <div><p className="font-semibold text-gray-900">{row.name || row.email || row.user_id}</p><p className="text-[10px] text-gray-500">{row.user_id}</p></div> },
            { key: 'contact', label: 'Contact', render: (row) => <div><p>{row.email || '—'}</p><p className="text-[10px] text-gray-500">{row.phone || ''}</p></div> },
            { key: 'segment', label: 'Segment', render: (row) => <Badge tone={row.segment === 'vip' ? 'purple' : row.segment === 'churned' ? 'red' : row.segment === 'at_risk' ? 'amber' : 'green'}>{row.segment}</Badge> },
            { key: 'spend', label: 'Spend', render: (row) => money(row.total_spend) },
            { key: 'subs', label: 'Active plans', render: (row) => row.activeSubscriptions },
            { key: 'active', label: 'Last active', render: (row) => dateTimeLabel(row.last_active_at) },
            { key: 'actions', label: '', render: (row) => <Button variant="ghost" icon={Pencil} onClick={(event) => { event.stopPropagation(); setFormError(''); setEditing({ ...row, segmentsText: (row.segments || []).join(', ') }); }}>Notes</Button> }
          ]}
        />
      )}

      {profileId && <CustomerProfileDrawer userId={profileId} onClose={() => setProfileId(null)} />}

      {editing && (
        <Modal title={`Customer · ${editing.user_id}`} onClose={() => setEditing(null)}>
          <ErrorBox message={formError} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name"><input className={inputClass} value={editing.name || ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></Field>
            <Field label="Email"><input className={inputClass} value={editing.email || ''} onChange={(e) => setEditing({ ...editing, email: e.target.value })} /></Field>
            <Field label="Phone"><input className={inputClass} value={editing.phone || ''} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} /></Field>
            <Field label="Manual segments (comma separated)"><input className={inputClass} value={editing.segmentsText || ''} onChange={(e) => setEditing({ ...editing, segmentsText: e.target.value })} /></Field>
            <div className="sm:col-span-2"><Field label="Private notes"><textarea className={inputClass} rows="4" value={editing.notes || ''} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} /></Field></div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
            <Button icon={saving ? Loader2 : Check} onClick={() => saveCustomer()} disabled={saving}>Save notes</Button>
          </div>
        </Modal>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Payments & Refunds
// ---------------------------------------------------------------------------

function PaymentsTab() {
  const { data, loading, error, reload } = useAdminData(() => adminFetchPayments(), []);
  return (
    <div className="space-y-4">
      <Panel title="Payments" description="Verified Razorpay payments and their orders." actions={<Button icon={RefreshCw} variant="secondary" onClick={() => reload()}>Refresh</Button>}>
        <ErrorBox message={error} />
        {loading ? <Loading /> : (
          <Table
            rows={data?.payments || []}
            empty="No payments yet."
            columns={[
              { key: 'payment', label: 'Payment', render: (row) => <div><p className="font-mono text-[10px] font-semibold text-gray-900">{row.razorpay_payment_id}</p><p className="text-[10px] text-gray-500">{row.id}</p></div> },
              { key: 'order', label: 'Order', render: (row) => <div><p className="font-mono text-[10px]">{row.order_id}</p><p className="text-[10px] text-gray-500">{row.item_type}:{row.item_id}</p></div> },
              { key: 'user', label: 'User', render: (row) => row.user_id },
              { key: 'amount', label: 'Amount', render: (row) => money(row.amount) },
              { key: 'status', label: 'Status', render: (row) => <Badge tone={row.status === 'captured' ? 'green' : row.status === 'failed' ? 'red' : 'amber'}>{row.status}</Badge> },
              { key: 'date', label: 'Date', render: (row) => dateTimeLabel(row.created_at) }
            ]}
          />
        )}
      </Panel>
      <Panel title="Orders" description="Every checkout attempt, including abandoned and failed orders.">
        {loading ? <Loading /> : (
          <Table
            rows={data?.orders || []}
            empty="No orders yet."
            columns={[
              { key: 'order', label: 'Order', render: (row) => <div><p className="font-mono text-[10px] font-semibold">{row.id}</p><p className="text-[10px] text-gray-500">{row.razorpay_order_id || '—'}</p></div> },
              { key: 'item', label: 'Item', render: (row) => row.snapshot?.name || row.item_id },
              { key: 'user', label: 'User', render: (row) => row.user_id },
              { key: 'amount', label: 'Amount', render: (row) => <div>{money(row.amount)}<span className="block text-[10px] text-gray-400">{row.coupon_code || ''}</span></div> },
              { key: 'status', label: 'Status', render: (row) => <Badge tone={row.status === 'paid' ? 'green' : row.status === 'failed' ? 'red' : row.status === 'refunded' ? 'purple' : 'amber'}>{row.status}</Badge> },
              { key: 'date', label: 'Created', render: (row) => dateTimeLabel(row.created_at) }
            ]}
          />
        )}
      </Panel>
    </div>
  );
}

function RefundsTab() {
  const { data: refunds, loading, error, reload } = useAdminData(() => adminFetchRefunds(), []);
  const [form, setForm] = useState({ orderId: '', amount: '', reason: '' });
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const submit = async () => {
    if (!window.confirm('Create a real Razorpay refund? This cannot be undone.')) return;
    setBusy(true);
    setFormError('');
    try {
      await adminCreateRefund(form);
      setForm({ orderId: '', amount: '', reason: '' });
      await reload(true);
    } catch (refundError) {
      setFormError(refundError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Panel title="Create refund" description="Full refunds revoke access. Partial refunds keep access active.">
        <ErrorBox message={formError} />
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Order id"><input className={inputClass} value={form.orderId} onChange={(e) => setForm({ ...form, orderId: e.target.value })} placeholder="subord_…" /></Field>
          <Field label="Amount (₹)" hint="Leave empty for a full refund."><input type="number" min="0" className={inputClass} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
          <Field label="Reason"><input className={inputClass} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field>
        </div>
        <div className="mt-3 flex justify-end"><Button icon={busy ? Loader2 : RefreshCw} variant="danger" onClick={submit} disabled={busy || !form.orderId}>{busy ? 'Processing…' : 'Create refund'}</Button></div>
      </Panel>
      <Panel title="Refund history" actions={<Button icon={RefreshCw} variant="secondary" onClick={() => reload()}>Refresh</Button>}>
        <ErrorBox message={error} />
        {loading ? <Loading /> : (
          <Table
            rows={refunds || []}
            empty="No refunds recorded."
            columns={[
              { key: 'order', label: 'Order', render: (row) => row.order_id },
              { key: 'gateway', label: 'Gateway refund', render: (row) => row.razorpay_refund_id || '—' },
              { key: 'amount', label: 'Amount', render: (row) => money(row.amount) },
              { key: 'reason', label: 'Reason', render: (row) => row.reason || '—' },
              { key: 'status', label: 'Status', render: (row) => <Badge tone={row.status === 'processed' ? 'green' : 'amber'}>{row.status}</Badge> },
              { key: 'date', label: 'Date', render: (row) => dateTimeLabel(row.created_at) }
            ]}
          />
        )}
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Coupons
// ---------------------------------------------------------------------------

const emptyCoupon = {
  code: '', description: '', discount_type: 'percentage', discount_value: 10,
  min_order_amount: 0, max_discount: '', valid_from: '', valid_until: '',
  total_limit: '', user_limit: 1, applicable_plans: '*', applicable_packages: '*',
  status: 'active'
};

function CouponsTab() {
  const { data: coupons, loading, error, reload } = useAdminData(() => adminFetchCoupons(), []);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const save = async () => {
    setSaving(true);
    setFormError('');
    try {
      await adminSaveCoupon({
        ...editing,
        applicable_plans: editing.applicable_plans === '*' ? ['*'] : String(editing.applicable_plans).split(',').map((v) => v.trim()).filter(Boolean),
        applicable_packages: editing.applicable_packages === '*' ? ['*'] : String(editing.applicable_packages).split(',').map((v) => v.trim()).filter(Boolean),
        valid_from: editing.valid_from ? new Date(editing.valid_from).getTime() : null,
        valid_until: editing.valid_until ? new Date(editing.valid_until).getTime() : null,
        total_limit: editing.total_limit || null,
        max_discount: editing.max_discount || null
      });
      setEditing(null);
      await reload(true);
    } catch (saveError) {
      setFormError(saveError.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel title="Coupons" description="Percentage or fixed discounts with usage limits." actions={<Button icon={Plus} onClick={() => { setFormError(''); setEditing({ ...emptyCoupon }); }}>New coupon</Button>}>
      <ErrorBox message={error} />
      {loading ? <Loading /> : (
        <Table
          rows={coupons || []}
          empty="No coupons yet."
          columns={[
            { key: 'code', label: 'Code', render: (row) => <span className="font-mono font-bold text-gray-900">{row.code}</span> },
            { key: 'discount', label: 'Discount', render: (row) => row.discount_type === 'percentage' ? `${row.discount_value}%${row.max_discount ? ` (max ${money(row.max_discount)})` : ''}` : money(row.discount_value) },
            { key: 'min', label: 'Min order', render: (row) => money(row.min_order_amount) },
            { key: 'usage', label: 'Usage', render: (row) => `${row.used_count || 0}${row.total_limit ? ` / ${row.total_limit}` : ''}` },
            { key: 'redemptions', label: 'Verified', render: (row) => `${row.redemptions || 0} (${money(row.redeemed_value)})` },
            { key: 'status', label: 'Status', render: (row) => <Badge tone={row.status === 'active' ? 'green' : 'red'}>{row.status}</Badge> },
            { key: 'actions', label: '', render: (row) => (
              <div className="flex gap-1">
                <Button variant="ghost" icon={Pencil} onClick={() => { setFormError(''); setEditing({ ...row, applicable_plans: row.applicable_plans?.join(',') || '*', applicable_packages: row.applicable_packages?.join(',') || '*', valid_from: row.valid_from ? inputDate(row.valid_from) : '', valid_until: row.valid_until ? inputDate(row.valid_until) : '' }); }}>Edit</Button>
                <Button variant="ghost" onClick={async () => { await adminToggleCoupon(row.id, row.status === 'active' ? 'inactive' : 'active'); await reload(true); }}>{row.status === 'active' ? 'Disable' : 'Enable'}</Button>
              </div>
            ) }
          ]}
        />
      )}

      {editing && (
        <Modal title={editing.id ? 'Edit coupon' : 'Create coupon'} onClose={() => setEditing(null)} wide>
          <ErrorBox message={formError} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Code"><input className={inputClass} value={editing.code} onChange={(e) => setEditing({ ...editing, code: e.target.value.toUpperCase() })} /></Field>
            <Field label="Status"><select className={inputClass} value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value })}><option value="active">Active</option><option value="inactive">Inactive</option></select></Field>
            <Field label="Type"><select className={inputClass} value={editing.discount_type} onChange={(e) => setEditing({ ...editing, discount_type: e.target.value })}><option value="percentage">Percentage</option><option value="fixed">Fixed amount</option></select></Field>
            <Field label="Discount value"><input type="number" className={inputClass} value={editing.discount_value} onChange={(e) => setEditing({ ...editing, discount_value: e.target.value })} /></Field>
            <Field label="Minimum order (₹)"><input type="number" className={inputClass} value={editing.min_order_amount} onChange={(e) => setEditing({ ...editing, min_order_amount: e.target.value })} /></Field>
            <Field label="Maximum discount (₹)"><input type="number" className={inputClass} value={editing.max_discount || ''} onChange={(e) => setEditing({ ...editing, max_discount: e.target.value })} /></Field>
            <Field label="Total usage limit"><input type="number" className={inputClass} value={editing.total_limit || ''} onChange={(e) => setEditing({ ...editing, total_limit: e.target.value })} /></Field>
            <Field label="Per-user limit"><input type="number" className={inputClass} value={editing.user_limit} onChange={(e) => setEditing({ ...editing, user_limit: e.target.value })} /></Field>
            <Field label="Valid from"><input type="date" className={inputClass} value={editing.valid_from || ''} onChange={(e) => setEditing({ ...editing, valid_from: e.target.value })} /></Field>
            <Field label="Valid until"><input type="date" className={inputClass} value={editing.valid_until || ''} onChange={(e) => setEditing({ ...editing, valid_until: e.target.value })} /></Field>
            <Field label="Applicable plans" hint="Comma separated ids or *"><input className={inputClass} value={editing.applicable_plans} onChange={(e) => setEditing({ ...editing, applicable_plans: e.target.value })} /></Field>
            <Field label="Applicable packages" hint="Comma separated ids or *"><input className={inputClass} value={editing.applicable_packages} onChange={(e) => setEditing({ ...editing, applicable_packages: e.target.value })} /></Field>
            <div className="sm:col-span-2"><Field label="Description"><input className={inputClass} value={editing.description || ''} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></Field></div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
            <Button icon={saving ? Loader2 : Check} onClick={save} disabled={saving}>Save coupon</Button>
          </div>
        </Modal>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Access control
// ---------------------------------------------------------------------------

function AccessTab() {
  const [filters, setFilters] = useState({ userId: '', status: 'active' });
  const [query, setQuery] = useState({ userId: '', status: 'active' });
  const { data: entitlements, loading, error, reload } = useAdminData(() => adminFetchEntitlements(query), [query]);
  const [grant, setGrant] = useState(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const submitGrant = async () => {
    setBusy(true);
    setFormError('');
    try {
      await adminGrantAccess({
        ...grant,
        expiresAt: grant.expiresAt ? new Date(grant.expiresAt).getTime() : null
      });
      setGrant(null);
      await reload(true);
    } catch (grantError) {
      setFormError(grantError.message);
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (entry) => {
    if (!window.confirm(`Revoke ${entry.resource_type}:${entry.resource_id} for ${entry.user_id}?`)) return;
    await adminRevokeEntitlement(entry.id);
    await reload(true);
  };

  return (
    <Panel title="Access control" description="Inspect and manage individual entitlement grants." actions={<Button icon={Plus} onClick={() => { setFormError(''); setGrant({ userId: '', resourceType: 'file', resourceId: '', days: 30, adFree: false, downloadAllowed: true }); }}>Grant access</Button>}>
      <ErrorBox message={error} />
      <div className="mb-3 flex flex-wrap gap-2">
        <input value={filters.userId} onChange={(e) => setFilters({ ...filters, userId: e.target.value })} placeholder="Filter by user id" className="min-w-[180px] flex-1 rounded-lg border border-gray-300 px-2 py-1.5 text-xs" />
        <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} className="rounded-lg border border-gray-300 px-2 py-1.5 text-xs">
          {['active', 'expired', 'revoked'].map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
        <Button variant="secondary" onClick={() => setQuery(filters)}>Apply</Button>
      </div>
      {loading ? <Loading /> : (
        <Table
          rows={entitlements || []}
          empty="No entitlements found."
          columns={[
            { key: 'user', label: 'User', render: (row) => <div><p className="font-semibold">{row.user_email || row.user_id}</p><p className="text-[10px] text-gray-500">{row.user_id}</p></div> },
            { key: 'resource', label: 'Resource', render: (row) => <div><p>{row.resource_type}:{row.resource_id}</p><p className="text-[10px] text-gray-500">{row.source_type}:{row.source_id}</p></div> },
            { key: 'expiry', label: 'Expiry', render: (row) => row.expires_at ? dateLabel(row.expires_at) : 'Lifetime' },
            { key: 'flags', label: 'Flags', render: (row) => <div className="flex gap-1">{row.ad_free ? <Badge tone="purple">ad-free</Badge> : null}{row.download_allowed ? <Badge tone="blue">download</Badge> : null}</div> },
            { key: 'status', label: 'Status', render: (row) => <Badge tone={row.status === 'active' ? 'green' : row.status === 'revoked' ? 'red' : 'gray'}>{row.status}</Badge> },
            { key: 'actions', label: '', render: (row) => row.status === 'active' ? <Button variant="ghost" onClick={() => revoke(row)}>Revoke</Button> : null }
          ]}
        />
      )}

      {grant && (
        <Modal title="Grant access" onClose={() => setGrant(null)}>
          <ErrorBox message={formError} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="User id"><input className={inputClass} value={grant.userId} onChange={(e) => setGrant({ ...grant, userId: e.target.value })} /></Field>
            <Field label="Resource type">
              <select className={inputClass} value={grant.resourceType} onChange={(e) => setGrant({ ...grant, resourceType: e.target.value })}>
                {['file', 'folder', 'mock', 'quiz', 'category', 'subject', 'all_website', 'ad_free', 'mock_explanation', 'quiz_explanation'].map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </Field>
            <Field label="Resource id" hint="Use * for all content of this type."><input className={inputClass} value={grant.resourceId} onChange={(e) => setGrant({ ...grant, resourceId: e.target.value })} /></Field>
            <Field label="Duration (days)" hint="Leave empty for lifetime."><input type="number" className={inputClass} value={grant.days} onChange={(e) => setGrant({ ...grant, days: e.target.value })} /></Field>
            <div className="flex items-center gap-4 sm:col-span-2">
              <label className="flex items-center gap-2 text-xs text-gray-700"><input type="checkbox" checked={grant.downloadAllowed} onChange={(e) => setGrant({ ...grant, downloadAllowed: e.target.checked })} /> Downloads</label>
              <label className="flex items-center gap-2 text-xs text-gray-700"><input type="checkbox" checked={grant.adFree} onChange={(e) => setGrant({ ...grant, adFree: e.target.checked })} /> Ad-free</label>
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setGrant(null)}>Cancel</Button>
            <Button icon={busy ? Loader2 : Check} onClick={submitGrant} disabled={busy || !grant.userId}>{busy ? 'Granting…' : 'Grant access'}</Button>
          </div>
        </Modal>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// LoggerX
// ---------------------------------------------------------------------------

function LoggerTab() {
  const emptyFilters = {
    q: '', event_type: '', module: '', category: '', resource_type: '', status: '',
    auth: '', from: '', to: '', limit: 100, offset: 0
  };
  const [filters, setFilters] = useState(emptyFilters);
  const [query, setQuery] = useState(emptyFilters);
  const [expandedId, setExpandedId] = useState(null);
  const [profileId, setProfileId] = useState(null);
  const [exporting, setExporting] = useState(false);
  const { data, loading, error, reload } = useAdminData(() => adminFetchEvents(query), [query]);

  const applyFilters = () => {
    const next = {
      ...filters,
      offset: 0,
      limit: Number(filters.limit) || 100,
      from: filters.from ? Date.parse(filters.from + 'T00:00:00') : '',
      to: filters.to ? Date.parse(filters.to + 'T23:59:59.999') : ''
    };
    setQuery(next);
  };

  const resetFilters = () => {
    setFilters(emptyFilters);
    setQuery(emptyFilters);
  };

  const changePage = (direction) => {
    const limit = Number(query.limit) || 100;
    const nextOffset = Math.max(0, Number(query.offset || 0) + direction * limit);
    setQuery({ ...query, offset: nextOffset });
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const blob = await adminDownloadEventsCsv(query);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `loggerx-events-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  const total = Number(data?.total || 0);
  const limit = Number(query.limit) || 100;
  const offset = Number(query.offset || 0);
  const page = Math.floor(offset / limit) + 1;
  const pages = Math.max(1, Math.ceil(total / limit));

  return (
    <Panel
      title="LoggerX events"
      description="Authoritative activity feed (stored in UTC, shown in IST). Used by CRM, analytics and recommendations."
      actions={(
        <>
          <Button icon={Download} variant="secondary" onClick={exportCsv} disabled={exporting}>{exporting ? 'Exporting…' : 'Export CSV'}</Button>
          <Button icon={RefreshCw} variant="secondary" onClick={() => reload()}>Refresh</Button>
        </>
      )}
    >
      <ErrorBox message={error} />

      <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative sm:col-span-2">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-2.5 text-gray-400" />
          <input
            value={filters.q}
            onChange={(e) => setFilters({ ...filters, q: e.target.value })}
            onKeyDown={(e) => { if (e.key === 'Enter') applyFilters(); }}
            placeholder="Search name, UID, email, resource…"
            className="w-full rounded-lg border border-gray-300 py-1.5 pl-8 pr-2 text-xs"
          />
        </div>
        <input value={filters.event_type} onChange={(e) => setFilters({ ...filters, event_type: e.target.value })} placeholder="Event type (e.g. file_saved)" className="rounded-lg border border-gray-300 px-2 py-1.5 text-xs" />
        <input value={filters.module} onChange={(e) => setFilters({ ...filters, module: e.target.value })} placeholder="Module" className="rounded-lg border border-gray-300 px-2 py-1.5 text-xs" />
        <input value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })} placeholder="Category" className="rounded-lg border border-gray-300 px-2 py-1.5 text-xs" />
        <input value={filters.resource_type} onChange={(e) => setFilters({ ...filters, resource_type: e.target.value })} placeholder="Resource type" className="rounded-lg border border-gray-300 px-2 py-1.5 text-xs" />
        <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} className="rounded-lg border border-gray-300 px-2 py-1.5 text-xs">
          <option value="">Any status</option>
          {['ok', 'success', 'failed', 'pending', 'abandoned', 'cached', 'generated', 'served', 'no_results', 'removed', 'completed', 'started', 'requested'].map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
        <select value={filters.auth} onChange={(e) => setFilters({ ...filters, auth: e.target.value })} className="rounded-lg border border-gray-300 px-2 py-1.5 text-xs">
          <option value="">Everyone</option>
          <option value="authenticated">Signed-in only</option>
          <option value="guest">Guests only</option>
        </select>
        <label className="flex items-center gap-1 text-[10px] font-semibold uppercase text-gray-500">
          From
          <input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} className="flex-1 rounded-lg border border-gray-300 px-2 py-1.5 text-xs font-normal normal-case text-gray-700" />
        </label>
        <label className="flex items-center gap-1 text-[10px] font-semibold uppercase text-gray-500">
          To
          <input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} className="flex-1 rounded-lg border border-gray-300 px-2 py-1.5 text-xs font-normal normal-case text-gray-700" />
        </label>
        <select value={filters.limit} onChange={(e) => setFilters({ ...filters, limit: Number(e.target.value) })} className="rounded-lg border border-gray-300 px-2 py-1.5 text-xs">
          {[50, 100, 200, 500].map((value) => <option key={value} value={value}>{value} rows</option>)}
        </select>
        <div className="flex gap-2">
          <Button variant="primary" onClick={applyFilters}>Apply</Button>
          <Button variant="secondary" onClick={resetFilters}>Reset</Button>
        </div>
      </div>

      {loading ? <Loading /> : (
        <>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500">
            <span>{number(total)} events · page {page} of {pages}</span>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => changePage(-1)} disabled={offset <= 0 || loading}>Previous</Button>
              <Button variant="secondary" onClick={() => changePage(1)} disabled={offset + limit >= total || loading}>Next</Button>
            </div>
          </div>
          <Table
            rows={data?.events || []}
            empty="No events found."
            onRowClick={(row) => setExpandedId(expandedId === (row.id || row.event_id) ? null : (row.id || row.event_id))}
            isExpanded={(row) => expandedId === (row.id || row.event_id)}
            renderExpanded={(row) => (
              <div className="space-y-2">
                <div className="grid gap-x-4 gap-y-1 text-[11px] sm:grid-cols-2 lg:grid-cols-3">
                  <div><span className="font-bold text-gray-500">Event ID:</span> {row.id}</div>
                  <div><span className="font-bold text-gray-500">Session:</span> {row.session_id || '—'}</div>
                  <div><span className="font-bold text-gray-500">Source:</span> {row.source || '—'}</div>
                  <div><span className="font-bold text-gray-500">User ID:</span> {row.user_id || 'Guest'}</div>
                  <div><span className="font-bold text-gray-500">Name:</span> {row.user_name || '—'}</div>
                  <div><span className="font-bold text-gray-500">Email:</span> {row.user_email || '—'}</div>
                  <div><span className="font-bold text-gray-500">Resource:</span> {row.resource_name || row.resource_id || '—'}</div>
                  <div><span className="font-bold text-gray-500">Status:</span> {row.status || 'ok'}</div>
                  <div><span className="font-bold text-gray-500">Timestamp (UTC):</span> {row.timestamp ? new Date(Number(row.timestamp)).toISOString() : '—'}</div>
                </div>
                <pre className="max-h-48 overflow-auto rounded-lg bg-white p-2 text-[10px] text-gray-600">{JSON.stringify(row.metadata || {}, null, 2)}</pre>
                {row.user_id ? (
                  <Button variant="ghost" icon={Users} onClick={(event) => { event.stopPropagation(); setProfileId(row.user_id); }}>Open customer profile</Button>
                ) : null}
              </div>
            )}
            columns={[
              { key: 'time', label: 'Time (IST)', render: (row) => istDateTimeLabel(row.timestamp) },
              { key: 'event', label: 'Event', render: (row) => <div><p className="font-semibold">{row.event_type}</p><p className="text-[10px] text-gray-500">{row.module}</p></div> },
              { key: 'user_uid', label: 'User UID', render: (row) => row.user_id || 'Guest' },
              { key: 'user_name', label: 'User Name', render: (row) => row.user_name || '—' },
              { key: 'user_email', label: 'Email', render: (row) => row.user_email || '—' },
              { key: 'resource', label: 'Resource', render: (row) => <div><p>{row.resource_name || row.resource_id || '—'}</p><p className="text-[10px] text-gray-500">{row.resource_type || ''}</p></div> },
              { key: 'category', label: 'Category', render: (row) => row.category || '—' },
              { key: 'status', label: 'Status', render: (row) => <Badge tone={row.status === 'failed' ? 'red' : row.status === 'success' || row.status === 'completed' ? 'green' : 'gray'}>{row.status || 'ok'}</Badge> }
            ]}
          />
        </>
      )}

      {profileId && <CustomerProfileDrawer userId={profileId} onClose={() => setProfileId(null)} />}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// CRM customer profile drawer
// ---------------------------------------------------------------------------

function CustomerProfileDrawer({ userId, onClose }) {
  const { data, loading, error } = useAdminData(() => adminFetchCustomerProfile(userId), [userId]);
  const profile = data?.profile || {};
  const stats = data?.stats || {};

  return (
    <Modal title={`Customer profile · ${profile.display_name || profile.name || profile.email || userId}`} onClose={onClose} wide>
      <ErrorBox message={error} />
      {loading ? <Loading /> : (
        <div className="space-y-4">
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
            <p className="text-sm font-bold text-gray-900">{profile.display_name || profile.name || profile.email || 'Unnamed customer'}</p>
            <p className="text-[11px] text-gray-500">{profile.email || 'No email on file'}</p>
            <p className="font-mono text-[10px] text-gray-500">{userId}</p>
            <div className="mt-2 grid gap-x-4 gap-y-1 text-[11px] text-gray-600 sm:grid-cols-3">
              <div><span className="font-bold text-gray-500">First seen:</span> {istDateTimeLabel(profile.first_seen_at)}</div>
              <div><span className="font-bold text-gray-500">Registered:</span> {istDateTimeLabel(profile.registered_at)}</div>
              <div><span className="font-bold text-gray-500">Last active:</span> {istDateTimeLabel(profile.last_active_at)}</div>
              <div><span className="font-bold text-gray-500">Sessions:</span> {number(profile.total_sessions)}</div>
              <div><span className="font-bold text-gray-500">Phone:</span> {profile.phone || '—'}</div>
              <div><span className="font-bold text-gray-500">Segments:</span> {(profile.segments || []).join(', ') || '—'}</div>
            </div>
            {profile.notes ? <p className="mt-2 whitespace-pre-wrap text-[11px] text-gray-600"><span className="font-bold text-gray-500">Notes:</span> {profile.notes}</p> : null}
          </div>

          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
            <Stat label="Net spend" value={money(stats.net_spend)} hint={`${money(stats.refunded)} refunded`} />
            <Stat label="Orders" value={number(stats.orders)} tone="blue" />
            <Stat label="Active plans" value={number(stats.active_subscriptions)} tone="purple" />
            <Stat label="Saved files" value={number(stats.saved_files)} tone="amber" />
            <Stat label="Downloads" value={number(stats.downloads)} />
            <Stat label="Searches" value={number(stats.searches)} tone="blue" />
            <Stat label="Viewed items" value={number(stats.viewed_items)} tone="purple" />
            <Stat label="Exam attempts" value={number(stats.exams_attempted)} tone="amber" />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <p className="mb-2 text-xs font-bold uppercase text-gray-500">Preferred categories</p>
              <div className="flex flex-wrap gap-1">
                {(data?.preferred_categories || []).length
                  ? data.preferred_categories.map((entry) => <Badge key={entry.category} tone="green">{entry.category} · {entry.score}</Badge>)
                  : <span className="text-xs text-gray-500">Not enough activity yet.</span>}
              </div>
            </div>
            <div>
              <p className="mb-2 text-xs font-bold uppercase text-gray-500">Preferred subjects</p>
              <div className="flex flex-wrap gap-1">
                {(data?.preferred_subjects || []).length
                  ? data.preferred_subjects.map((entry) => <Badge key={entry.subject} tone="blue">{entry.subject} · {entry.score}</Badge>)
                  : <span className="text-xs text-gray-500">Not enough activity yet.</span>}
              </div>
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase text-gray-500">Current saved files ({number((data?.saved_files || []).length)})</p>
            <Table rows={data?.saved_files || []} empty="No saved files right now." columns={[
              { key: 'file', label: 'File', render: (row) => row.file_name || row.file_id },
              { key: 'category', label: 'Category', render: (row) => row.category || '—' },
              { key: 'saved', label: 'Saved (IST)', render: (row) => istDateTimeLabel(row.saved_at) }
            ]} />
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase text-gray-500">Save / unsave history</p>
            <Table rows={data?.save_history || []} empty="No save history yet." columns={[
              { key: 'time', label: 'Time (IST)', render: (row) => istDateTimeLabel(row.timestamp) },
              { key: 'action', label: 'Action', render: (row) => <Badge tone={row.event_type === 'file_unsaved' ? 'red' : 'green'}>{row.event_type}</Badge> },
              { key: 'file', label: 'File', render: (row) => row.resource_name || row.resource_id },
              { key: 'category', label: 'Category', render: (row) => row.category || '—' }
            ]} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <p className="mb-2 text-xs font-bold uppercase text-gray-500">View history</p>
              <Table rows={data?.views || []} empty="No views yet." columns={[
                { key: 'item', label: 'Item', render: (row) => row.resource_name || row.resource_id },
                { key: 'count', label: 'Views', render: (row) => row.count },
                { key: 'last', label: 'Last (IST)', render: (row) => istDateTimeLabel(row.last_at) }
              ]} />
            </div>
            <div>
              <p className="mb-2 text-xs font-bold uppercase text-gray-500">Downloads</p>
              <Table rows={data?.downloads || []} empty="No downloads yet." columns={[
                { key: 'item', label: 'Item', render: (row) => row.resource_name || row.resource_id },
                { key: 'count', label: 'Count', render: (row) => row.count },
                { key: 'last', label: 'Last (IST)', render: (row) => istDateTimeLabel(row.last_at) }
              ]} />
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase text-gray-500">Recent searches</p>
            <Table rows={data?.searches || []} empty="No searches yet." columns={[
              { key: 'query', label: 'Query', render: (row) => row.query },
              { key: 'count', label: 'Count', render: (row) => row.count },
              { key: 'last', label: 'Last (IST)', render: (row) => istDateTimeLabel(row.last_at) }
            ]} />
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase text-gray-500">Exam performance</p>
            <Table rows={data?.exams || []} empty="No exam activity yet." columns={[
              { key: 'time', label: 'Time (IST)', render: (row) => istDateTimeLabel(row.timestamp) },
              { key: 'event', label: 'Event', render: (row) => row.event_type },
              { key: 'item', label: 'Test', render: (row) => row.resource_name || row.resource_id },
              { key: 'score', label: 'Score', render: (row) => row.metadata?.score ?? '—' },
              { key: 'category', label: 'Category', render: (row) => row.category || '—' }
            ]} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <p className="mb-2 text-xs font-bold uppercase text-gray-500">Orders</p>
              <Table rows={data?.orders || []} empty="No orders yet." columns={[
                { key: 'id', label: 'Order', render: (row) => <span className="font-mono text-[10px]">{row.id}</span> },
                { key: 'item', label: 'Item', render: (row) => `${row.item_type}:${row.item_id}` },
                { key: 'amount', label: 'Amount', render: (row) => money(row.amount) },
                { key: 'status', label: 'Status', render: (row) => row.status }
              ]} />
            </div>
            <div>
              <p className="mb-2 text-xs font-bold uppercase text-gray-500">Subscriptions</p>
              <Table rows={data?.subscriptions || []} empty="No subscriptions yet." columns={[
                { key: 'plan', label: 'Plan', render: (row) => row.plan_name || row.plan_id },
                { key: 'status', label: 'Status', render: (row) => row.status },
                { key: 'expiry', label: 'Expires (IST)', render: (row) => row.expires_at ? istDateTimeLabel(row.expires_at) : 'Lifetime' }
              ]} />
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase text-gray-500">Refunds</p>
            <Table rows={data?.refunds || []} empty="No refunds." columns={[
              { key: 'time', label: 'Time (IST)', render: (row) => istDateTimeLabel(row.created_at) },
              { key: 'amount', label: 'Amount', render: (row) => money(row.amount) },
              { key: 'status', label: 'Status', render: (row) => row.status },
              { key: 'reason', label: 'Reason', render: (row) => row.reason || '—' }
            ]} />
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase text-gray-500">Recommendations</p>
            <Table rows={[...(data?.recommendations?.recommendedPlans || []), ...(data?.recommendations?.recommendedPackages || [])]} empty="No recommendations yet." columns={[
              { key: 'name', label: 'Item', render: (row) => row.name },
              { key: 'type', label: 'Type', render: (row) => (row.plan_type ? 'plan' : 'package') },
              { key: 'score', label: 'Score', render: (row) => row.score }
            ]} />
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase text-gray-500">Full activity timeline (latest first)</p>
            <Table rows={data?.timeline || []} empty="No activity yet." columns={[
              { key: 'time', label: 'Time (IST)', render: (row) => istDateTimeLabel(row.timestamp) },
              { key: 'event', label: 'Event', render: (row) => <div><p className="font-semibold">{row.event_type}</p><p className="text-[10px] text-gray-500">{row.module}</p></div> },
              { key: 'resource', label: 'Resource', render: (row) => row.resource_name || row.resource_id || '—' },
              { key: 'category', label: 'Category', render: (row) => row.category || '—' },
              { key: 'status', label: 'Status', render: (row) => row.status || 'ok' }
            ]} />
          </div>
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Analytics tabs
// ---------------------------------------------------------------------------

function AnalyticsTab({ section, title, description }) {
  const { data, loading, error, reload } = useAdminData(() => adminFetchAnalytics(section), [section]);
  const content = data || {};

  const renderBody = () => {
    if (section === 'crm') {
      return (
        <>
          <div className="mb-3 grid gap-3 sm:grid-cols-5">
            {Object.entries(content.segments || {}).map(([segment, count]) => <Stat key={segment} label={segment.replace('_', ' ')} value={number(count)} />)}
          </div>
          <Table rows={content.customers || []} empty="No customers." columns={[
            { key: 'user', label: 'Customer', render: (row) => row.name || row.email || row.user_id },
            { key: 'segment', label: 'Segment', render: (row) => <Badge tone={row.segment === 'vip' ? 'purple' : row.segment === 'churned' ? 'red' : 'green'}>{row.segment}</Badge> },
            { key: 'spend', label: 'Spend', render: (row) => money(row.total_spend) },
            { key: 'subs', label: 'Plans', render: (row) => row.activeSubscriptions },
            { key: 'active', label: 'Last active', render: (row) => dateTimeLabel(row.last_active_at) }
          ]} />
        </>
      );
    }
    if (section === 'revenue') {
      return (
        <div className="space-y-4">
          <div className="flex justify-end"><Button icon={Download} variant="secondary" onClick={() => downloadCsv('subscriptionx-revenue.csv', content.daily || [], [{ label: 'Day', value: (row) => row.day }, { label: 'Orders', value: (row) => row.orders }, { label: 'Revenue', value: (row) => row.revenue }])}>Export daily</Button></div>
          <Table rows={content.daily || []} empty="No paid orders yet." columns={[
            { key: 'day', label: 'Day', render: (row) => row.day },
            { key: 'orders', label: 'Orders', render: (row) => row.orders },
            { key: 'revenue', label: 'Revenue', render: (row) => money(row.revenue) }
          ]} />
          <Table rows={content.items || []} empty="No item sales." columns={[
            { key: 'item', label: 'Item', render: (row) => `${row.item_type}:${row.item_id}` },
            { key: 'orders', label: 'Orders', render: (row) => row.orders },
            { key: 'revenue', label: 'Revenue', render: (row) => money(row.revenue) },
            { key: 'discounts', label: 'Discounts', render: (row) => money(row.discounts) }
          ]} />
          <div className="grid gap-4 lg:grid-cols-2">
            <Table rows={content.coupons || []} empty="No coupon usage." columns={[
              { key: 'code', label: 'Coupon', render: (row) => row.coupon_code },
              { key: 'uses', label: 'Uses', render: (row) => row.uses },
              { key: 'discount', label: 'Discount', render: (row) => money(row.discount) }
            ]} />
            <Table rows={content.refunds || []} empty="No refunds." columns={[
              { key: 'day', label: 'Day', render: (row) => row.day },
              { key: 'count', label: 'Count', render: (row) => row.count },
              { key: 'amount', label: 'Amount', render: (row) => money(row.amount) }
            ]} />
          </div>
        </div>
      );
    }
    if (section === 'content' || section === 'search') {
      const totals = content.totals || {};
      if (section === 'search') {
        return (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Stat label="Searches (60d)" value={number(totals.searchCount)} />
              <Stat label="No-result searches" value={number(totals.noResultSearchCount)} tone="amber" />
            </div>
            <div className="flex justify-end">
              <Button icon={Download} variant="secondary" onClick={() => downloadCsv('subscriptionx-search.csv', content.topSearches || [], [{ label: 'Query', value: (row) => row.query }, { label: 'Count', value: (row) => row.count }])}>Export demand</Button>
            </div>
            <Table rows={content.topSearches || []} empty="No searches yet." columns={[
              { key: 'query', label: 'Query', render: (row) => row.query },
              { key: 'count', label: 'Searches', render: (row) => row.count }
            ]} />
            <Table rows={content.noResultSearches || []} empty="No zero-result searches — good coverage." columns={[
              { key: 'query', label: 'Query with no results', render: (row) => row.query },
              { key: 'count', label: 'Searches', render: (row) => row.count }
            ]} />
          </div>
        );
      }
      return (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Views" value={number(totals.views)} />
            <Stat label="Downloads" value={number(totals.downloads)} tone="blue" />
            <Stat label="Saves" value={number(totals.saves)} tone="purple" />
            <Stat label="Unsaves" value={number(totals.unsaves)} tone="amber" />
            <Stat label="Currently saved" value={number(totals.currentSavedFiles)} />
            <Stat label="Save→download" value={`${totals.saveToDownloadConversion || 0}%`} tone="blue" />
          </div>
          <div className="flex justify-end">
            <Button icon={Download} variant="secondary" onClick={() => downloadCsv('subscriptionx-content.csv', content.topFiles || [], [{ label: 'Resource', value: (row) => row.resource_id }, { label: 'Name', value: (row) => row.resource_name || '' }, { label: 'Views', value: (row) => row.views }, { label: 'Downloads', value: (row) => row.downloads }, { label: 'Saves', value: (row) => row.saves }])}>Export content</Button>
          </div>
          <Table rows={content.mostViewed || []} empty="No views yet." columns={[
            { key: 'item', label: 'Most viewed', render: (row) => row.resource_name || row.resource_id },
            { key: 'views', label: 'Views', render: (row) => row.views },
            { key: 'users', label: 'Unique users', render: (row) => row.uniqueUsers }
          ]} />
          <div className="grid gap-4 lg:grid-cols-2">
            <Table rows={content.mostDownloaded || []} empty="No downloads yet." columns={[
              { key: 'item', label: 'Most downloaded', render: (row) => row.resource_name || row.resource_id },
              { key: 'downloads', label: 'Downloads', render: (row) => row.downloads }
            ]} />
            <Table rows={content.mostSaved || []} empty="No saves yet." columns={[
              { key: 'item', label: 'Most saved', render: (row) => row.resource_name || row.resource_id },
              { key: 'saves', label: 'Saves', render: (row) => row.saves },
              { key: 'unsaves', label: 'Unsaves', render: (row) => row.unsaves }
            ]} />
          </div>
          <Table rows={content.topFiles || []} empty="No content events yet." columns={[
            { key: 'file', label: 'Resource', render: (row) => `${row.type || ''}:${row.resource_name || row.resource_id}` },
            { key: 'views', label: 'Views', render: (row) => row.views },
            { key: 'reads', label: 'Reads', render: (row) => row.reads },
            { key: 'downloads', label: 'Downloads', render: (row) => row.downloads },
            { key: 'saves', label: 'Saves', render: (row) => row.saves },
            { key: 'users', label: 'Unique users', render: (row) => row.uniqueUsers }
          ]} />
          <div className="grid gap-4 lg:grid-cols-2">
            <Table rows={content.topCategories || []} empty="No categories yet." columns={[
              { key: 'category', label: 'Category', render: (row) => row.category },
              { key: 'count', label: 'Events', render: (row) => row.count }
            ]} />
            <Table rows={content.topSubjects || []} empty="No subjects yet." columns={[
              { key: 'subject', label: 'Subject', render: (row) => row.subject },
              { key: 'count', label: 'Events', render: (row) => row.count }
            ]} />
          </div>
        </div>
      );
    }
    if (section === 'exams') {
      return (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Stat label="Average score" value={content.averageScore==null?'—':content.averageScore+'%'} />
            <Stat label="Attempts started" value={number(content.starts)} tone="blue" />
            <Stat label="Attempts completed" value={number(content.completions)} />
          </div>
          <p className="text-sm text-gray-600">ExamEngineX attempts started in the last {content.days||60} days.</p>
          <Table rows={content.kinds || []} empty="No exam attempts." columns={[
            { key: 'kind', label: 'Type', render: (row) => row.kind==='quiz'?'Quiz':'Mock test' },
            { key: 'starts', label: 'Started', render: (row) => row.starts },
            { key: 'completions', label: 'Completed', render: (row) => row.completions },
            { key: 'users', label: 'Users', render: (row) => row.users }
          ]} />
          <Table rows={content.byCategory || []} empty="No scored attempts." columns={[
            { key: 'category', label: 'Category', render: (row) => row.category },
            { key: 'attempts', label: 'Attempts', render: (row) => row.attempts },
            { key: 'avg', label: 'Average score', render: (row) => row.averageScore==null?'—':row.averageScore+'%' }
          ]} />
        </div>
      );
    }
    if (section === 'funnel') {
      return (
        <Table rows={content.steps || []} empty="No funnel events yet." columns={[
          { key: 'step', label: 'Step', render: (row) => row.step.replace('_', ' ') },
          { key: 'users', label: 'Users / orders', render: (row) => row.users },
          { key: 'conversion', label: 'Conversion', render: (row) => row.conversion==null?'—':`${row.conversion}%` }
        ]} />
      );
    }
    if (section === 'retention') {
      return (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Stat label="Total buyers" value={number(content.totalBuyers)} />
            <Stat label="Repeat buyers" value={number(content.repeatBuyers)} tone="purple" />
          </div>
          <Table rows={content.cohorts || []} empty="No paid cohorts yet." columns={[
            { key: 'cohort', label: 'Cohort', render: (row) => row.cohort },
            { key: 'users', label: 'Buyers', render: (row) => row.users },
            { key: 'm1', label: 'Month 1', render: (row) => row.months?.['1'] ? `${row.months['1'].percent}%` : '—' },
            { key: 'm2', label: 'Month 2', render: (row) => row.months?.['2'] ? `${row.months['2'].percent}%` : '—' },
            { key: 'm3', label: 'Month 3', render: (row) => row.months?.['3'] ? `${row.months['3'].percent}%` : '—' }
          ]} />
        </div>
      );
    }
    if (section === 'recommendations') {
      return (
        <div className="space-y-4">
          <Table rows={content.topCategories || []} empty="No interest data yet." columns={[
            { key: 'category', label: 'Top category', render: (row) => row.category },
            { key: 'score', label: 'Interest score', render: (row) => row.score }
          ]} />
          <Table rows={content.purchases || []} empty="No purchases yet." columns={[
            { key: 'item', label: 'Item', render: (row) => `${row.item_type}:${row.item_id}` },
            { key: 'count', label: 'Purchases', render: (row) => row.count },
            { key: 'revenue', label: 'Revenue', render: (row) => money(row.revenue) }
          ]} />
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <p className="mb-2 text-xs font-bold uppercase text-gray-500">Recommended plans</p>
              <Table rows={content.recommendedPlans || []} empty="No plans." columns={[{ key: 'name', label: 'Plan', render: (row) => row.name }, { key: 'score', label: 'Score', render: (row) => row.score }]} />
            </div>
            <div>
              <p className="mb-2 text-xs font-bold uppercase text-gray-500">Recommended packages</p>
              <Table rows={content.recommendedPackages || []} empty="No packages." columns={[{ key: 'name', label: 'Package', render: (row) => row.name }, { key: 'score', label: 'Score', render: (row) => row.score }]} />
            </div>
          </div>
        </div>
      );
    }
    return <pre className="overflow-x-auto rounded-xl bg-gray-50 p-3 text-[10px]">{JSON.stringify(content, null, 2)}</pre>;
  };

  return (
    <Panel title={title} description={description} actions={<Button icon={RefreshCw} variant="secondary" onClick={() => reload()}>Refresh</Button>}>
      <ErrorBox message={error} />
      {loading ? <Loading /> : renderBody()}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

function NotificationsTab() {
  const { data: notifications, loading, error, reload } = useAdminData(() => adminFetchNotifications(), []);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const send = async () => {
    setBusy(true);
    setFormError('');
    try {
      await adminSendNotification(form);
      setForm(null);
      await reload(true);
    } catch (sendError) {
      setFormError(sendError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="In-app notifications" description="Payment, subscription, access and content alerts." actions={<Button icon={Bell} onClick={() => { setFormError(''); setForm({ userId: 'all', title: '', message: '', type: 'system', link: '' }); }}>Send notification</Button>}>
      <ErrorBox message={error} />
      {loading ? <Loading /> : (
        <Table
          rows={notifications || []}
          empty="No notifications sent yet."
          columns={[
            { key: 'title', label: 'Title', render: (row) => <div><p className="font-semibold">{row.title}</p><p className="max-w-[320px] truncate text-[10px] text-gray-500">{row.message}</p></div> },
            { key: 'user', label: 'Recipient', render: (row) => row.user_email || row.user_id },
            { key: 'type', label: 'Type', render: (row) => <Badge tone="blue">{row.type}</Badge> },
            { key: 'read', label: 'Read', render: (row) => row.is_read ? 'Yes' : 'No' },
            { key: 'date', label: 'Sent', render: (row) => dateTimeLabel(row.created_at) }
          ]}
        />
      )}
      {form && (
        <Modal title="Send notification" onClose={() => setForm(null)}>
          <ErrorBox message={formError} />
          <div className="space-y-3">
            <Field label="Recipient" hint="Use all for every known customer."><input className={inputClass} value={form.userId} onChange={(e) => setForm({ ...form, userId: e.target.value })} /></Field>
            <Field label="Title"><input className={inputClass} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
            <Field label="Message"><textarea className={inputClass} rows="3" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></Field>
            <Field label="Type"><input className={inputClass} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} /></Field>
            <Field label="Link (optional)"><input className={inputClass} value={form.link} onChange={(e) => setForm({ ...form, link: e.target.value })} /></Field>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setForm(null)}>Cancel</Button>
            <Button icon={busy ? Loader2 : Bell} onClick={send} disabled={busy || !form.title || !form.message}>Send</Button>
          </div>
        </Modal>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Audit & Settings
// ---------------------------------------------------------------------------

function AuditTab() {
  const { data: logs, loading, error, reload } = useAdminData(() => adminFetchAuditLogs(), []);
  return (
    <Panel title="Admin audit logs" description="Every administrative action is recorded." actions={<Button icon={RefreshCw} variant="secondary" onClick={() => reload()}>Refresh</Button>}>
      <ErrorBox message={error} />
      {loading ? <Loading /> : (
        <Table
          rows={logs || []}
          empty="No admin actions recorded."
          columns={[
            { key: 'time', label: 'Time', render: (row) => dateTimeLabel(row.timestamp) },
            { key: 'admin', label: 'Admin', render: (row) => row.admin_id },
            { key: 'action', label: 'Action', render: (row) => <span className="font-semibold">{row.action}</span> },
            { key: 'target', label: 'Target', render: (row) => `${row.target_type || ''}:${row.target_id || ''}` },
            { key: 'details', label: 'Details', render: (row) => <span className="block max-w-[360px] truncate font-mono text-[10px] text-gray-500">{JSON.stringify(row.details)}</span> }
          ]}
        />
      )}
    </Panel>
  );
}

function SettingsTab() {
  const { data: settings, loading, error, reload } = useAdminData(() => adminFetchSettings(), []);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!settings) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setForm(settings);
  }, [settings]);

  const save = async () => {
    setSaving(true);
    setFormError('');
    setSaved(false);
    try {
      await adminSaveSettings({
        ...form,
        storefront_enabled: form.storefront_enabled === 'true' || form.storefront_enabled === true,
        recommendation_weights: typeof form.recommendation_weights === 'string'
          ? form.recommendation_weights
          : JSON.stringify(form.recommendation_weights || {})
      });
      setSaved(true);
      await reload(true);
    } catch (saveError) {
      setFormError(saveError.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel title="SubscriptionX settings" description="Storefront switches and platform defaults." actions={<Button icon={RefreshCw} variant="secondary" onClick={() => reload()}>Reload</Button>}>
      <ErrorBox message={error || formError} />
      {loading ? <Loading /> : (
        <div className="space-y-3">
          <label className="flex items-center justify-between rounded-xl border border-gray-200 px-3 py-2">
            <span>
              <span className="block text-sm font-semibold text-gray-800">Storefront enabled</span>
              <span className="block text-[11px] text-gray-500">When off, /subscriptionx shows a maintenance message.</span>
            </span>
            <input
              type="checkbox"
              checked={form.storefront_enabled === 'true' || form.storefront_enabled === true}
              onChange={(e) => setForm({ ...form, storefront_enabled: e.target.checked ? 'true' : 'false' })}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Support email"><input className={inputClass} value={form.support_email || ''} onChange={(e) => setForm({ ...form, support_email: e.target.value })} /></Field>
            <Field label="Currency"><input className={inputClass} value={form.currency || 'INR'} onChange={(e) => setForm({ ...form, currency: e.target.value })} /></Field>
            <Field label="Expiring soon window (days)"><input type="number" className={inputClass} value={form.expiring_soon_days || 7} onChange={(e) => setForm({ ...form, expiring_soon_days: e.target.value })} /></Field>
            <Field label="Refund window (days)"><input type="number" className={inputClass} value={form.refund_window_days || 7} onChange={(e) => setForm({ ...form, refund_window_days: e.target.value })} /></Field>
            <Field label="Free explanation allowance" hint="Unique explanations a signed-in student can unlock before needing an explanation benefit. Set 0 to disable the free quota.">
              <input type="number" min="0" className={inputClass} value={form.explanation_free_allowance ?? 5} onChange={(e) => setForm({ ...form, explanation_free_allowance: e.target.value })} />
            </Field>
            <Field label="Allowance reset policy" hint="Reopening an already unlocked explanation never consumes the allowance again.">
              <select className={inputClass} value={form.explanation_reset_policy || 'lifetime'} onChange={(e) => setForm({ ...form, explanation_reset_policy: e.target.value })}>
                <option value="lifetime">Lifetime</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </Field>
            <div className="sm:col-span-2 grid gap-2">
              {[['benefits_enabled', 'Independent benefits'], ['individual_sales_enabled', 'Individual content sales'], ['recommendations_enabled', 'Smart unlock recommendations']].map(([key, label]) => (
                <label key={key} className="flex items-center justify-between rounded-xl border border-gray-200 px-3 py-2">
                  <span className="text-sm font-semibold text-gray-800">{label}</span>
                  <input
                    type="checkbox"
                    checked={String(form[key] ?? 'true') !== 'false'}
                    onChange={(e) => setForm({ ...form, [key]: e.target.checked ? 'true' : 'false' })}
                  />
                </label>
              ))}
            </div>
            <div className="sm:col-span-2">
              <Field label="Recommendation weights" hint="JSON weights used by the deterministic recommendation model.">
                <input className={inputClass} value={typeof form.recommendation_weights === 'string' ? form.recommendation_weights : JSON.stringify(form.recommendation_weights || {})} onChange={(e) => setForm({ ...form, recommendation_weights: e.target.value })} />
              </Field>
            </div>
          </div>
          <div className="flex items-center justify-end gap-3">
            {saved && <span className="text-xs font-semibold text-green-700">Settings saved.</span>}
            <Button icon={saving ? Loader2 : Check} onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save settings'}</Button>
          </div>
        </div>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------------

function FileAccessRequestsTab() {
  const [before, setBefore] = useState(null);
  const {data, loading, error, reload} = useAdminData(() => adminFetchFileAccessRequests(before), [before]);
  const requests = data?.requests || [];
  return (
    <Panel title="File Requests" description="Reader requests for a purchase option or subscription access."
      actions={<Button icon={RefreshCw} variant="secondary" onClick={() => reload()} disabled={loading}>Refresh</Button>}>
      {loading ? <p role="status" className="text-sm text-gray-600">Loading file requests…</p>
        : error ? <p role="alert" className="text-sm text-red-700">{error}</p>
        : requests.length === 0 ? <p className="text-sm text-gray-600">No file requests yet.</p>
        : <div className="space-y-2">
          {requests.map(row => (
            <div key={row.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-gray-200 px-3 py-2">
              <div className="min-w-0">
                <a href={'/viewer/' + encodeURIComponent(row.file_id)} target="_blank" rel="noreferrer"
                  className="break-words text-sm font-semibold text-green-800 hover:underline">{row.file_name}</a>
                <p className="mt-1 break-words text-xs text-gray-600">
                  {row.requester_name || 'Reader'} · {row.requester_email || row.user_id}
                </p>
              </div>
              <time dateTime={new Date(row.created_at).toISOString()} className="text-xs text-gray-600">
                {istDateTimeLabel(row.created_at)}
              </time>
            </div>
          ))}
        </div>}
      {!loading && !error && (before || data?.nextCursor) && (
        <div className="mt-3 flex gap-2">
          {before && <Button variant="secondary" onClick={() => setBefore(null)}>Newest requests</Button>}
          {data?.nextCursor && <Button variant="secondary" onClick={() => setBefore(data.nextCursor)}>Older requests</Button>}
        </div>
      )}
    </Panel>
  );
}

export default function SubscriptionManager() {
  const [params] = useSearchParams();
  const [tab, setTab] = useState(() => params.get('tab') === 'file-requests' ? 'file-requests' : 'overview');
  const active = TABS.find((entry) => entry.id === tab) || TABS[0];

  const content = useMemo(() => {
    switch (tab) {
      case 'overview': return <OverviewTab />;
      case 'individual': return <IndividualPricingTab />;
      case 'benefits': return <BenefitsTab />;
      case 'plans': return <PlansTab />;
      case 'packages': return <PackagesTab />;
      case 'subscriptions': return <SubscriptionsTab />;
      case 'customers': return <CustomersTab />;
      case 'payments': return <PaymentsTab />;
      case 'refunds': return <RefundsTab />;
      case 'coupons': return <CouponsTab />;
      case 'access': return <AccessTab />;
      case 'file-requests': return <FileAccessRequestsTab />;
      case 'logger': return <LoggerTab />;
      case 'crm': return <AnalyticsTab section="crm" title="CRM analytics" description="Segments, spend and customer activity." />;
      case 'revenue': return <AnalyticsTab section="revenue" title="Revenue analytics" description="Daily revenue, plan mix, coupons and refunds." />;
      case 'content': return <AnalyticsTab section="content" title="Content analytics" description="Most viewed files, categories and searches." />;
      case 'search': return <AnalyticsTab section="search" title="Search analytics" description="What customers search for." />;
      case 'exams': return <AnalyticsTab section="exams" title="Exam analytics" description="Mock test and quiz usage and scores." />;
      case 'funnel': return <AnalyticsTab section="funnel" title="Conversion funnel" description="Activity reach and conversion from orders created to paid orders." />;
      case 'retention': return <AnalyticsTab section="retention" title="Retention cohorts" description="Repeat purchase behaviour by cohort." />;
      case 'recommendations': return <AnalyticsTab section="recommendations" title="Recommendation insights" description="Interest scores and recommended catalog." />;
      case 'notifications': return <NotificationsTab />;
      case 'audit': return <AuditTab />;
      case 'settings': return <SettingsTab />;
      default: return <OverviewTab />;
    }
  }, [tab]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold text-gray-900">SubscriptionX</h1>
          <p className="mt-1 text-xs text-gray-500">Plans, packages, payments, access, CRM and analytics.</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-3 py-1 text-[10px] font-bold uppercase text-green-700">
          <Activity size={12} /> Live
        </span>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {TABS.map((entry) => {
          const Icon = entry.icon;
          return (
            <button
              key={entry.id}
              onClick={() => setTab(entry.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                active.id === entry.id ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              <Icon size={13} /> {entry.label}
            </button>
          );
        })}
      </div>

      {content}
    </div>
  );
}
