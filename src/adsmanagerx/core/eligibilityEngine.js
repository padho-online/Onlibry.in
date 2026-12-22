import { normalizeConfig, DEVICE_KEYS } from '../config.js';
import { isKnownPlacement } from './placementRegistry.js';
import { resolveDeviceProfile, resolveOrientation } from './deviceResolver.js';
import { scheduleAllows } from './schedule.js';

const truthyFlag = value => value === true;

/**
 * Full V2 eligibility check. It preserves every legacy protection and adds kill
 * switches, responsive device-profile targeting, schedules and per-placement
 * enablement.
 *
 * Returns `{ eligible, reasons, placement, device, orientation }`; callers must
 * treat any non-empty `reasons` array as a complete collapse (no DOM, no space).
 */
export function evaluateEligibility(rawConfig, placement, context = {}) {
  const config = normalizeConfig(rawConfig);
  const reasons = [];
  if (!isKnownPlacement(placement)) return { eligible: false, reasons: ['unknown_placement'], placement: null };
  if (!config || config.enabled !== true) reasons.push('master_disabled');
  if (config?.killSwitch === true) reasons.push('kill_switch');
  const entry = config?.unifiedPlacements?.[placement] || null;
  if (!entry || entry.enabled !== true) reasons.push('placement_disabled');

  // Protections mirror the legacy canShowAd contract (fail closed): unless
  // access has explicitly finished loading it is treated as still loading.
  if (context.loading !== false) reasons.push('loading');
  if (truthyFlag(context.isSubscribed)) reasons.push('subscription_ad_free');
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

  // Host protection for preview/staging is optional; production onlibry.in is
  // always allowed. `allowHost` is used by tests or explicit preview mode.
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
    orientation
  };
}

export function isEligible(rawConfig, placement, context = {}) {
  return evaluateEligibility(rawConfig, placement, context).eligible;
}
