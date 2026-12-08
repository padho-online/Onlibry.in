import { useCommercialAccessVersion } from '../services/subscriptionService';
// src/pages/MySubscriptionsPage.jsx
// Customer portal for SubscriptionX: active plans, access, purchases and alerts.

import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  AlertCircle, BadgeCheck, Bell, CreditCard, Crown, Download,
  FileText, Gift, Loader2, RefreshCw, ShieldCheck, Sparkles
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  cancelAutoRenew,
  fetchMyNotifications,
  fetchMySubscriptions,
  markNotificationRead
} from '../services/subscriptionService';

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(Number(value));
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone:'Asia/Kolkata' });
};

const formatPrice = (value) => `₹${Number(value || 0).toLocaleString('en-IN')}`;

function validityLabel(term) {
  const units={hour:'hour',hours:'hour',day:'day',days:'day',week:'week',weeks:'week',
    month:'month',months:'month',year:'year',years:'year'};
  const unit=units[term?.unit];
  return term?.duration&&unit?term.duration+' '+unit+(term.duration===1?'':'s'):'—';
}

function ValidityDetails({term={}}) {
  if(term.lifetime)return <p className="mt-2 text-xs font-semibold text-emerald-700">Lifetime</p>;
  const fields=[['Purchased on',formatDate(term.purchasedAt)],['Validity',validityLabel(term)],['Last date',formatDate(term.expiresAt)]];
  return <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
    {fields.map(([name,value])=><div key={name}><dt className="text-gray-500">{name}</dt>
      <dd className="font-semibold text-gray-800">{value}</dd></div>)}
  </dl>;
}

function statusStyle(status) {
  switch (status) {
    case 'active': return 'bg-green-100 text-green-800';
    case 'trial': return 'bg-blue-100 text-blue-800';
    case 'expiring_soon': return 'bg-amber-100 text-amber-800';
    case 'expired': return 'bg-gray-100 text-gray-700';
    case 'cancelled': return 'bg-orange-100 text-orange-800';
    case 'refunded': return 'bg-purple-100 text-purple-800';
    case 'revoked': return 'bg-red-100 text-red-800';
    default: return 'bg-gray-100 text-gray-700';
  }
}

function expiryProgress(subscription) {
  if (subscription.is_lifetime || !subscription.expires_at) return 100;
  const start = Number(subscription.starts_at || 0);
  const end = Number(subscription.expires_at || 0);
  if (!start || end <= start) return 0;
  return Math.min(100, Math.max(0, Math.round(((Date.now() - start) / (end - start)) * 100)));
}

export default function MySubscriptionsPage() {
  const { user } = useAuth();
  return <SubscriptionPortal key={user?.uid || 'guest'} user={user} />;
}

