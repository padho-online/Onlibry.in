import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, ShieldCheck, UserCheck } from 'lucide-react';
import { adminFetchPlans } from '../../services/subscriptionService.js';
import { defaultSubscriptionRules } from '../config.js';
import { evaluateEligibility } from '../core/eligibilityEngine.js';
import { selectCandidates } from '../core/adSelector.js';
import { Badge, Button, Field, Panel } from './ui.jsx';
import { inputCls } from './constants.js';

const SIMULATED_SCENARIOS = [
  {
    id: 'free',
    label: 'Free Visitor / Non-Subscribed User',
    context: { loading: false, isSubscribed: false, activePlanIds: [] }
  },
  {
    id: 'ad_free_sub',
    label: 'Active Ad-Free Subscriber',
    context: { loading: false, isSubscribed: true, activePlanIds: [] }
  },
  {
    id: 'paid_with_ads',
    label: 'Active Paid Subscriber (Ad-Free Disabled on Plan)',
    context: { loading: false, isSubscribed: false, activePlanIds: ['__sim_paid_ads__'] }
  },
  {
    id: 'expired',
    label: 'Expired Subscription (Grace/Expiry Passed)',
    context: { loading: false, isSubscribed: false, activePlanIds: [] }
  },
  {
    id: 'cancelled',
    label: 'Cancelled Subscription (After Period End)',
    context: { loading: false, isSubscribed: false, activePlanIds: [] }
  },
  {
    id: 'pending_payment',
    label: 'Pending / Unverified Payment (Must Not Grant Ad-Free)',
    context: { loading: false, isSubscribed: false, activePlanIds: [] }
  },
  {
    id: 'loading_entitlement',
    label: 'Entitlement Loading (Anti-Flicker Gate)',
    context: { loading: true, isSubscribed: false, activePlanIds: [] }
  }
];

