import {
  createSuppliedAdsterraUnits,
  ADSTERRA_DEVICE_KEYS,
  ADSTERRA_KNOWN_KINDS,
  ADSTERRA_VERIFICATION_STATUSES
} from './providers/adsterraRegistry.js';

export const NETWORK_CODE = '23301294554';
export const DISPLAY_SIZES = [[300,250],[336,280],[320,100],[320,50],[728,90]];
export const BOOK_PLACEMENTS = Object.freeze(['books_catalog', 'books_details', 'books_reader']);
export const PLACEMENTS = Object.freeze(['homepage_top','homepage_middle','homepage_bottom','blog_top','blog_inline','blog_bottom','file_library','pdf_reader_inline','mock_test_start','mock_test_result','quiz_test_start','quiz_test_result','homepage_sidebar','blog_sidebar','blog_listing_sidebar','current_affairs_top','current_affairs_inline','current_affairs_bottom','current_affairs_sidebar','current_affairs_listing_sidebar',...BOOK_PLACEMENTS]);
export const DEFAULT_CONFIG = Object.freeze({enabled:false,pdfInterval:5,placements:Object.freeze(Object.fromEntries(PLACEMENTS.map(p=>[p,!p.startsWith('current_affairs_')&&!BOOK_PLACEMENTS.includes(p)])))});
export function adPath(placement){if(!PLACEMENTS.includes(placement)) throw new Error('Unknown ad placement');return '/'+NETWORK_CODE+'/'+placement;}
export function canShowAd(config,placement,{loading=true,isSubscribed=false,isPaid=false,isPurchased=false,isPreview=false,isExamActive=false}={}){return Boolean(config?.enabled===true && PLACEMENTS.includes(placement) && config?.placements?.[placement]===true && !loading && !isSubscribed && !isPaid && !isPurchased && !isPreview && !isExamActive);}
export function pdfAdAfter(page,total,interval=5){return Number.isInteger(interval)&&interval>=5&&page>0&&page<total&&page%interval===0;}

// ---------------------------------------------------------------------------
// AdsManagerX V2 configuration schema
//
// V1.2 documents only contain `{enabled, pdfInterval, placements}`. They stay
// readable and keep behaving exactly like the legacy Google GPT setup. V2 adds
// providers, unified placements, Personal Ads creatives/campaigns, responsive
// device profiles, schedules, frequency caps, kill switches, preview mode and
// version metadata. Secrets never belong in this object; the server keeps them
// separately.
// ---------------------------------------------------------------------------
export const V2_SCHEMA_VERSION = 2;
export const PROVIDER_IDS = Object.freeze(['google', 'adsterra', 'personal']);
export const DEVICE_KEYS = Object.freeze(['mobile', 'tablet', 'laptop', 'desktop']);
export const DEVICE_PROFILE_KEYS = DEVICE_KEYS;
export const PDF_INTERVALS = Object.freeze([5, 10, 15, 20]);

const V2_MARKERS = ['schemaVersion', 'killSwitch', 'previewMode', 'providers', 'unifiedPlacements', 'creatives', 'campaigns', 'settings', 'deviceProfiles'];

export function isV2Config(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value)
    && (Number(value.schemaVersion) >= 2 || V2_MARKERS.some(key => key in value)));
}

const isObject = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const text = (value, max = 200) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const has = (object, key) => Object.prototype.hasOwnProperty.call(object || {}, key);
const bool = (value, fallback) => typeof value === 'boolean' ? value : fallback;
const integer = (value, min, max, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) && Number.isInteger(number) && number >= min && number <= max ? number : fallback;
};
const isoOrNull = value => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
};
export function validTimezone(value) {
  const zone = typeof value === 'string' && value.trim() ? value.trim() : 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone }).format(0);
    return zone;
  } catch {
    return null;
  }
}
function safeUrl(value, { allowRelative = false } = {}) {
  const raw = text(value, 2000);
  if (!raw) return '';
  if (allowRelative && raw.startsWith('/') && !raw.startsWith('//')) return raw;
  try {
    const url = new URL(raw, 'https://onlibry.in');
    if (!['https:', 'http:'].includes(url.protocol)) return '';
    if (url.username || url.password) return '';
    return url.href;
  } catch {
    return '';
  }
}
function safeScriptUrl(value) {
  let raw = text(value, 2000);
  if (!raw) return '';
  if (raw.startsWith('//')) raw = 'https:' + raw;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return '';
    if (url.username || url.password) return '';
    if (!url.hostname || /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[?::1\]?)$/i.test(url.hostname)) return '';
    return url.href;
  } catch {
    return '';
  }
}
function safeId(value, fallback = '') {
  const raw = text(value, 80);
  if (/^[a-zA-Z0-9_-]{1,80}$/.test(raw)) return raw;
  return fallback;
}
function safeHost(value) {
  const raw = text(value, 255).toLowerCase().replace(/\.$/, '');
  if (!raw || raw.includes('/') || raw.includes(':') || raw.includes('@')) return '';
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(raw)) return '';
  return raw;
}

