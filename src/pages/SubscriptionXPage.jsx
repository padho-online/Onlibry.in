import { useCommercialAccessVersion } from '../services/subscriptionService';
// src/pages/SubscriptionXPage.jsx
// SubscriptionX customer storefront: dynamic plans, packages, coupons and
// server-verified Razorpay checkout. The legacy /pricing page (cart + item
// purchases) is intentionally left untouched while this route is validated.

import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  BadgeCheck, Check, ChevronRight, Crown, Gift, Loader2, Package,
  ShieldCheck, Sparkles, Tag, X
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { loadRazorpayScript } from '../services/razorpay';
import {
  createSubscriptionOrder,
  fetchMySubscriptions,
  fetchPublicBenefits,
  fetchPublicPackages,
  fetchPublicPlans,
  fetchPublicSettings,
  fetchRecommendations,
  validateSubscriptionCoupon,
  verifySubscriptionPayment
} from '../services/subscriptionService';
import { logCheckoutEvent } from '../services/loggerService';

const formatPrice = (value) => `₹${Number(value || 0).toLocaleString('en-IN')}`;

function validityLabel(duration, unit, isLifetime) {
  if (isLifetime || unit === 'lifetime') return 'Lifetime';
  const value = Number(duration || 0);
  const label = value === 1 ? unit.replace(/s$/, '') : unit;
  return `${value} ${label}`;
}

function PlanCard({ plan, onBuy, busy }) {
  const featured = Boolean(plan.is_featured);
  const books = (plan.packages || []).reduce((mask, pkg) => mask | (pkg.book_permissions || 0), 0);
  return (
    <div className={`relative flex flex-col rounded-2xl border bg-white p-5 shadow-sm transition hover:shadow-lg ${
      featured ? 'border-green-500 ring-2 ring-green-100' : 'border-gray-200'
    }`}>
      {featured && (
        <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-green-600 px-3 py-1 text-[10px] font-bold uppercase tracking-wide text-white">
          {plan.popular_label || 'Most popular'}
        </span>
      )}
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-gray-900">{plan.name}</h3>
          <p className="mt-1 text-xs text-gray-500">{plan.description || validityLabel(plan.validity_duration, plan.validity_unit, plan.is_lifetime)}</p>
        </div>
        <span className="rounded-lg bg-green-50 p-2 text-green-700"><Crown size={18} /></span>
      </div>

      <div className="mb-4">
        <div className="flex items-end gap-2">
          <span className="text-3xl font-extrabold text-gray-900">{formatPrice(plan.selling_price)}</span>
          {Number(plan.original_price) > Number(plan.selling_price) && (
            <span className="pb-1 text-sm text-gray-400 line-through">{formatPrice(plan.original_price)}</span>
          )}
        </div>
        <p className="mt-1 text-xs font-medium text-green-700">
          {validityLabel(plan.validity_duration, plan.validity_unit, plan.is_lifetime)} access
        </p>
      </div>

      <ul className="mb-4 flex-1 space-y-2 text-sm text-gray-700">
        {(plan.included_benefits || []).slice(0, 8).map((benefit, index) => (
          <li key={index} className="flex items-start gap-2">
            <Check size={15} className="mt-0.5 shrink-0 text-green-600" />
            <span>{benefit}</span>
          </li>
        ))}
        {[[1, 'Book reading'], [2, 'Book PDF downloads'], [4, 'Offline books']].map(([mask, label]) =>
          Boolean(books & mask) && <li key={label} className="flex items-start gap-2">
            <Check size={15} className="mt-0.5 shrink-0 text-green-600" /><span>{label}</span>
          </li>)}
        {(plan.excluded_benefits || []).map((benefit, index) => (
          <li key={'excluded-' + index} className="flex items-start gap-2 text-gray-600">
            <X size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
            <span>{benefit} excluded</span>
          </li>
        ))}
        {(plan.packages || []).length > 0 && (
          <li className="flex items-start gap-2 text-gray-500">
            <Package size={15} className="mt-0.5 shrink-0" />
            <span>Includes {plan.packages.length} content package{plan.packages.length === 1 ? '' : 's'}</span>
          </li>
        )}
      </ul>

      <button
        type="button"
        onClick={() => onBuy('plan', plan)}
        disabled={busy}
        className="mt-auto inline-flex items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {busy ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
        {Number(plan.selling_price) === 0 ? 'Start free' : 'Choose plan'}
      </button>
    </div>
  );
}