function SubscriptionPortal({user}) {
  const location = useLocation();
  const accessVersion = useCommercialAccessVersion();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState({ subscriptions: [], entitlements: [], purchases: [], orders: [], unreadNotifications: 0 });
  const [notifications, setNotifications] = useState([]);
  const [busySubscription, setBusySubscription] = useState('');

  const load = async (showSpinner = true) => {
    if (!user) return;
    if (showSpinner) setLoading(true);
    else setRefreshing(true);
    setError('');
    try {
      const [portal, alerts] = await Promise.all([
        fetchMySubscriptions(),
        fetchMyNotifications().catch(() => [])
      ]);
      setData(portal);
      setNotifications(alerts);
    } catch (loadError) {
      setError(loadError.message || 'Could not load your subscriptions.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) load();
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, accessVersion]);

  const activeSubscriptions = useMemo(
    () => data.subscriptions.filter((sub) => ['active', 'trial', 'expiring_soon'].includes(sub.status)),
    [data.subscriptions]
  );
  const totalSpend = useMemo(
    () => data.orders.filter((order) => order.status === 'paid').reduce((sum, order) => sum + Number(order.amount || 0), 0),
    [data.orders]
  );

  const handleCancelRenew = async (subscription) => {
    if (!window.confirm('Turn off auto-renew for this plan? You keep access until the expiry date.')) return;
    setBusySubscription(subscription.id);
    try {
      await cancelAutoRenew(subscription.id);
      await load(false);
    } catch (cancelError) {
      setError(cancelError.message);
    } finally {
      setBusySubscription('');
    }
  };

  const markAllRead = async () => {
    try {
      await markNotificationRead('all');
      await load(false);
    } catch (readError) {
      setError(readError.message);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loader2 size={30} className="animate-spin text-green-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900">My subscriptions</h1>
          <p className="mt-1 text-sm text-gray-600">Your plans, content access, purchases and payment history.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => load(false)} disabled={refreshing} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /> Refresh
          </button>
          <Link to="/subscriptionx" className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-3 py-2 text-sm font-semibold text-white hover:bg-green-700">
            <Sparkles size={14} /> Explore plans
          </Link>
        </div>
      </div>

      {location.state?.justPurchased && (
        <div className="flex items-start gap-2 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-medium text-green-800">
          <BadgeCheck size={18} className="mt-0.5" /> Payment verified. Your new access is shown below.
        </div>
      )}
      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          <AlertCircle size={18} className="mt-0.5" /> {error}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <SummaryCard icon={Crown} label="Active plans" value={activeSubscriptions.length} tone="green" />
        <SummaryCard icon={ShieldCheck} label="Active access grants" value={data.entitlements.length} tone="blue" />
        <SummaryCard icon={CreditCard} label="Lifetime spend" value={formatPrice(totalSpend)} tone="purple" />
      </div>

      <section>
        <h2 className="mb-3 text-lg font-bold text-gray-900">Active access</h2>
        {activeSubscriptions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-6 text-center">
            <Crown size={28} className="mx-auto mb-2 text-gray-400" />
            <p className="text-sm text-gray-600">You do not have an active membership plan yet.</p>
            <Link to="/subscriptionx" className="mt-3 inline-block text-sm font-semibold text-green-700 hover:underline">Choose a plan</Link>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {activeSubscriptions.map((subscription) => (
              <div key={subscription.id} className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-gray-900">{subscription.plan_name}</h3>
                    <p className="mt-1 text-xs text-gray-500">{subscription.plan_category || 'Membership'}</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${statusStyle(subscription.status)}`}>
                    {subscription.status.replace('_', ' ')}
                  </span>
                </div>
                <ValidityDetails term={data.orders.find(order=>order.id===subscription.order_id)?.validity||
                  {lifetime:subscription.is_lifetime,purchasedAt:subscription.starts_at,expiresAt:subscription.expires_at}}/>
                {!subscription.is_lifetime && (
                  <div className="mt-3">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
                      <div className="h-full rounded-full bg-green-500" style={{ width: `${expiryProgress(subscription)}%` }} />
                    </div>
                  </div>
                )}
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-[11px] text-gray-500">{subscription.auto_renew ? 'Auto-renew on' : 'Auto-renew off'}</span>
                  {Boolean(subscription.auto_renew) && (
                    <button
                      onClick={() => handleCancelRenew(subscription)}
                      disabled={busySubscription === subscription.id}
                      className="text-xs font-semibold text-red-600 hover:underline disabled:opacity-50"
                    >
                      {busySubscription === subscription.id ? 'Updating…' : 'Turn off auto-renew'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-lg font-bold text-gray-900">Independent benefits</h2>
        {(!data.benefits || (!data.benefits.downloads?.length && !data.benefits.adFree?.length && !data.benefits.explanations?.length)) ? (
          <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-5 text-sm text-gray-600">
            <p>No independent benefits are active.</p>
            <p className="mt-2 text-xs text-gray-500">
              Explanation allowance: {data.explanationAllowance?.unlimited
                ? 'Unlimited while your explanation benefit is active'
                : `${data.explanationAllowance?.remaining ?? 0} of ${data.explanationAllowance?.freeAllowance ?? 0} free unique explanations remaining`}
              {data.explanationAllowance && !data.explanationAllowance.unlimited && data.explanationAllowance.resetPolicy !== 'lifetime'
                ? ` (resets ${data.explanationAllowance.resetPolicy})`
                : ''}
            </p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3">
            {data.benefits?.downloads?.length > 0 && (
              <div className="rounded-2xl border border-gray-200 bg-white p-4">
                <p className="flex items-center gap-2 text-sm font-semibold text-gray-800"><Download size={15} className="text-green-700" /> Download access</p>
                <p className="mt-1 text-xs text-gray-500">{data.benefits.downloads.length} active permission{data.benefits.downloads.length === 1 ? '' : 's'}</p>
              </div>
            )}
            {data.benefits?.adFree?.length > 0 && (
              <div className="rounded-2xl border border-gray-200 bg-white p-4">
                <p className="flex items-center gap-2 text-sm font-semibold text-gray-800"><ShieldCheck size={15} className="text-green-700" /> Ad-free</p>
                <p className="mt-1 text-xs text-gray-500">{data.benefits.adFree.length} active grant{data.benefits.adFree.length === 1 ? '' : 's'}</p>
              </div>
            )}
            {data.benefits?.explanations?.length > 0 && (
              <div className="rounded-2xl border border-gray-200 bg-white p-4">
                <p className="flex items-center gap-2 text-sm font-semibold text-gray-800"><Gift size={15} className="text-green-700" /> Explanations</p>
                <p className="mt-1 text-xs text-gray-500">Included exam scopes: {[...new Set(data.benefits.explanations.map(row => row.resource_type === 'mock_explanation' ? 'Mock tests' : 'Quizzes'))].join(', ')}</p>
              </div>
            )}
          </div>
        )}
        {data.explanationAllowance && !data.explanationAllowance.unlimited && (
          <div className="mt-3 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-xs text-blue-800">
            Free explanation allowance: {data.explanationAllowance.used} used, {data.explanationAllowance.remaining} remaining
            {data.explanationAllowance.resetPolicy !== 'lifetime' ? ` · resets ${data.explanationAllowance.resetPolicy}` : ' · lifetime'}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-lg font-bold text-gray-900" id="purchases">Content access</h2>
        {data.entitlements.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-gray-300 bg-white p-5 text-sm text-gray-600">No active content access grants.</p>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
            <div className="max-h-80 overflow-y-auto divide-y divide-gray-100">
              {data.entitlements.map((entry) => (
                <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="rounded-lg bg-green-50 p-1.5 text-green-700"><FileText size={14} /></span>
                    <div className="min-w-0">
                      <p className="truncate font-medium text-gray-800">{entry.resource_type === 'file' ? <Link className="text-green-700 underline" to={'/viewer/' + encodeURIComponent(entry.resource_id)}>Open {entry.resource_id}</Link> : entry.resource_type + ' / ' + entry.resource_id}</p>
                      <p className="text-[11px] text-gray-500">{entry.source_type} access{entry.download_allowed ? ' · downloads' : ''}{entry.ad_free ? ' · ad-free' : ''}</p>
                    </div>
                  </div>
                  <span className="text-xs text-gray-500">{entry.expires_at===null?'Lifetime':formatDate(entry.expires_at)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div>
          <h2 className="mb-3 text-lg font-bold text-gray-900" id="payments">Purchase history</h2>
          {data.orders.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-gray-300 bg-white p-5 text-sm text-gray-600">No purchases yet.</p>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
              <div className="max-h-80 overflow-y-auto divide-y divide-gray-100">
                {data.orders.map((order) => (
                  <div key={order.id} className="px-4 py-3 text-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words font-medium text-gray-800">{order.snapshot?.name||order.snapshot?.product?.name||order.item_id}</p>
                        <p className="text-[11px] capitalize text-gray-500">{order.snapshot?.productType==='benefit'?'Benefit':
                          order.item_type==='individual'?'Individual item':order.item_type}{order.coupon_code?' · '+order.coupon_code:''}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-semibold text-gray-900">{formatPrice(order.amount)}</p>
                        <p className={statusStyle(order.status)+' text-[10px] font-bold uppercase'}>{order.status.replaceAll('_',' ')}</p>
                      </div>
                    </div>
                    <ValidityDetails term={order.validity}/>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-bold text-gray-900">Notifications</h2>
            {data.unreadNotifications > 0 && (
              <button onClick={markAllRead} className="text-xs font-semibold text-green-700 hover:underline">Mark all read</button>
            )}
          </div>
          {notifications.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-gray-300 bg-white p-5 text-sm text-gray-600">No notifications.</p>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
              <div className="max-h-80 overflow-y-auto divide-y divide-gray-100">
                {notifications.map((notification) => (
                  <div key={notification.id} className={`px-4 py-3 text-sm ${notification.is_read ? '' : 'bg-green-50/60'}`}>
                    <div className="flex items-start gap-2">
                      <Bell size={15} className="mt-0.5 shrink-0 text-green-700" />
                      <div>
                        <p className="font-semibold text-gray-800">{notification.title}</p>
                        <p className="mt-0.5 text-xs text-gray-600">{notification.message}</p>
                        <p className="mt-1 text-[10px] text-gray-400">{formatDate(notification.created_at)}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

    </div>
  );
}

function SummaryCard({ icon: Icon, label, value, tone }) {
  const tones = {
    green: 'bg-green-50 text-green-700',
    blue: 'bg-blue-50 text-blue-700',
    purple: 'bg-purple-50 text-purple-700'
  };
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
      <span className={`rounded-xl p-2.5 ${tones[tone] || tones.green}`}><Icon size={20} /></span>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{label}</p>
        <p className="text-lg font-extrabold text-gray-900">{value}</p>
      </div>
    </div>
  );
}
