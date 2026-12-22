// Central Adsterra inventory and unit-registry helpers.
//
// Unit IDs, keys, dimensions and delivery URLs below were supplied for
// Onlibry.in. They are public ad-delivery metadata, not Publisher API
// credentials. Every entry starts inactive/pending verification: an admin must
// match it against the live Adsterra dashboard GET CODE output before it can be
// activated. Raw HTML/JS is never stored or evaluated; only structured loader
// fields are kept.

export const ADSTERRA_DEVICE_KEYS = Object.freeze(['mobile', 'tablet', 'laptop', 'desktop']);
export const ADSTERRA_UNIT_STATUSES = Object.freeze(['active', 'inactive']);
export const ADSTERRA_VERIFICATION_STATUSES = Object.freeze(['pending', 'verified', 'rejected', 'quarantined']);
export const ADSTERRA_SUPPORTED_KINDS = Object.freeze(['iframe', 'native']);
export const ADSTERRA_KNOWN_KINDS = Object.freeze(['iframe', 'native', 'script']);

const devices = (...enabled) => Object.freeze(Object.fromEntries(
  ADSTERRA_DEVICE_KEYS.map(device => [device, enabled.includes(device)])
));
const ALL_DEVICES = devices('mobile', 'tablet', 'laptop', 'desktop');
const BANNER_PLACEMENTS = Object.freeze([
  'homepage_top', 'homepage_middle', 'homepage_bottom',
  'blog_top', 'blog_bottom',
  'current_affairs_top', 'current_affairs_bottom',
  'file_library'
]);
const INLINE_PLACEMENTS = Object.freeze([
  'blog_inline', 'current_affairs_inline', 'pdf_reader_inline', 'file_library'
]);
const CONTENT_PLACEMENTS = Object.freeze([
  'homepage_top', 'homepage_middle', 'homepage_bottom',
  'blog_inline', 'current_affairs_inline', 'file_library', 'pdf_reader_inline'
]);
const SIDEBAR_PLACEMENTS = Object.freeze([
  'homepage_sidebar', 'blog_sidebar', 'blog_listing_sidebar',
  'current_affairs_sidebar', 'current_affairs_listing_sidebar'
]);
const NARROW_SIDEBAR_PLACEMENTS = Object.freeze([
  'homepage_sidebar', 'blog_sidebar', 'blog_listing_sidebar',
  'current_affairs_sidebar', 'current_affairs_listing_sidebar'
]);

function iframeUnit({
  id,
  label,
  key,
  width,
  height,
  scriptUrl,
  deviceMap,
  placements
}) {
  return Object.freeze({
    id,
    label,
    kind: 'iframe',
    format: 'iframe',
    key,
    width,
    height,
    scriptUrl,
    containerId: '',
    scriptConfig: Object.freeze({
      atOptions: Object.freeze({ key, format: 'iframe', width, height, params: Object.freeze({}) }),
      attributes: Object.freeze({ 'data-cfasync': 'false' })
    }),
    status: 'inactive',
    verificationStatus: 'pending',
    source: 'user_supplied',
    verifiedAt: null,
    verifiedBy: null,
    devices: devices(...deviceMap),
    placements: Object.freeze([...placements]),
    allowMultiple: false
  });
}

// Eight valid-looking Adsterra-generated units supplied for registration.
// None is activated automatically because dashboard GET CODE matching is an
// explicit admin verification step.
export const SUPPLIED_ADSTERRA_UNITS = Object.freeze({
  supplied_native_container: Object.freeze({
    id: 'supplied_native_container',
    label: 'Unit A — container-based script',
    kind: 'native',
    format: 'native',
    key: '',
    width: 0,
    height: 0,
    scriptUrl: 'https://bauval.org/21/3fc7294868bacdb64ddd6f42c80fbf0a',
    containerId: 'container-3fc7294868bacdb64ddd6f42c80fbf0a',
    scriptConfig: Object.freeze({
      attributes: Object.freeze({ async: true, fetchpriority: 'high', 'data-cfasync': 'false' })
    }),
    status: 'inactive',
    verificationStatus: 'pending',
    source: 'user_supplied',
    verifiedAt: null,
    verifiedBy: null,
    devices: ALL_DEVICES,
    placements: Object.freeze([...INLINE_PLACEMENTS]),
    allowMultiple: false
  }),
  supplied_script_b: Object.freeze({
    id: 'supplied_script_b',
    label: 'Unit B — script-based unit (format unknown)',
    kind: 'script',
    format: 'script',
    key: '',
    width: 0,
    height: 0,
    scriptUrl: 'https://bauval.org/14/d0628752c39d9a56f7763c00beb8af8a',
    containerId: '',
    scriptConfig: Object.freeze({
      attributes: Object.freeze({ 'data-cfasync': 'false' })
    }),
    status: 'inactive',
    verificationStatus: 'pending',
    source: 'user_supplied',
    verifiedAt: null,
    verifiedBy: null,
    devices: ALL_DEVICES,
    placements: Object.freeze([]),
    allowMultiple: false
  }),
  supplied_468x60: iframeUnit({
    id: 'supplied_468x60',
    label: 'Unit C — 468×60',
    key: 'a21f45479e159ca839134c10ede5c575',
    width: 468,
    height: 60,
    scriptUrl: 'https://bauval.org/22/a21f45479e159ca839134c10ede5c575',
    deviceMap: ['tablet', 'laptop', 'desktop'],
    placements: BANNER_PLACEMENTS
  }),
  supplied_160x300: iframeUnit({
    id: 'supplied_160x300',
    label: 'Unit D — 160×300',
    key: '6d61d03a4db425dceefe8501434fc502',
    width: 160,
    height: 300,
    scriptUrl: 'https://bauval.org/22/6d61d03a4db425dceefe8501434fc502',
    deviceMap: ['tablet', 'laptop', 'desktop'],
    placements: SIDEBAR_PLACEMENTS
  }),
  supplied_320x50: iframeUnit({
    id: 'supplied_320x50',
    label: 'Unit E — 320×50',
    key: '9dd0c3ab55749f6c0f6526c9853eb4ca',
    width: 320,
    height: 50,
    scriptUrl: 'https://bauval.org/22/9dd0c3ab55749f6c0f6526c9853eb4ca',
    deviceMap: ['mobile'],
    placements: BANNER_PLACEMENTS
  }),
  supplied_728x90: iframeUnit({
    id: 'supplied_728x90',
    label: 'Unit F — 728×90',
    key: 'e0ded97900572fba0f39e898afdefe8e',
    width: 728,
    height: 90,
    scriptUrl: 'https://bauval.org/22/e0ded97900572fba0f39e898afdefe8e',
    deviceMap: ['laptop', 'desktop'],
    placements: BANNER_PLACEMENTS
  }),
  supplied_160x600: iframeUnit({
    id: 'supplied_160x600',
    label: 'Unit G — 160×600',
    key: '49038f44acaff56afac8a7923328c64a',
    width: 160,
    height: 600,
    scriptUrl: 'https://bauval.org/22/49038f44acaff56afac8a7923328c64a',
    deviceMap: ['laptop', 'desktop'],
    placements: NARROW_SIDEBAR_PLACEMENTS
  }),
  supplied_300x250: iframeUnit({
    id: 'supplied_300x250',
    label: 'Unit H — 300×250',
    key: '7d58e46ddacc6bff236d9c9056c7e623',
    width: 300,
    height: 250,
    scriptUrl: 'https://bauval.org/22/7d58e46ddacc6bff236d9c9056c7e623',
    deviceMap: ['tablet', 'laptop', 'desktop'],
    placements: CONTENT_PLACEMENTS
  })
});