function emptySchedule() {
  return { startAt: null, endAt: null, days: [], startHour: null, endHour: null, timezone: 'UTC' };
}
function emptyFrequency() {
  return { maxPerPage: 0, minIntervalSeconds: 0, cooldownMinutes: 0 };
}

export const DEFAULT_DEVICE_PROFILES = Object.freeze({
  mobile: Object.freeze({ enabled: true, minWidth: 0, maxWidth: 767, schedule: Object.freeze(emptySchedule()), frequency: Object.freeze(emptyFrequency()) }),
  tablet: Object.freeze({ enabled: true, minWidth: 768, maxWidth: 1199, schedule: Object.freeze(emptySchedule()), frequency: Object.freeze(emptyFrequency()) }),
  laptop: Object.freeze({ enabled: true, minWidth: 1200, maxWidth: 1439, schedule: Object.freeze(emptySchedule()), frequency: Object.freeze(emptyFrequency()) }),
  desktop: Object.freeze({ enabled: true, minWidth: 1440, maxWidth: null, schedule: Object.freeze(emptySchedule()), frequency: Object.freeze(emptyFrequency()) })
});

/**
 * Parses the banner/native snippets supplied by the Adsterra dashboard into
 * structured loader fields. It never evaluates or stores raw HTML/JS.
 */