function PackageCard({ pkg, onBuy, busy }) {
  const content = Array.isArray(pkg.included_content) ? pkg.included_content : [];
  return (
    <div className="flex flex-col rounded-2xl border border-gray-200 bg-white p-5 shadow-sm transition hover:shadow-lg">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-gray-900">{pkg.name}</h3>
          <p className="mt-1 text-xs text-gray-500">{pkg.description || 'Curated content package'}</p>
        </div>
        <span className="rounded-lg bg-purple-50 p-2 text-purple-700"><Package size={18} /></span>
      </div>
      <div className="mb-3 flex items-end gap-2">
        <span className="text-2xl font-extrabold text-gray-900">{formatPrice(pkg.selling_price)}</span>
        {Number(pkg.original_price) > Number(pkg.selling_price) && (
          <span className="pb-1 text-xs text-gray-400 line-through">{formatPrice(pkg.original_price)}</span>
        )}
        <span className="pb-1 text-xs text-gray-500">/ {validityLabel(pkg.validity_duration, pkg.validity_unit, pkg.is_lifetime)}</span>
      </div>
      <div className="mb-4 space-y-1.5 text-xs text-gray-600">
        <p className="flex items-center gap-2"><BadgeCheck size={14} className="text-green-600" /> {content.length} selected resource{content.length === 1 ? '' : 's'}</p>
        {pkg.book_permissions != null && <ul>
          {Boolean(pkg.book_permissions & 1) && <li>Book reading</li>}
          {Boolean(pkg.book_permissions & 2) && <li>Book PDF downloads</li>}
          {Boolean(pkg.book_permissions & 4) && <li>Book offline access</li>}
        </ul>}
        {pkg.download_permissions && <p className="flex items-center gap-2"><ShieldCheck size={14} className="text-green-600" /> Downloads enabled</p>}
        {pkg.ad_free_benefits && <p className="flex items-center gap-2"><Gift size={14} className="text-green-600" /> Ad-free browsing</p>}
      </div>
      <button
        type="button"
        onClick={() => onBuy('package', pkg)}
        disabled={busy}
        className="mt-auto inline-flex items-center justify-center gap-2 rounded-xl border border-green-600 px-4 py-2.5 text-sm font-semibold text-green-700 transition hover:bg-green-50 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {busy ? <Loader2 size={16} className="animate-spin" /> : <ChevronRight size={16} />}
        Get package
      </button>
    </div>
  );
}

function BenefitCard({ benefit, onBuy, busy, accessLabel }) {
  const icons = { download: ShieldCheck, ad_free: Gift, explanation: Sparkles };
  const Icon = icons[benefit.benefit_type] || Gift;
  const scope = Array.isArray(benefit.scope) ? benefit.scope : [];
  const bookBenefit = { book_read: 'Book reading', book_pdf: 'Book PDF download', book_offline: 'Offline book access' }[benefit.benefit_type];
  const scopeLabel = bookBenefit ? (scope.some(item => item.id === '*') ? 'All Onlibry Books' : 'Selected Onlibry Books') : scope.length
    ? scope.map((item) => `${item.type}:${item.id === '*' ? 'all' : item.id}`).join(', ')
    : 'All applicable content';
  return (
    <div className="flex flex-col rounded-2xl border border-gray-200 bg-white p-5 shadow-sm transition hover:shadow-lg">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-gray-900">{benefit.name}</h3>
          <p className="mt-1 text-xs text-gray-500">{benefit.description || bookBenefit || 'Independent benefit'}</p>
        </div>
        <span className="rounded-lg bg-amber-50 p-2 text-amber-700"><Icon size={18} /></span>
      </div>
      <div className="mb-3 flex items-end gap-2">
        <span className="text-2xl font-extrabold text-gray-900">{formatPrice(benefit.price)}</span>
        {Number(benefit.original_price) > Number(benefit.price) && (
          <span className="pb-1 text-xs text-gray-400 line-through">{formatPrice(benefit.original_price)}</span>
        )}
        <span className="pb-1 text-xs text-gray-500">/ {validityLabel(benefit.validity_duration, benefit.validity_unit, benefit.is_lifetime)}</span>
      </div>
      <div className="mb-4 space-y-1.5 text-xs text-gray-600">
        <p className="flex items-center gap-2"><BadgeCheck size={14} className="text-green-600" /> {scopeLabel}</p>
        {bookBenefit && benefit.description && <p>{bookBenefit}</p>}
        {benefit.benefit_type === 'explanation' && <p className="flex items-center gap-2"><Sparkles size={14} className="text-green-600" /> Unlimited explanation unlocks while active</p>}
      </div>
      <button
        type="button"
        onClick={() => onBuy('benefit', benefit)}
        disabled={busy || Boolean(accessLabel)}
        className="mt-auto inline-flex items-center justify-center gap-2 rounded-xl border border-amber-500 px-4 py-2.5 text-sm font-semibold text-amber-700 transition hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {busy ? <Loader2 size={16} className="animate-spin" /> : <ChevronRight size={16} />}
        {accessLabel || 'Get benefit'}
      </button>
    </div>
  );
}