// Supplied additional URLs are deliberately quarantined: format, ownership and
// account association are unverified. They have no executable registry entry
// and are never injected into the page. The accompanying key was also supplied
// as an API credential, so it is intentionally omitted from browser-visible
// metadata and must be configured only through the server secret channel.
export const QUARANTINED_ADSTERRA_ENTRIES = Object.freeze([
  Object.freeze({
    id: 'quarantined_araplhn',
    url: 'https://araplhn.org/4/e4de657c14100c0934b68ec00f6c0b46',
    verificationStatus: 'quarantined',
    reason: 'Unverified additional URL; format and Onlibry account ownership not confirmed'
  }),
  Object.freeze({
    id: 'quarantined_abscloud',
    url: 'https://abscloud.org/1/c1acfcb51a0b8bdd395f89a1371c8a5a',
    verificationStatus: 'quarantined',
    reason: 'Unverified additional URL; format and Onlibry account ownership not confirmed'
  })
]);

function cloneValue(value) {
  if (Array.isArray(value)) return value.map(cloneValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cloneValue(item)]));
  }
  return value;
}

/** Returns fresh copies of the initial supplied inventory. */
export function createSuppliedAdsterraUnits() {
  const entries = {};
  for (const [id, unit] of Object.entries(SUPPLIED_ADSTERRA_UNITS)) {
    entries[id] = cloneValue({ ...unit, id });
  }
  return entries;
}

export function isAdsterraUnitDeliverable(unit) {
  return Boolean(
    unit &&
    unit.verificationStatus === 'verified' &&
    unit.status === 'active' &&
    ADSTERRA_SUPPORTED_KINDS.includes(unit.kind) &&
    typeof unit.scriptUrl === 'string' && unit.scriptUrl
  );
}

export function adsterraUnitScriptHost(unitOrUrl) {
  try {
    const raw = typeof unitOrUrl === 'string' ? unitOrUrl : unitOrUrl?.scriptUrl;
    if (!raw || typeof raw !== 'string') return '';
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/** Extracts the normalized comparable identity of a parsed or stored unit. */
export function adsterraUnitSignature(unit) {
  if (!unit || typeof unit !== 'object') return null;
  const kind = typeof unit.kind === 'string' ? unit.kind : '';
  const scriptUrl = typeof unit.scriptUrl === 'string' ? unit.scriptUrl : '';
  if (!kind || !scriptUrl) return null;
  return {
    kind,
    scriptUrl,
    key: typeof unit.key === 'string' ? unit.key : '',
    width: Number.isInteger(Number(unit.width)) ? Number(unit.width) : 0,
    height: Number.isInteger(Number(unit.height)) ? Number(unit.height) : 0,
    containerId: typeof unit.containerId === 'string' ? unit.containerId : ''
  };
}

/** True only when the pasted dashboard code parses to the exact stored unit. */
export function adsterraCodeMatchesUnit(parsed, unit) {
  if (!parsed || !unit) return false;
  const a = adsterraUnitSignature(parsed);
  const b = adsterraUnitSignature(unit);
  if (!a || !b) return false;
  if (a.kind !== b.kind || a.scriptUrl !== b.scriptUrl) return false;
  if (a.kind === 'iframe') {
    return a.key === b.key && a.width === b.width && a.height === b.height;
  }
  if (a.kind === 'native') {
    return Boolean(a.containerId) && a.containerId === b.containerId;
  }
  return false;
}
