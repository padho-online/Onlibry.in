import { DEFAULT_DEVICE_PROFILES, DEVICE_KEYS } from '../config.js';

// Legacy three-tier helper retained for existing callers/tests.
export const DEVICE_BREAKPOINTS = Object.freeze({ tablet: 768, desktop: 1024 });

export function resolveDeviceType(width) {
  const value = Number(width);
  if (!Number.isFinite(value)) return 'desktop';
  if (value >= DEVICE_BREAKPOINTS.desktop) return 'desktop';
  if (value >= DEVICE_BREAKPOINTS.tablet) return 'tablet';
  return 'mobile';
}

export function resolveOrientation(width, height) {
  const w = Number(width);
  const h = Number(height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return 'landscape';
  return h > w ? 'portrait' : 'landscape';
}

function profileSource(profiles) {
  return profiles && typeof profiles === 'object' ? profiles : DEFAULT_DEVICE_PROFILES;
}

/**
 * Resolves one of the four configurable device profiles using actual viewport
 * width and deterministic inclusive min/max ranges. Disabled profiles still
 * resolve so eligibility can fail closed with `device_profile_disabled`.
 */
export function resolveDeviceProfile(width, height, profiles = DEFAULT_DEVICE_PROFILES) {
  const w = Number(width);
  const h = Number(height);
  const safeWidth = Number.isFinite(w) && w >= 0 ? Math.floor(w) : 0;
  const safeHeight = Number.isFinite(h) && h >= 0 ? Math.floor(h) : 0;
  const orientation = resolveOrientation(safeWidth, safeHeight);
  const source = profileSource(profiles);
  const entries = DEVICE_KEYS
    .map((key, index) => ({ key, index, entry: source[key], fallback: DEFAULT_DEVICE_PROFILES[key] }))
    .filter(item => item.entry && typeof item.entry === 'object');
  const matched = entries
    .map(item => ({
      ...item,
      min: Number.isFinite(Number(item.entry.minWidth)) ? Number(item.entry.minWidth) : item.fallback.minWidth,
      max: item.entry.maxWidth === null || item.entry.maxWidth === undefined
        ? null
        : Number(item.entry.maxWidth)
    }))
    .filter(item => Number.isFinite(item.min) && safeWidth >= item.min
      && (item.max === null ? true : Number.isFinite(item.max) && safeWidth <= item.max))
    .sort((a, b) => a.min - b.min || a.index - b.index)[0];
  return {
    id: matched?.key || null,
    device: matched?.key || null,
    orientation,
    width: safeWidth,
    height: safeHeight,
    profile: matched?.entry || null
  };
}

export function resolveDeviceFromEnvironment(environment = typeof window === 'undefined' ? null : window, profiles) {
  if (!environment) return 'desktop';
  const width = Number(environment.innerWidth || environment.screen?.width);
  const height = Number(environment.innerHeight || environment.screen?.height);
  if (!Number.isFinite(width) || width <= 0) return 'desktop';
  return resolveDeviceProfile(width, height, profiles).id;
}

export function resolveSlotContext({ width, height, pathname = '/', search = '', config } = {}) {
  const resolved = resolveDeviceProfile(width, height, config?.deviceProfiles);
  const route = `${pathname || '/'}${search || ''}`;
  return {
    width: resolved.width,
    height: resolved.height,
    device: resolved.id,
    deviceProfile: resolved.profile,
    orientation: resolved.orientation,
    pathname: pathname || '/',
    search: search || '',
    route,
    key: `${resolved.id || 'unmatched'}|${resolved.orientation}|${resolved.width}x${resolved.height}|${route}`
  };
}

export function createDeviceResolver(getEnvironment = () => (typeof window === 'undefined' ? null : window)) {
  return {
    resolve(environment, profiles) {
      return resolveDeviceFromEnvironment(environment ?? getEnvironment(), profiles);
    },
    width(environment) {
      const env = environment ?? getEnvironment();
      return Number(env?.innerWidth || env?.screen?.width) || 0;
    },
    profile(width, height, profiles) {
      return resolveDeviceProfile(width, height, profiles);
    }
  };
}