export default function SubscriptionXPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const verification = window.location.hostname === 'onlibry.in' &&
    new URLSearchParams(window.location.search).get('verification') === '1';
  const storefrontPath = verification ? '/subscriptionx?verification=1' : '/subscriptionx';
  const subscriptionsPath = verification ? '/my-subscriptions?verification=1' : '/my-subscriptions';

  const accessVersion = useCommercialAccessVersion();
  const [loading, setLoading] = useState(true);
  const [plans, setPlans] = useState([]);
  const [packages, setPackages] = useState([]);
  const [benefits, setBenefits] = useState([]);
  const [explanationAccess, setExplanationAccess] = useState(null);
  const [settings, setSettings] = useState({ storefront_enabled: true });
  const [recommendations, setRecommendations] = useState(null);
  const { search } = useLocation();
  const [tab, setTab] = useState('plans');
  const urlParams=new URLSearchParams(search);
  const requestedTab=urlParams.get('tab');
  const focusedOffer=urlParams.get('offer');
  useEffect(()=>{
    setTab(['plans','packages','benefits'].includes(requestedTab)?requestedTab:'plans');
  },[requestedTab]);
  useEffect(()=>{
    if(!loading&&focusedOffer&&tab===requestedTab){
      document.getElementById('offer-'+tab+'-'+focusedOffer)?.scrollIntoView({block:'center'});
    }
  },[loading,focusedOffer,tab,requestedTab]);
  const [checkout, setCheckout] = useState(null);
  const [couponCode, setCouponCode] = useState('');
  const [coupon, setCoupon] = useState(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const [processing, setProcessing] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    (async () => {
      try {
        const [storeSettings, storePlans, storePackages, storeBenefits, recs, account] = await Promise.all([
          fetchPublicSettings().catch(() => ({ storefront_enabled: true })),
          fetchPublicPlans().catch(() => []),
          fetchPublicPackages().catch(() => []),
          fetchPublicBenefits().catch(() => []),
          fetchRecommendations().catch(() => null),
          user ? fetchMySubscriptions().catch(() => null) : null
        ]);
        if (!mounted) return;
        setSettings(storeSettings || {});
        setPlans(storePlans || []);
        setPackages(storePackages || []);
        setBenefits(storeBenefits || []);
        setRecommendations(recs);
        setExplanationAccess({ uid: user?.uid, grants: account?.benefits?.explanations });
        if (!requestedTab && !(storePlans || []).length && (storePackages || []).length) setTab('packages');
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => { mounted = false; };
  }, [user?.uid, accessVersion]);

  const recommendedIds = useMemo(() => {
    const planIds = new Set((recommendations?.recommendedPlans || []).map((p) => p.id));
    const packageIds = new Set((recommendations?.recommendedPackages || []).map((p) => p.id));
    return { planIds, packageIds };
  }, [recommendations]);

  const benefitAccessLabel = (benefit) => {
    if (!user || benefit.benefit_type !== 'explanation') return '';
    if (explanationAccess?.uid !== user.uid || !explanationAccess.grants) {
      return 'Access unavailable · refresh to retry';
    }
    const active = explanationAccess.grants.some(grant =>
      grant.source_id === benefit.id && (grant.expires_at == null || grant.expires_at > Date.now())
    );
    return active ? 'Already active' : '';
  };

  const openCheckout = (type, item) => {
    setError('');
    setSuccess('');
    setCoupon(null);
    setCouponCode('');
    const normalized = type === 'benefit'
      ? { ...item, selling_price: item.price, original_price: item.original_price }
      : item;
    setCheckout({ type, item: normalized });
    logCheckoutEvent('checkout_opened', {
      itemType: type,
      itemId: item.id,
      itemName: item.name,
      category: item.category,
      amount: normalized.selling_price
    });
  };

  const applyCoupon = async () => {
    if (!checkout || !couponCode.trim()) return;
    setCouponBusy(true);
    setError('');
    try {
      const result = await validateSubscriptionCoupon({
        code: couponCode.trim(),
        itemType: checkout.type,
        itemId: checkout.item.id
      });
      setCoupon(result);
      if (!result.valid) setError(result.reason || 'Coupon could not be applied');
      else logCheckoutEvent('coupon_applied', {
        itemType: checkout.type,
        itemId: checkout.item.id,
        itemName: checkout.item.name,
        couponCode: result.code,
        amount: result.finalAmount
      });
    } catch (couponError) {
      setError(couponError.message || 'Coupon could not be applied');
    } finally {
      setCouponBusy(false);
    }
  };

  const startPayment = async () => {
    if (!checkout) return;
    if (!user) {
      navigate('/login', { state: { from: { pathname: storefrontPath } } });
      return;
    }

    const { type, item } = checkout;
    setProcessing(`${type}:${item.id}`);
    setError('');

    try {
      const order = await createSubscriptionOrder({
        itemType: type,
        itemId: item.id,
        couponCode: coupon?.valid ? coupon.code : ''
      });

      if (order.free) {
        setSuccess('Your free access is now active.');
        setCheckout(null);
        setProcessing('');
        setTimeout(() => navigate(subscriptionsPath, { state: { justPurchased: true } }), 700);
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
        prefill: {
          name: user.displayName || '',
          email: user.email || ''
        },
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
            setSuccess('Payment verified. Your access is active.');
            setCheckout(null);
            setProcessing('');
            setTimeout(() => navigate(subscriptionsPath, { state: { justPurchased: true } }), 900);
          } catch (verificationError) {
            setError(`Payment received (${response.razorpay_payment_id}). Activation is being verified. If it does not appear within a minute, contact support with this payment id.`);
            setProcessing('');
            console.error('SubscriptionX verification error:', verificationError);
          }
        },
        modal: {
          ondismiss: () => {
            setProcessing('');
            logCheckoutEvent('checkout_abandoned', {
              itemType: order.itemType,
              itemId: order.itemId,
              itemName: order.itemName,
              orderId: order.id,
              amount: order.amount,
              status: 'abandoned'
            });
          }
        }
      });

      razorpay.on('payment.failed', (response) => {
        setError(response?.error?.description || 'Payment failed. No money should be deducted for a failed attempt.');
        setProcessing('');
        logCheckoutEvent('payment_failed', {
          itemType: order.itemType,
          itemId: order.itemId,
          itemName: order.itemName,
          orderId: order.id,
          amount: order.amount,
          status: 'failed'
        });
      });

      razorpay.open();
    } catch (checkoutError) {
      setError(checkoutError.message || 'Checkout could not be started.');
      setProcessing('');
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loader2 size={30} className="animate-spin text-green-600" />
      </div>
    );
  }

  if (settings.storefront_enabled === false) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center">
        <Tag size={28} className="mx-auto mb-3 text-amber-600" />
        <h1 className="text-xl font-bold text-gray-900">Plans are being updated</h1>
        <p className="mt-2 text-sm text-gray-600">
          The new subscription storefront is temporarily unavailable. Existing plans remain available on the
          pricing page.
        </p>
        <button onClick={() => navigate('/pricing')} className="mt-4 rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white">
          View existing pricing
        </button>
      </div>
    );
  }

  const empty = plans.length === 0 && packages.length === 0 && benefits.length === 0;
  const recommendedPlanIds = recommendedIds.planIds || new Set();
  const recommendedPackageIds = recommendedIds.packageIds || new Set();
  const orderedPlans = [...plans].sort((a, b) => Number(recommendedPlanIds.has(b.id)) - Number(recommendedPlanIds.has(a.id)));
  const orderedPackages = [...packages].sort((a, b) => Number(recommendedPackageIds.has(b.id)) - Number(recommendedPackageIds.has(a.id)));

  return (
    <div className="space-y-6">
      <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-green-700 via-green-600 to-emerald-500 px-5 py-8 text-white sm:px-8">
        <div className="max-w-3xl">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide">
            <Sparkles size={13} /> SubscriptionX
          </span>
          <h1 className="mt-3 text-2xl font-extrabold sm:text-3xl">One membership. Every resource you need.</h1>
          <p className="mt-2 max-w-2xl text-sm text-green-50">
            Dynamic plans and content packages, verified server-side payments and instant access across files,
            mock tests, quizzes and Onlibry Books.
          </p>
          {!user && (
            <button
              onClick={() => navigate('/login', { state: { from: { pathname: storefrontPath } } })}
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-bold text-green-700"
            >
              Sign in to continue <ChevronRight size={16} />
            </button>
          )}
        </div>
      </section>

      {success && (
        <div className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-medium text-green-800">{success}</div>
      )}
      {error && !checkout && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</div>
      )}

      {empty ? (
        <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center shadow-sm">
          <Tag size={30} className="mx-auto mb-3 text-gray-400" />
          <h2 className="text-lg font-bold text-gray-900">New plans are being configured</h2>
          <p className="mt-1 text-sm text-gray-600">Please use the existing pricing page for current plans and item purchases.</p>
          <button onClick={() => navigate('/pricing')} className="mt-4 rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white">
            Go to pricing
          </button>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setTab('plans')}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition ${tab === 'plans' ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}
            >
              Membership plans ({plans.length})
            </button>
            <button
              onClick={() => setTab('packages')}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition ${tab === 'packages' ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}
            >
              Content packages ({packages.length})
            </button>
            {benefits.length > 0 && (
              <button
                onClick={() => setTab('benefits')}
                className={`rounded-full px-4 py-2 text-sm font-semibold transition ${tab === 'benefits' ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}
              >
                Benefits ({benefits.length})
              </button>
            )}
          </div>

          {recommendations?.reason && (recommendations.recommendedPlans?.length || recommendations.recommendedPackages?.length) > 0 && (
            <div className="flex items-start gap-2 rounded-xl border border-purple-100 bg-purple-50 px-4 py-3 text-sm text-purple-800">
              <Sparkles size={16} className="mt-0.5 shrink-0" />
              <span>{recommendations.reason}. Recommended items are shown first.</span>
            </div>
          )}

          {tab === 'plans' ? (
            orderedPlans.length ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {orderedPlans.map((plan) => (
                  <div key={plan.id} id={'offer-plans-'+ plan.id}
                    className={focusedOffer===plan.id?'min-w-0 rounded-2xl ring-2 ring-emerald-500':'min-w-0'}>
                  <PlanCard
                    plan={plan}
                    busy={processing === `plan:${plan.id}`}
                    onBuy={openCheckout}
                  />
                  </div>
                ))}
              </div>
            ) : (
              <EmptyTab label="No membership plans are published yet." onSwitch={() => setTab(packages.length ? 'packages' : 'benefits')} />
            )
          ) : tab === 'packages' ? (
            orderedPackages.length ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {orderedPackages.map((pkg) => (
                  <div key={pkg.id} id={'offer-packages-'+ pkg.id}
                    className={focusedOffer===pkg.id?'min-w-0 rounded-2xl ring-2 ring-emerald-500':'min-w-0'}>
                  <PackageCard
                    pkg={pkg}
                    busy={processing === `package:${pkg.id}`}
                    onBuy={openCheckout}
                  />
                  </div>
                ))}
              </div>
            ) : (
              <EmptyTab label="No content packages are published yet." onSwitch={() => setTab(plans.length ? 'plans' : 'benefits')} />
            )
          ) : (
            benefits.length ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {benefits.map((benefit) => (
                  <div key={benefit.id} id={'offer-benefits-'+ benefit.id}
                    className={focusedOffer===benefit.id?'min-w-0 rounded-2xl ring-2 ring-emerald-500':'min-w-0'}>
                  <BenefitCard
                    benefit={benefit}
                    accessLabel={benefitAccessLabel(benefit)}
                    busy={processing === `benefit:${benefit.id}`}
                    onBuy={openCheckout}
                  />
                  </div>
                ))}
              </div>
            ) : (
              <EmptyTab label="No independent benefits are published yet." onSwitch={() => setTab('plans')} />
            )
          )}
        </>
      )}

      {checkout && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" onClick={() => processing ? null : setCheckout(null)}>
          <div className="w-full max-w-md rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                  {checkout.type === 'plan' ? 'Membership plan' : checkout.type === 'package' ? 'Content package' : 'Independent benefit'}
                </p>
                <h2 className="mt-1 text-lg font-bold text-gray-900">{checkout.item.name}</h2>
              </div>
              <button onClick={() => setCheckout(null)} disabled={Boolean(processing)} className="rounded-lg p-1 text-gray-500 hover:bg-gray-100">
                <X size={18} />
              </button>
            </div>

            <div className="mt-4 rounded-xl bg-gray-50 p-3 text-sm">
              <div className="flex justify-between text-gray-600">
                <span>Price</span>
                <span>{formatPrice(checkout.item.selling_price)}</span>
              </div>
              {coupon?.valid && (
                <div className="mt-1 flex justify-between text-green-700">
                  <span>Coupon {coupon.code}</span>
                  <span>-{formatPrice(coupon.discount)}</span>
                </div>
              )}
              <div className="mt-2 flex justify-between border-t border-gray-200 pt-2 text-base font-bold text-gray-900">
                <span>Total</span>
                <span>{formatPrice(coupon?.valid ? coupon.finalAmount : checkout.item.selling_price)}</span>
              </div>
            </div>

            {checkout.type !== 'benefit' && (
            <div className="mt-4">
              <label className="text-xs font-semibold text-gray-700">Coupon code</label>
              <div className="mt-1 flex gap-2">
                <input
                  value={couponCode}
                  onChange={(event) => { setCouponCode(event.target.value.toUpperCase()); setCoupon(null); }}
                  placeholder="e.g. SAVE10"
                  className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-green-500"
                />
                <button
                  type="button"
                  onClick={applyCoupon}
                  disabled={couponBusy || !couponCode.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-green-600 px-3 py-2 text-sm font-semibold text-green-700 disabled:opacity-50"
                >
                  {couponBusy ? <Loader2 size={14} className="animate-spin" /> : <Tag size={14} />}
                  Apply
                </button>
              </div>
              {coupon && !coupon.valid && <p className="mt-1 text-xs text-red-600">{coupon.reason}</p>}
              {coupon?.valid && <p className="mt-1 text-xs text-green-700">{coupon.reason}</p>}
            </div>
            )}

            {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</p>}

            <button
              type="button"
              onClick={startPayment}
              disabled={Boolean(processing) || (checkout.type === 'benefit' && Boolean(benefitAccessLabel(checkout.item)))}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-3 text-sm font-bold text-white hover:bg-green-700 disabled:opacity-60"
            >
              {processing ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
              {Number(checkout.item.selling_price) === 0 ? 'Activate free access' : 'Pay securely'}
            </button>
            <p className="mt-2 text-center text-[11px] text-gray-500">
              Payments are verified on the server. Access is granted only after verification.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function EmptyTab({ label, onSwitch }) {
  return (
    <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-6 text-center">
      <p className="text-sm text-gray-600">{label}</p>
      <button onClick={onSwitch} className="mt-3 text-sm font-semibold text-green-700 hover:underline">
        Browse the other tab
      </button>
    </div>
  );
}
