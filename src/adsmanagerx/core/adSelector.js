import { normalizeConfig } from '../config.js';
import { scheduleAllows } from './schedule.js';
import { resolveDeviceProfile } from './deviceResolver.js';
import { mergeFrequency } from './frequencyEngine.js';
import { evaluateSubscriptionPolicy } from './eligibilityEngine.js';
import {
  adsterraUnitScriptHost,
  isAdsterraUnitDeliverable
} from '../providers/adsterraRegistry.js';

function creativeActive(creative, now) {
  if (!creative || creative.enabled !== true) return false;
  if (creative.status && creative.status !== 'active') return false;
  const hasImage = Boolean(creative.imageUrl || creative.mobileImageUrl);
  const hasCardContent = creative.creativeType === 'banner_card' && Boolean(creative.headline || creative.ctaText);
  if (!hasImage && !hasCardContent) return false;
  if (creative.startsAt && now < Date.parse(creative.startsAt)) return false;
  if (creative.endsAt && now > Date.parse(creative.endsAt)) return false;
  return true;
}

function campaignActive(campaign, placement, device, now, profile, context) {
  if (!campaign || campaign.enabled !== true) return false;
  if (campaign.status && campaign.status !== 'active') return false;
  if (campaign.subscriptionEligibility === 'free_only' && (context.isSubscribed || context.activePlanIds?.length)) return false;
  if (campaign.subscriptionEligibility === 'non_ad_free' && context.isSubscribed) return false;
  if (!Array.isArray(campaign.placements) || !campaign.placements.includes(placement)) return false;
  if (campaign.devices && campaign.devices[device] !== true) return false;
  if (!scheduleAllows(campaign.schedule, now)) return false;
  if (profile && !scheduleAllows(profile.schedule, now)) return false;
  return true;
}

export function resolveSlotConstraints(entry, context = {}) {
  const width = Number(context.width);
  const hasWidth = Number.isFinite(width) && width > 0;
  const containerWidth = hasWidth ? Math.floor(width) : Infinity;
  const dims = entry?.dimensions || {};
  const requestedWidth = Number(dims.width);
  const requestedHeight = Number(dims.height);
  const maxWidth = Number.isFinite(requestedWidth) && requestedWidth > 0
    ? Math.min(containerWidth, Math.floor(requestedWidth))
    : containerWidth;
  const maxHeight = Number.isFinite(requestedHeight) && requestedHeight > 0
    ? Math.floor(requestedHeight)
    : Infinity;
  return { containerWidth, maxWidth, maxHeight, hasWidth };
}

export function unitFitsConstraints(unit, constraints) {
  if (!unit) return false;
  if (unit.kind === 'native') {
    return constraints.maxWidth === Infinity || constraints.maxWidth >= 1;
  }
  if (unit.kind !== 'iframe') return false;
  const width = Number(unit.width);
  const height = Number(unit.height);
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) return false;
  return width <= constraints.maxWidth && height <= constraints.maxHeight;
}

export function scriptHostAllowed(unit, providerConfig) {
  const allowlist = Array.isArray(providerConfig?.allowedScriptHosts)
    ? providerConfig.allowedScriptHosts.map(host => String(host).toLowerCase())
    : [];
  if (!allowlist.length) return true;
  return allowlist.includes(adsterraUnitScriptHost(unit));
}

function unitEligibleForSelection(unit, { placement, device, providerConfig, constraints }) {
  if (!isAdsterraUnitDeliverable(unit)) return false;
  if (!unitFitsConstraints(unit, constraints)) return false;
  if (unit.devices && unit.devices[device] !== true) return false;
  if (Array.isArray(unit.placements) && unit.placements.length && !unit.placements.includes(placement)) return false;
  if (!scriptHostAllowed(unit, providerConfig)) return false;
  return true;
}

function unitScore(unit, constraints) {
  const width = Number(unit.width) || 0;
  const height = Number(unit.height) || 0;
  return [
    constraints.maxWidth !== Infinity && width === constraints.maxWidth ? 1 : 0,
    constraints.maxHeight !== Infinity && height === constraints.maxHeight ? 1 : 0,
    width,
    height,
    width * height
  ];
}

function compareUnitCandidates(left, right, constraints) {
  const a = unitScore(left.unit, constraints);
  const b = unitScore(right.unit, constraints);
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) return b[index] - a[index];
  }
  return String(left.unitId).localeCompare(String(right.unitId));
}

/**
 * Selects one incrementally ranked list of compatible Adsterra units from the
 * central registry. Explicit chains select only their assigned unit; `auto`
 * units are ranked by actual available width, placement dimensions, device
 * eligibility, active/verified status and approved script host.
 */