export function parseAdsterraCode(code) {
  if (typeof code !== 'string' || !code.trim() || code.length > 12000) return null;
  const source = code.trim();
  const scriptMatch = source.match(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/i)
    || source.match(/\bsrc\s*=\s*["']([^"']+invoke\.js[^"']*)["']/i);
  const scriptUrl = safeScriptUrl(scriptMatch?.[1] || '');
  if (!scriptUrl) return null;
  const containerMatch = source.match(/\bid\s*=\s*["']([A-Za-z0-9_-]{2,80})["']/i);
  const atKey = source.match(/['"]?key['"]?\s*:\s*['"]([^'"]+)['"]/i)?.[1];
  if (containerMatch && !atKey) {
    return { kind: 'native', containerId: containerMatch[1], scriptUrl };
  }
  if (atKey) {
    const width = Number(source.match(/['"]?width['"]?\s*:\s*(\d+)/i)?.[1]);
    const height = Number(source.match(/['"]?height['"]?\s*:\s*(\d+)/i)?.[1]);
    if (!Number.isInteger(width) || width < 1 || width > 3000 || !Number.isInteger(height) || height < 1 || height > 3000) {
      return null;
    }
    return {
      kind: 'iframe',
      key: text(atKey, 120),
      format: 'iframe',
      width,
      height,
      scriptUrl
    };
  }
  return null;
}

function sanitizeParams(raw) {
  if (!isObject(raw)) return {};
  const params = {};
  for (const [key, value] of Object.entries(raw).slice(0, 20)) {
    if (!/^[A-Za-z0-9_$-]{1,40}$/.test(key)) continue;
    if (typeof value === 'string') params[key] = value.slice(0, 200);
    else if (typeof value === 'number' && Number.isFinite(value)) params[key] = value;
    else if (typeof value === 'boolean') params[key] = value;
  }
  return params;
}

function normalizeScriptAttributes(raw) {
  if (!isObject(raw)) return {};
  const attributes = {};
  for (const key of ['async', 'fetchpriority', 'data-cfasync', 'crossorigin', 'referrerpolicy']) {
    const value = raw[key];
    if (typeof value === 'boolean' && key === 'async') attributes[key] = value;
    else if (typeof value === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(value.trim())) attributes[key] = value.trim();
    else if (typeof value === 'boolean' && key !== 'async') attributes[key] = value;
  }
  return attributes;
}

function buildScriptConfig(rawConfig, { kind, key, width, height }) {
  const source = isObject(rawConfig) ? rawConfig : {};
  const attributesSource = isObject(source.attributes)
    ? source.attributes
    : (kind !== 'iframe' && isObject(rawConfig) ? rawConfig : {});
  let attributes = normalizeScriptAttributes(attributesSource);
  if (!Object.keys(attributes).length) attributes = { 'data-cfasync': 'false' };
  if (kind === 'iframe') {
    const atSource = isObject(source.atOptions) ? source.atOptions : {};
    return {
      atOptions: {
        key,
        format: 'iframe',
        width,
        height,
        params: sanitizeParams(atSource.params)
      },
      attributes
    };
  }
  return { attributes };
}

function normalizeAdsterraUnit(raw, { strict = false } = {}) {
  if (!isObject(raw)) {
    if (strict) throw Error('Invalid Adsterra unit');
    return null;
  }
  let parsed = null;
  if (has(raw, 'code') && text(raw.code)) {
    parsed = parseAdsterraCode(raw.code);
    if (!parsed) {
      if (strict) throw Error('Invalid Adsterra ad code');
      return null;
    }
  }
  const kind = parsed?.kind || (ADSTERRA_KNOWN_KINDS.includes(raw.kind) ? raw.kind : '');
  if (!ADSTERRA_KNOWN_KINDS.includes(kind)) {
    if (strict) throw Error('Unsupported Adsterra unit');
    return null;
  }
  const scriptUrl = safeScriptUrl(parsed?.scriptUrl || raw.scriptUrl);
  if (!scriptUrl) {
    if (strict) throw Error('Invalid Adsterra script URL');
    return null;
  }
  let containerId = '';
  let key = '';
  let width;
  let height;
  if (kind === 'native') {
    containerId = safeId(parsed?.containerId || raw.containerId);
    if (!containerId) {
      if (strict) throw Error('Invalid Adsterra native unit');
      return null;
    }
    width = integer(raw.width, 0, 3000, 0);
    height = integer(raw.height, 0, 3000, 0);
  } else if (kind === 'iframe') {
    key = text(parsed?.key || raw.key, 120);
    width = integer(parsed?.width ?? raw.width, 1, 3000, 0);
    height = integer(parsed?.height ?? raw.height, 1, 3000, 0);
    if (!key || !/^[A-Za-z0-9_-]{1,120}$/.test(key) || !width || !height) {
      if (strict) throw Error('Invalid Adsterra banner unit');
      return null;
    }
  } else {
    // Script-only supplied unit: format/association is still unverified and the
    // delivery adapter will refuse to execute unsupported kinds.
    key = text(raw.key, 120);
    width = 0;
    height = 0;
  }

  let verificationStatus = ADSTERRA_VERIFICATION_STATUSES.includes(raw.verificationStatus)
    ? raw.verificationStatus
    : 'pending';
  if (strict && raw.verificationStatus !== undefined && !ADSTERRA_VERIFICATION_STATUSES.includes(raw.verificationStatus)) {
    throw Error('Invalid Adsterra verification status');
  }
  let status = raw.status === 'active' ? 'active' : 'inactive';
  if (raw.status !== undefined && !['active', 'inactive'].includes(raw.status)) {
    if (strict) throw Error('Invalid Adsterra unit status');
    status = 'inactive';
  }
  if (status === 'active' && verificationStatus !== 'verified') {
    if (strict) throw Error('Unverified Adsterra unit cannot be active');
    status = 'inactive';
  }
  if (verificationStatus !== 'verified') {
    verificationStatus = verificationStatus === 'quarantined' || verificationStatus === 'rejected' ? verificationStatus : 'pending';
  }
  const placements = Array.isArray(raw.placements)
    ? [...new Set(raw.placements.filter(placement => typeof placement === 'string' && PLACEMENTS.includes(placement)))]
    : [];
  const label = text(raw.label, 120) || text(raw.id, 80) || key || containerId || 'Adsterra unit';
  return {
    kind,
    format: kind,
    key,
    width,
    height,
    scriptUrl,
    containerId,
    scriptConfig: buildScriptConfig(raw.scriptConfig, { kind, key, width, height }),
    label,
    status,
    verificationStatus,
    source: text(raw.source, 40) || 'manual',
    verifiedAt: verificationStatus === 'verified' ? isoOrNull(raw.verifiedAt) : null,
    verifiedBy: verificationStatus === 'verified' ? (text(raw.verifiedBy, 120) || null) : null,
    devices: normalizeDevices(raw.devices),
    placements,
    allowMultiple: bool(raw.allowMultiple, false)
  };
}

function normalizeAdsterraUnits(raw, { strict = false } = {}) {
  if (raw === undefined) {
    const supplied = {};
    for (const [id, unit] of Object.entries(createSuppliedAdsterraUnits())) {
      const normalized = normalizeAdsterraUnit(unit, { strict });
      if (normalized) supplied[id] = { ...normalized, id };
    }
    return supplied;
  }
  if (!isObject(raw)) {
    if (strict) throw Error('Invalid Adsterra units');
    return {};
  }
  const units = {};
  for (const [id, unit] of Object.entries(raw).slice(0, 100)) {
    const unitId = safeId(id);
    if (!unitId) {
      if (strict) throw Error('Invalid Adsterra unit id');
      continue;
    }
    const normalized = normalizeAdsterraUnit(unit, { strict });
    if (normalized) units[unitId] = { ...normalized, id: unitId };
  }
  return units;
}

function normalizeDevices(raw, { fallback = true } = {}) {
  const source = isObject(raw) ? raw : {};
  return Object.fromEntries(ADSTERRA_DEVICE_KEYS.map(key => [key, bool(source[key], fallback)]));
}

function normalizeFrequency(raw) {
  const source = isObject(raw) ? raw : {};
  return {
    maxPerPage: integer(source.maxPerPage, 0, 20, 0),
    minIntervalSeconds: integer(source.minIntervalSeconds, 0, 3600, 0),
    cooldownMinutes: integer(source.cooldownMinutes, 0, 10080, 0)
  };
}

function normalizeSchedule(raw, { strict = false } = {}) {
  const source = isObject(raw) ? raw : {};
  const zone = validTimezone(source.timezone || 'UTC');
  if (!zone && strict) throw Error('Invalid schedule timezone');
  const days = Array.isArray(source.days)
    ? [...new Set(source.days.map(Number).filter(day => Number.isInteger(day) && day >= 0 && day <= 6))].sort((a, b) => a - b)
    : [];
  const hour = value => value === '' || value === null || value === undefined ? null : integer(value, 0, 23, null);
  return {
    startAt: isoOrNull(source.startAt),
    endAt: isoOrNull(source.endAt),
    days,
    startHour: hour(source.startHour),
    endHour: hour(source.endHour),
    timezone: zone || 'UTC'
  };
}

function cloneDefaultDeviceProfiles() {
  return Object.fromEntries(DEVICE_KEYS.map(key => {
    const item = DEFAULT_DEVICE_PROFILES[key];
    return [key, {
      enabled: item.enabled,
      minWidth: item.minWidth,
      maxWidth: item.maxWidth,
      schedule: normalizeSchedule(item.schedule),
      frequency: normalizeFrequency(item.frequency)
    }];
  }));
}

function profileBound(raw, key, { strict = false, min, max, allowNull = false } = {}) {
  if (raw === undefined) return undefined;
  if (raw === null) {
    if (allowNull) return null;
    if (strict) throw Error('Invalid device profile breakpoint');
    return undefined;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    if (strict) throw Error('Invalid device profile breakpoint');
    return undefined;
  }
  return value;
}

function normalizeDeviceProfiles(raw, { strict = false } = {}) {
  const source = isObject(raw) ? raw : {};
  const profiles = {};
  for (const key of DEVICE_KEYS) {
    const fallback = DEFAULT_DEVICE_PROFILES[key];
    const entry = isObject(source[key]) ? source[key] : {};
    let minWidth;
    let maxWidth;
    try {
      const parsedMin = profileBound(entry.minWidth, key, { strict, min: 0, max: 10000 });
      const parsedMax = profileBound(entry.maxWidth, key, { strict, min: 0, max: 10000, allowNull: true });
      minWidth = parsedMin === undefined ? fallback.minWidth : parsedMin;
      maxWidth = parsedMax === undefined ? fallback.maxWidth : parsedMax;
      if (maxWidth !== null && maxWidth < minWidth) throw Error('Device profile maximum width must not be less than minimum width');
      profiles[key] = {
        enabled: bool(entry.enabled, fallback.enabled),
        minWidth,
        maxWidth,
        schedule: normalizeSchedule(entry.schedule, { strict }),
        frequency: normalizeFrequency(entry.frequency)
      };
    } catch (error) {
      if (strict) throw error;
      profiles[key] = {
        enabled: fallback.enabled,
        minWidth: fallback.minWidth,
        maxWidth: fallback.maxWidth,
        schedule: normalizeSchedule(fallback.schedule),
        frequency: normalizeFrequency(fallback.frequency)
      };
    }
  }
  const errors = deviceProfileErrors(profiles);
  if (errors.length) {
    if (strict) throw Error(errors[0]);
    return cloneDefaultDeviceProfiles();
  }
  return profiles;
}

function deviceProfileErrors(profiles) {
  if (!isObject(profiles)) return ['Device profiles are missing'];
  const errors = [];
  const ranges = [];
  for (const key of DEVICE_KEYS) {
    const entry = profiles[key];
    if (!isObject(entry)) {
      errors.push(`Missing ${key} device profile`);
      continue;
    }
    const min = Number(entry.minWidth);
    const max = entry.maxWidth === null ? null : Number(entry.maxWidth);
    if (!Number.isInteger(min) || min < 0 || min > 10000) {
      errors.push(`Invalid ${key} minimum width`);
      continue;
    }
    if (max !== null && (!Number.isInteger(max) || max < 0 || max > 10000)) {
      errors.push(`Invalid ${key} maximum width`);
      continue;
    }
    if (max !== null && max < min) {
      errors.push(`${key} maximum width must not be less than its minimum width`);
      continue;
    }
    ranges.push({ key, min, max: max === null ? Infinity : max });
  }
  const sorted = [...ranges].sort((a, b) => a.min - b.min || a.max - b.max);
  for (let i = 0; i < sorted.length; i += 1) {
    for (let j = i + 1; j < sorted.length; j += 1) {
      const left = sorted[i];
      const right = sorted[j];
      if (right.min <= left.max) {
        errors.push(`Device breakpoints overlap between ${left.key} and ${right.key}`);
      }
    }
  }
  return [...new Set(errors)];
}

/** Validation helper for admin form feedback and server-side strict config checks. */
export function validateDeviceProfiles(profiles) {
  return deviceProfileErrors(profiles);
}

function normalizeProviderEntry(raw, { strict = false } = {}) {
  if (!isObject(raw) || !PROVIDER_IDS.includes(raw.provider)) {
    if (strict) throw Error('Invalid provider candidate');
    return null;
  }
  const devices = normalizeDevices(raw.devices);
  if (raw.provider === 'adsterra') {
    const unitId = safeId(raw.unitId || '');
    return { provider: 'adsterra', unitId, devices };
  }
  if (raw.provider === 'personal') {
    const campaignId = safeId(raw.campaignId || '');
    return campaignId ? { provider: 'personal', campaignId, devices } : { provider: 'personal', devices };
  }
  return { provider: 'google', devices };
}

function defaultChain() {
  // Brand-new V2 configuration starts in legacy-compatible Google mode. The
  // admin can switch to Adsterra-first + personal fallback per placement.
  return [{ provider: 'google' }];
}

const CREATIVE_STATUSES = ['draft', 'active', 'paused', 'archived'];
const CREATIVE_TYPES = ['image', 'banner_card'];
const LAYOUT_VARIANTS = ['card', 'split', 'overlay', 'compact'];
const CAMPAIGN_STATUSES = ['draft', 'scheduled', 'active', 'paused', 'completed', 'archived'];
const CAMPAIGN_ROTATIONS = ['sequential', 'random', 'weighted'];
const SUBSCRIPTION_ELIGIBILITY = ['all', 'free_only', 'non_ad_free'];
const safeColor = (value, fallback = '') => {
  const raw = text(value, 32);
  if (!raw) return fallback;
  return /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(raw) || raw === 'transparent' ? raw : fallback;
};

function normalizeCreations(raw, { strict = false } = {}) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    if (strict) throw Error('Invalid creatives');
    return [];
  }
  const creatives = [];
  const seen = new Set();
  for (const entry of raw.slice(0, 100)) {
    if (!isObject(entry)) {
      if (strict) throw Error('Invalid creative');
      continue;
    }
    const id = safeId(entry.id) || `creative_${creatives.length + 1}`;
    if (seen.has(id)) {
      if (strict) throw Error('Duplicate creative id');
      continue;
    }
    seen.add(id);
    const status = CREATIVE_STATUSES.includes(entry.status) ? entry.status : (bool(entry.enabled, true) ? 'active' : 'paused');
    const enabled = status === 'active' && bool(entry.enabled, true);
    const creativeType = CREATIVE_TYPES.includes(entry.creativeType)
      ? entry.creativeType
      : (text(entry.headline, 160) || text(entry.ctaText, 60) ? 'banner_card' : 'image');
    creatives.push({
      id,
      name: text(entry.name, 120) || id,
      status,
      enabled,
      type: 'image',
      creativeType,
      imageUrl: safeUrl(entry.imageUrl, { allowRelative: true }),
      mobileImageUrl: safeUrl(entry.mobileImageUrl, { allowRelative: true }),
      targetUrl: safeUrl(entry.targetUrl, { allowRelative: true }),
      alt: text(entry.alt, 160),
      headline: text(entry.headline, 140),
      description: text(entry.description, 320),
      ctaText: text(entry.ctaText, 48),
      bgColor: safeColor(entry.bgColor, '#ffffff'),
      gradientEnd: safeColor(entry.gradientEnd, ''),
      gradientAngle: integer(entry.gradientAngle, 0, 360, 135),
      textColor: safeColor(entry.textColor, '#111827'),
      ctaBgColor: safeColor(entry.ctaBgColor, '#16a34a'),
      ctaTextColor: safeColor(entry.ctaTextColor, '#ffffff'),
      fontFamily: text(entry.fontFamily, 60) || 'inherit',
      textAlign: ['left', 'center', 'right'].includes(entry.textAlign) ? entry.textAlign : 'left',
      contentPosition: ['left', 'center', 'right'].includes(entry.contentPosition) ? entry.contentPosition : 'left',
      imageFit: ['cover', 'contain'].includes(entry.imageFit) ? entry.imageFit : 'cover',
      focalX: integer(entry.focalX, 0, 100, 50),
      focalY: integer(entry.focalY, 0, 100, 50),
      borderRadius: integer(entry.borderRadius, 0, 48, 12),
      borderColor: safeColor(entry.borderColor, '#e5e7eb'),
      borderWidth: integer(entry.borderWidth, 0, 8, 1),
      overlayOpacity: integer(entry.overlayOpacity, 0, 90, 0),
      layoutVariant: LAYOUT_VARIANTS.includes(entry.layoutVariant) ? entry.layoutVariant : 'card',
      width: integer(entry.width, 0, 3000, 0),
      height: integer(entry.height, 0, 3000, 0),
      startsAt: isoOrNull(entry.startsAt),
      endsAt: isoOrNull(entry.endsAt)
    });
  }
  return creatives;
}

function normalizeCampaigns(raw, { strict = false } = {}) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    if (strict) throw Error('Invalid campaigns');
    return [];
  }
  const campaigns = [];
  const seen = new Set();
  for (const entry of raw.slice(0, 100)) {
    if (!isObject(entry)) {
      if (strict) throw Error('Invalid campaign');
      continue;
    }
    const id = safeId(entry.id) || `campaign_${campaigns.length + 1}`;
    if (seen.has(id)) {
      if (strict) throw Error('Duplicate campaign id');
      continue;
    }
    seen.add(id);
    const status = CAMPAIGN_STATUSES.includes(entry.status) ? entry.status : (bool(entry.enabled, true) ? 'active' : 'paused');
    campaigns.push({
      id,
      name: text(entry.name, 120) || id,
      status,
      enabled: status === 'active' && bool(entry.enabled, true),
      priority: integer(entry.priority, 1, 100, 50),
      rotation: CAMPAIGN_ROTATIONS.includes(entry.rotation) ? entry.rotation : 'sequential',
      subscriptionEligibility: SUBSCRIPTION_ELIGIBILITY.includes(entry.subscriptionEligibility)
        ? entry.subscriptionEligibility
        : 'all',
      placements: Array.isArray(entry.placements)
        ? [...new Set(entry.placements.filter(p => typeof p === 'string' && PLACEMENTS.includes(p)))]
        : [],
      creativeIds: Array.isArray(entry.creativeIds)
        ? [...new Set(entry.creativeIds.map(id => safeId(id)).filter(Boolean))]
        : [],
      devices: normalizeDevices(entry.devices),
      schedule: normalizeSchedule(entry.schedule, { strict }),
      frequency: normalizeFrequency(entry.frequency)
    });
  }
  return campaigns;
}

export function defaultSubscriptionRules() {
  return {
    hideAllAdsForAdFree: true,
    hidePersonalAdsForAdFree: true,
    treatPromotionalNoticesSeparately: true,
    fallbackPolicy: 'fail_closed',
    planRules: {}
  };
}

function normalizeSubscriptionRules(raw) {
  const source = isObject(raw) ? raw : {};
  const defaults = defaultSubscriptionRules();
  const planRules = {};
  if (isObject(source.planRules)) {
    for (const [planId, rule] of Object.entries(source.planRules).slice(0, 100)) {
      const id = safeId(planId);
      if (!id || !isObject(rule)) continue;
      planRules[id] = {
        adFree: bool(rule.adFree, true),
        hideThirdPartyAds: bool(rule.hideThirdPartyAds, true),
        hidePersonalAds: bool(rule.hidePersonalAds, true)
      };
    }
  }
  return {
    hideAllAdsForAdFree: bool(source.hideAllAdsForAdFree, defaults.hideAllAdsForAdFree),
    hidePersonalAdsForAdFree: bool(source.hidePersonalAdsForAdFree, defaults.hidePersonalAdsForAdFree),
    treatPromotionalNoticesSeparately: bool(source.treatPromotionalNoticesSeparately, defaults.treatPromotionalNoticesSeparately),
    fallbackPolicy: ['fail_closed', 'show_free_only'].includes(source.fallbackPolicy) ? source.fallbackPolicy : defaults.fallbackPolicy,
    planRules
  };
}

function normalizeDimensions(raw, { strict = false } = {}) {
  const source = isObject(raw) ? raw : {};
  const read = (value, label) => {
    if (value === undefined || value === null || value === '') return 0;
    const number = Number(value);
    if (!Number.isInteger(number) || number < 0 || number > 3000) {
      if (strict) throw Error(`Invalid placement ${label}`);
      return 0;
    }
    return number;
  };
  return {
    width: read(source.width, 'width'),
    height: read(source.height, 'height')
  };
}

function normalizePlacementEntry(raw, placement, fallbackEnabled, { strict = false } = {}) {
  const source = isObject(raw) ? raw : {};
  let providers;
  if (Array.isArray(source.providers)) {
    providers = source.providers.map(entry => normalizeProviderEntry(entry, { strict })).filter(Boolean);
  } else if (has(source, 'providers')) {
    if (strict) throw Error('Invalid provider chain');
    providers = defaultChain();
  } else {
    providers = defaultChain();
  }
  if (!providers.length) providers = defaultChain().map(entry => ({ ...entry, devices: normalizeDevices(null) }));
  return {
    enabled: bool(source.enabled, fallbackEnabled),
    providers,
    devices: normalizeDevices(source.devices),
    dimensions: normalizeDimensions(source.dimensions, { strict }),
    schedule: normalizeSchedule(source.schedule, { strict }),
    frequency: normalizeFrequency(source.frequency)
  };
}

function normalizeLegacyBase(raw) {
  const source = isObject(raw) ? raw : {};
  const enabled = bool(source.enabled, false);
  const interval = PDF_INTERVALS.includes(Number(source.pdfInterval)) ? Number(source.pdfInterval) : 5;
  const provided = isObject(source.placements) ? source.placements : {};
  const placements = Object.fromEntries(PLACEMENTS.map(placement => [
    placement,
    typeof provided[placement] === 'boolean'
      ? provided[placement]
      : (!placement.startsWith('current_affairs_') && !BOOK_PLACEMENTS.includes(placement))
  ]));
  return { enabled, pdfInterval: interval, placements };
}

function normalizeAllowedHosts(raw, { strict = false } = {}) {
  if (raw === undefined) return ['bauval.org'];
  if (!Array.isArray(raw)) {
    if (strict) throw Error('Invalid Adsterra script hosts');
    return ['bauval.org'];
  }
  const hosts = [];
  for (const entry of raw.slice(0, 50)) {
    const host = safeHost(entry);
    if (!host) {
      if (strict) throw Error('Invalid Adsterra script host');
      continue;
    }
    if (!hosts.includes(host)) hosts.push(host);
  }
  return hosts;
}

export function normalizeConfig(raw, { strict = false } = {}) {
  if (!isV2Config(raw)) {
    if (strict) {
      if (!isObject(raw) || typeof raw.enabled !== 'boolean' || !PDF_INTERVALS.includes(Number(raw.pdfInterval)) || !isObject(raw.placements)) {
        throw Error('Invalid configuration');
      }
      const exact = Object.keys(raw.placements);
      if (exact.length !== PLACEMENTS.length || !PLACEMENTS.every(placement => typeof raw.placements[placement] === 'boolean')) {
        throw Error('Invalid configuration');
      }
      return {
        enabled: raw.enabled,
        pdfInterval: Number(raw.pdfInterval),
        placements: Object.fromEntries(PLACEMENTS.map(placement => [placement, raw.placements[placement]]))
      };
    }
    const base = normalizeLegacyBase(raw);
    // Reading a legacy document through the V2 engine is equivalent to the old
    // Google-only flow. We do not persist the V2 envelope until an admin saves.
    const unifiedPlacements = Object.fromEntries(PLACEMENTS.map(placement => [placement,
      normalizePlacementEntry({ enabled: base.placements[placement], providers: defaultChain() }, placement, base.placements[placement])
    ]));
    const units = normalizeAdsterraUnits(undefined);
    return {
      schemaVersion: V2_SCHEMA_VERSION,
      legacy: true,
      enabled: base.enabled,
      pdfInterval: base.pdfInterval,
      placements: base.placements,
      killSwitch: false,
      previewMode: false,
      deviceProfiles: cloneDefaultDeviceProfiles(),
      providers: {
        google: { enabled: true, networkCode: NETWORK_CODE },
        adsterra: {
          enabled: false,
          publisherId: '',
          domain: '',
          units,
          allowedScriptHosts: ['bauval.org'],
          apiTokenConfigured: false,
          apiTokenSource: null
        },
        personal: { enabled: true }
      },
      unifiedPlacements,
      creatives: [],
      campaigns: [],
      subscriptionRules: defaultSubscriptionRules(),
      settings: { providerTimeoutMs: 8000 }
    };
  }

  if (strict && !isObject(raw)) throw Error('Invalid configuration');
  const base = normalizeLegacyBase(raw);
  const providersSource = isObject(raw.providers) ? raw.providers : {};
  const googleSource = isObject(providersSource.google) ? providersSource.google : {};
  const adsterraSource = isObject(providersSource.adsterra) ? providersSource.adsterra : {};
  const personalSource = isObject(providersSource.personal) ? providersSource.personal : {};
  if (strict) {
    if (typeof raw.enabled !== 'boolean') throw Error('Invalid configuration');
    if (!PDF_INTERVALS.includes(Number(raw.pdfInterval))) throw Error('Invalid configuration');
    if (raw.killSwitch !== undefined && typeof raw.killSwitch !== 'boolean') throw Error('Invalid kill switch');
    if (raw.previewMode !== undefined && typeof raw.previewMode !== 'boolean') throw Error('Invalid preview mode');
    if (raw.providers !== undefined && !isObject(raw.providers)) throw Error('Invalid providers');
    if (raw.unifiedPlacements !== undefined && !isObject(raw.unifiedPlacements)) throw Error('Invalid unified placements');
  }
  const unifiedSource = isObject(raw.unifiedPlacements) ? raw.unifiedPlacements : {};
  const unifiedPlacements = Object.fromEntries(PLACEMENTS.map(placement => [
    placement,
    normalizePlacementEntry(unifiedSource[placement], placement, base.placements[placement], { strict })
  ]));
  const placements = Object.fromEntries(PLACEMENTS.map(placement => [placement, unifiedPlacements[placement].enabled]));
  const networkCode = /^\d{8,24}$/.test(text(googleSource.networkCode, 24)) ? text(googleSource.networkCode, 24) : NETWORK_CODE;
  const adsterra = {
    enabled: bool(adsterraSource.enabled, false),
    publisherId: text(adsterraSource.publisherId, 64).replace(/[^0-9A-Za-z_-]/g, ''),
    domain: text(adsterraSource.domain, 255).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''),
    units: normalizeAdsterraUnits(adsterraSource.units, { strict }),
    allowedScriptHosts: normalizeAllowedHosts(adsterraSource.allowedScriptHosts, { strict }),
    apiTokenConfigured: bool(adsterraSource.apiTokenConfigured, false),
    apiTokenSource: ['env', 'stored'].includes(adsterraSource.apiTokenSource) ? adsterraSource.apiTokenSource : null
  };
  const settingsSource = isObject(raw.settings) ? raw.settings : {};
  const normalized = {
    schemaVersion: V2_SCHEMA_VERSION,
    enabled: base.enabled,
    pdfInterval: base.pdfInterval,
    placements,
    killSwitch: bool(raw.killSwitch, false),
    previewMode: bool(raw.previewMode, false),
    deviceProfiles: normalizeDeviceProfiles(raw.deviceProfiles, { strict }),
    providers: {
      google: { enabled: bool(googleSource.enabled, true), networkCode },
      adsterra,
      personal: { enabled: bool(personalSource.enabled, true) }
    },
    unifiedPlacements,
    creatives: normalizeCreations(raw.creatives, { strict }),
    campaigns: normalizeCampaigns(raw.campaigns, { strict }),
    subscriptionRules: normalizeSubscriptionRules(raw.subscriptionRules),
    settings: { providerTimeoutMs: integer(settingsSource.providerTimeoutMs, 1000, 15000, 8000) }
  };
  if (text(raw.updatedAt, 40)) normalized.updatedAt = isoOrNull(raw.updatedAt);
  if (text(raw.updatedBy, 120)) normalized.updatedBy = text(raw.updatedBy, 120);
  if (Number.isInteger(raw.version) && raw.version > 0) normalized.version = raw.version;
  return normalized;
}

export function defaultV2Config() {
  return normalizeConfig({ ...DEFAULT_CONFIG, schemaVersion: V2_SCHEMA_VERSION });
}

/** Removes credential fields from any config-shaped value (defense in depth). */
export function stripSecrets(value) {
  if (Array.isArray(value)) return value.map(stripSecrets);
  if (!isObject(value)) return value;
  const clean = {};
  for (const [key, item] of Object.entries(value)) {
    if (key === 'apiTokenConfigured' || key === 'apiTokenSource') {
      clean[key] = item;
      continue;
    }
    if (/^(apiToken|apiKey|apiSecret|secret|secrets|password|token)$/i.test(key)) continue;
    clean[key] = stripSecrets(item);
  }
  return clean;
}

export function publicConfig(raw, { apiTokenConfigured = false, apiTokenSource = null } = {}) {
  const normalized = normalizeConfig(raw);
  const safe = stripSecrets(normalized);
  safe.providers.adsterra.apiTokenConfigured = Boolean(apiTokenConfigured || safe.providers.adsterra.apiTokenConfigured);
  safe.providers.adsterra.apiTokenSource = apiTokenConfigured
    ? (apiTokenSource || safe.providers.adsterra.apiTokenSource || 'stored')
    : null;
  return safe;
}

export function isPlacementEnabled(config, placement) {
  if (!PLACEMENTS.includes(placement)) return false;
  if (!config?.enabled || config?.killSwitch === true) return false;
  if (config.schemaVersion >= 2 || config.unifiedPlacements) {
    return config.unifiedPlacements?.[placement]?.enabled === true;
  }
  return config.placements?.[placement] === true;
}