export default function SubscriptionRulesTab({ config, busy, onPatchSubscriptionRules }) {
  const rules = config.subscriptionRules || defaultSubscriptionRules();
  const [plans, setPlans] = useState([]);
  const [plansLoading, setPlansLoading] = useState(false);
  const [plansError, setPlansError] = useState('');
  const [simScenario, setSimScenario] = useState('ad_free_sub');
  const [simPlanId, setSimPlanId] = useState('');
  const [simPlacement, setSimPlacement] = useState('homepage_top');

  const loadPlans = async () => {
    setPlansLoading(true);
    setPlansError('');
    try {
      const list = await adminFetchPlans();
      setPlans(Array.isArray(list) ? list : []);
    } catch (err) {
      setPlansError(err?.message || 'Could not load SubscriptionX plans.');
    } finally {
      setPlansLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) loadPlans();
    });
    return () => { cancelled = true; };
  }, []);

  const patchPlanRule = (planId, patch) => {
    const current = rules.planRules?.[planId] || {
      adFree: true,
      hideThirdPartyAds: true,
      hidePersonalAds: true
    };
    onPatchSubscriptionRules({
      planRules: {
        ...(rules.planRules || {}),
        [planId]: { ...current, ...patch }
      }
    });
  };

  const simulation = useMemo(() => {
    const base = SIMULATED_SCENARIOS.find(s => s.id === simScenario) || SIMULATED_SCENARIOS[0];
    const activePlanIds = simPlanId ? [simPlanId] : base.context.activePlanIds;
    const planOverride = simPlanId ? rules.planRules?.[simPlanId] : null;
    const isSubscribed = simPlanId
      ? (planOverride ? planOverride.adFree === true : Boolean(plans.find(p => p.id === simPlanId)?.ad_free_benefits))
      : base.context.isSubscribed;
    const context = {
      ...base.context,
      isSubscribed,
      activePlanIds,
      device: 'desktop',
      orientation: 'landscape',
      width: 1440,
      viewportWidth: 1440,
      viewportHeight: 900,
      hostname: 'onlibry.in',
      pathname: '/'
    };
    const eligibility = evaluateEligibility(config, simPlacement, context);
    const candidates = eligibility.eligible
      ? selectCandidates({ rawConfig: config, placement: simPlacement, context, frequency: null })
      : [];
    return { eligibility, candidates, policy: eligibility.subscriptionPolicy };
  }, [config, plans, rules.planRules, simPlacement, simPlanId, simScenario]);

  return (
    <div className="space-y-4">
      <Panel
        title="Subscription & Ad-Free Rules"
        description="Control how SubscriptionX entitlements affect third-party ads and Onlibry Personal Ads. All checks are enforced server-side before rendering."
      >
        <div className="grid gap-3 md:grid-cols-2">
          <label className="flex items-start gap-2.5 rounded-xl border border-gray-200 p-3 text-xs">
            <input
              type="checkbox"
              className="mt-0.5"
              disabled={busy}
              checked={rules.hideAllAdsForAdFree !== false}
              onChange={e => onPatchSubscriptionRules({ hideAllAdsForAdFree: e.target.checked })}
            />
            <div>
              <div className="font-bold text-gray-900">Hide third-party ads for Ad-Free subscribers</div>
              <div className="text-gray-500">Adsterra and Google ads never load for users with an active ad-free entitlement.</div>
            </div>
          </label>

          <label className="flex items-start gap-2.5 rounded-xl border border-gray-200 p-3 text-xs">
            <input
              type="checkbox"
              className="mt-0.5"
              disabled={busy}
              checked={rules.hidePersonalAdsForAdFree !== false}
              onChange={e => onPatchSubscriptionRules({ hidePersonalAdsForAdFree: e.target.checked })}
            />
            <div>
              <div className="font-bold text-gray-900">Also hide Personal Ads for Ad-Free subscribers</div>
              <div className="text-gray-500">Disable this only if internal Onlibry promotional cards should remain visible to subscribers.</div>
            </div>
          </label>

          <label className="flex items-start gap-2.5 rounded-xl border border-gray-200 p-3 text-xs">
            <input
              type="checkbox"
              className="mt-0.5"
              disabled={busy}
              checked={rules.treatPromotionalNoticesSeparately !== false}
              onChange={e => onPatchSubscriptionRules({ treatPromotionalNoticesSeparately: e.target.checked })}
            />
            <div>
              <div className="font-bold text-gray-900">Treat system notices separately from advertising</div>
              <div className="text-gray-500">Site announcements and exam notices remain unaffected by ad-free rules.</div>
            </div>
          </label>

          <Field label="When entitlement check fails or is loading">
            <select
              className={inputCls}
              disabled={busy}
              value={rules.fallbackPolicy || 'fail_closed'}
              onChange={e => onPatchSubscriptionRules({ fallbackPolicy: e.target.value })}
            >
              <option value="fail_closed">Fail closed (hide ads while signed-in status verifies — prevents flicker)</option>
              <option value="show_free_only">Show free-tier ads only after explicit verification</option>
            </select>
          </Field>
        </div>
      </Panel>

      <Panel
        title="SubscriptionX Plan-to-Ad-Eligibility Mapping"
        description="Live plans loaded from SubscriptionX. Configure whether each plan hides third-party ads, Personal Ads, or both."
        actions={
          <Button variant="secondary" icon={RefreshCw} disabled={plansLoading} onClick={loadPlans}>
            {plansLoading ? 'Loading…' : 'Refresh Plans'}
          </Button>
        }
      >
        {plansError && (
          <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">{plansError}</p>
        )}
        {plans.length === 0 && !plansLoading ? (
          <p className="text-xs text-gray-500">No SubscriptionX plans returned yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-gray-200">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-gray-50 text-[10px] uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-3 py-2 font-bold">Plan</th>
                  <th className="px-3 py-2 font-bold">Status</th>
                  <th className="px-3 py-2 font-bold">SubscriptionX Ad-Free</th>
                  <th className="px-3 py-2 font-bold">Hide Third-Party Ads</th>
                  <th className="px-3 py-2 font-bold">Hide Personal Ads</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white">
                {plans.map(plan => {
                  const defaultAdFree = Boolean(plan.ad_free_benefits);
                  const override = rules.planRules?.[plan.id] || {
                    adFree: defaultAdFree,
                    hideThirdPartyAds: defaultAdFree,
                    hidePersonalAds: defaultAdFree
                  };
                  return (
                    <tr key={plan.id} className="hover:bg-gray-50">
                      <td className="px-3 py-2">
                        <div className="font-bold text-gray-900">{plan.name}</div>
                        <div className="text-[11px] text-gray-500">{plan.id} · {plan.plan_type}</div>
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone={plan.status === 'active' ? 'green' : 'gray'}>{plan.status}</Badge>
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone={defaultAdFree ? 'green' : 'amber'}>{defaultAdFree ? 'Ad-Free Enabled' : 'Ads Allowed'}</Badge>
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          disabled={busy}
                          checked={override.hideThirdPartyAds === true}
                          onChange={e => patchPlanRule(plan.id, {
                            adFree: e.target.checked || override.hidePersonalAds,
                            hideThirdPartyAds: e.target.checked
                          })}
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          disabled={busy}
                          checked={override.hidePersonalAds === true}
                          onChange={e => patchPlanRule(plan.id, {
                            adFree: e.target.checked || override.hideThirdPartyAds,
                            hidePersonalAds: e.target.checked
                          })}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel
        title="Subscription Eligibility Testing Simulator"
        description="Test how AdsManagerX evaluates user ad visibility without modifying any real user subscription."
      >
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Simulated User State">
            <select className={inputCls} value={simScenario} onChange={e => { setSimScenario(e.target.value); setSimPlanId(''); }}>
              {SIMULATED_SCENARIOS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </Field>
          <Field label="Or Test Specific SubscriptionX Plan">
            <select className={inputCls} value={simPlanId} onChange={e => setSimPlanId(e.target.value)}>
              <option value="">Use scenario default</option>
              {plans.map(p => <option key={p.id} value={p.id}>{p.name} ({p.id})</option>)}
            </select>
          </Field>
          <Field label="Placement to Test">
            <select className={inputCls} value={simPlacement} onChange={e => setSimPlacement(e.target.value)}>
              {Object.keys(config.unifiedPlacements || {}).map(pid => <option key={pid} value={pid}>{pid}</option>)}
            </select>
          </Field>
        </div>

        <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <UserCheck size={15} className="text-green-700" />
            <strong>Result:</strong>
            {simulation.eligibility.eligible && simulation.candidates.length > 0 ? (
              <Badge tone="green">
                Ads Eligible — {simulation.candidates.map(c => c.provider).join(' → ')}
              </Badge>
            ) : (
              <Badge tone="amber">
                Collapsed (Zero Empty Space) — {simulation.eligibility.reasons.join(', ') || 'No matching providers'}
              </Badge>
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-gray-600">
            <span><ShieldCheck size={12} className="inline" /> Hide Third-Party Ads: <strong>{simulation.policy?.hideThirdPartyAds ? 'Yes' : 'No'}</strong></span>
            <span>Hide Personal Ads: <strong>{simulation.policy?.hidePersonalAds ? 'Yes' : 'No'}</strong></span>
          </div>
        </div>
      </Panel>
    </div>
  );
}