export function selectCompatibleAdsterraUnits({
  providerConfig,
  placement,
  device,
  context = {},
  entry
}) {
  const constraints = resolveSlotConstraints(entry, context);
  const output = [];
  for (const [unitId, unit] of Object.entries(providerConfig?.units || {})) {
    if (!unitEligibleForSelection(unit, { placement, device, providerConfig, constraints })) continue;
    output.push({ unitId, unit });
  }
  return output
    .sort((a, b) => compareUnitCandidates(a, b, constraints))
    .map(candidate => ({
      provider: 'adsterra',
      placement,
      unitId: candidate.unitId,
      unit: candidate.unit,
      width: candidate.unit.width,
      height: candidate.unit.height
    }));
}

/**
 * Builds the ordered candidate chain for one placement. Provider adapters still
 * validate their own configuration; a candidate that cannot render resolves as
 * `empty` and the fallback engine moves to the next candidate.
 */
export function selectCandidates({
  rawConfig,
  placement,
  context = {},
  frequency = null,
  now = context.now ?? Date.now(),
  device = context.device
}) {
  const config = normalizeConfig(rawConfig);
  const entry = config.unifiedPlacements?.[placement];
  if (!entry || entry.enabled !== true) return [];
  const resolvedDevice = device
    || (context.width !== undefined || context.height !== undefined
      ? resolveDeviceProfile(context.width, context.height, config.deviceProfiles).id
      : 'desktop');
  if (!resolvedDevice) return [];
  const profile = config.deviceProfiles?.[resolvedDevice] || null;
  if (profile && profile.enabled !== true) return [];
  if (profile && !scheduleAllows(profile.schedule, now)) return [];
  if (entry.devices && entry.devices[resolvedDevice] !== true) return [];
  const constraints = resolveSlotConstraints(entry, context);
  const subPolicy = evaluateSubscriptionPolicy(config, context);
  const candidates = [];
  const seen = new Set();
  const push = (key, candidate) => {
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(candidate);
  };

  for (const entryCandidate of entry.providers || []) {
    if (entryCandidate.devices && entryCandidate.devices[resolvedDevice] !== true) continue;
    if (entryCandidate.provider === 'google') {
      if (subPolicy.hideThirdPartyAds) continue;
      if (config.providers.google?.enabled === true) {
        push(`google:${placement}`, {
          provider: 'google',
          placement,
          networkCode: config.providers.google.networkCode
        });
      }
      continue;
    }
    if (entryCandidate.provider === 'adsterra') {
      if (subPolicy.hideThirdPartyAds) continue;
      const providerConfig = config.providers.adsterra;
      if (providerConfig?.enabled !== true) continue;
      const unitId = entryCandidate.unitId;
      if (!unitId) continue;
      if (unitId === 'auto') {
        const ranked = selectCompatibleAdsterraUnits({
          providerConfig,
          placement,
          device: resolvedDevice,
          context,
          entry
        });
        for (const candidate of ranked) push(`adsterra:${candidate.unitId}:${placement}`, candidate);
        continue;
      }
      const unit = providerConfig.units?.[unitId];
      if (!unit) continue;
      if (!unitEligibleForSelection(unit, {
        placement,
        device: resolvedDevice,
        providerConfig,
        constraints
      })) continue;
      push(`adsterra:${unitId}:${placement}`, {
        provider: 'adsterra',
        unitId,
        unit,
        placement,
        width: unit.width,
        height: unit.height
      });
      continue;
    }
    if (entryCandidate.provider === 'personal') {
      if (subPolicy.hidePersonalAds) continue;
      if (config.providers.personal?.enabled !== true) continue;
      const campaigns = [...(config.campaigns || [])].sort((a, b) => (b.priority || 50) - (a.priority || 50));
      const creatives = new Map((config.creatives || []).map(creative => [creative.id, creative]));
      for (const campaign of campaigns) {
        if (entryCandidate.campaignId && campaign.id !== entryCandidate.campaignId) continue;
        if (!campaignActive(campaign, placement, resolvedDevice, now, profile, context)) continue;
        const campaignCap = mergeFrequency(campaign.frequency, profile?.frequency);
        if (frequency && !frequency.canServe(placement, campaignCap)) continue;
        const active = (campaign.creativeIds || [])
          .map(id => creatives.get(id))
          .filter(creative => creativeActive(creative, now));
        if (!active.length) continue;
        const offset = campaign.rotation === 'random'
          ? Math.floor(Math.random() * active.length)
          : (frequency ? frequency.nextRotation(`personal:${placement}:${campaign.id}`, active.length) : 0);
        const rotated = [...active.slice(offset), ...active.slice(0, offset)];
        for (const creative of rotated) {
          push(`personal:${campaign.id}:${creative.id}:${placement}`, {
            provider: 'personal',
            placement,
            campaignId: campaign.id,
            creative,
            device: resolvedDevice,
            slotConstraints: constraints
          });
        }
      }
    }
  }
  return candidates;
}
