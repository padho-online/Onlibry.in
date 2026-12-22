import { normalizeConfig, DEVICE_KEYS } from '../config.js';
import { isKnownPlacement } from './placementRegistry.js';
import { resolveDeviceProfile, resolveOrientation } from './deviceResolver.js';
import { scheduleAllows } from './schedule.js';

const truthyFlag = value => value === true;

/**
 * Evaluates SubscriptionX ad-free entitlements combined with AdsManagerX
 * per-plan overrides. Returns `{ hideAll, hideThirdPartyAds, hidePersonalAds }`.
 */
export function evaluateSubscriptionPolicy(config, context = {}) {
  const rules = config?.subscriptionRules || {};
  const activePlanIds = Array.isArray(context.activePlanIds) ? context.activePlanIds.filter(Boolean) : [];
  const planRules = rules.planRules && typeof rules.planRules === 'object' ? rules.planRules : {};

  let hideThirdPartyAds = false;
  let hidePersonalAds = false;

  if (truthyFlag(context.isSubscribed)) {
    hideThirdPartyAds = rules.hideAllAdsForAdFree !== false;
    hidePersonalAds = rules.hideAllAdsForAdFree !== false && rules.hidePersonalAdsForAdFree !== false;
  }

  for (const planId of activePlanIds) {
    const override = planRules[planId];
    if (!override) continue;
    if (override.adFree === true) {
      if (override.hideThirdPartyAds !== false) hideThirdPartyAds = true;
      if (override.hidePersonalAds !== false) hidePersonalAds = true;
    } else if (override.adFree === false) {
      // Explicit plan override can allow ads or only hide third-party ads.
      if (override.hideThirdPartyAds === true) hideThirdPartyAds = true;
      if (override.hidePersonalAds === true) hidePersonalAds = true;
    }
  }

  if (context.hideThirdPartyAds === true) hideThirdPartyAds = true;
  if (context.hidePersonalAds === true) hidePersonalAds = true;

  return {
    hideAll: hideThirdPartyAds && hidePersonalAds,
    hideThirdPartyAds,
    hidePersonalAds
  };
}

/**
 * Full V2/V3 eligibility check. Preserves every legacy protection and adds
 * kill switches, responsive device-profile targeting, schedules, per-placement
 * enablement, and SubscriptionX plan-aware ad-free rules.
 */
export function evaluateEligibility(rawConfig, placement, context = {}) {
  const config = normalizeConfig(rawConfig);
  const reasons = [];
  if (!isKnownPlacement(placement)) return { eligible: false, reasons: ['unknown_placement'], placement: null };
  if (!config || config.enabled !== true) reasons.push('master_disabled');
  if (config?.killSwitch === true) reasons.push('kill_switch');
  const entry = config?.unifiedPlacements?.[placement] || null;
  if (!entry || entry.enabled !== true) reasons.push('placement_disabled');

  if (context.loading !== false) reasons.push('loading');
  const subPolicy = evaluateSubscriptionPolicy(config, context);
  if (subPolicy.hideAll) reasons.push('subscription_ad_free');
  if (truthyFlag(context.isPaid)) reasons.push('paid_content');
  if (truthyFlag(context.isPurchased)) reasons.push('purchased_content');
  if (truthyFlag(context.isPreview)) reasons.push('preview_content');
  if (truthyFlag(context.isExamActive)) reasons.push('exam_active');
  if (truthyFlag(context.blocked)) reasons.push('blocked');

  let device;
  if (Object.prototype.hasOwnProperty.call(context, 'device')) {
    device = typeof context.device === 'string' && context.device ? context.device : null;
  } else if (context.width !== undefined || context.height !== undefined) {
    device = resolveDeviceProfile(context.width, context.height, config.deviceProfiles).id;
  } else {
    device = 'desktop';
  }
  const orientation = typeof context.orientation === 'string' && context.orientation
    ? context.orientation
    : resolveOrientation(context.width, context.height);
  if (!device || !DEVICE_KEYS.includes(device)) reasons.push('device_unresolved');
  const profile = device && DEVICE_KEYS.includes(device) ? config.deviceProfiles?.[device] || null : null;
  if (profile && profile.enabled !== true) reasons.push('device_profile_disabled');

  if (entry) {
    if (entry.devices && entry.devices[device] !== true) reasons.push('device_excluded');
    const now = context.now ?? Date.now();
    if (!scheduleAllows(entry.schedule, now)) reasons.push('outside_schedule');
    if (profile && !scheduleAllows(profile.schedule, now)) reasons.push('device_outside_schedule');
  }

  if (context.hostname && context.allowedHosts?.length && !context.allowedHosts.includes(context.hostname)) {
    reasons.push('host_not_allowed');
  }

  return {
    eligible: reasons.length === 0,
    reasons,
    placement: entry,
    config,
    device,
    deviceProfile: profile,
    orientation,
    subscriptionPolicy: subPolicy
  };
}

export function isEligible(rawConfig, placement, context = {}) {
  return evaluateEligibility(rawConfig, placement, context).eligible;
}
