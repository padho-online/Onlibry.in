import {
  PLACEMENTS,
  DEFAULT_CONFIG,
  isV2Config,
  normalizeConfig,
  stripSecrets
} from '../src/adsmanagerx/config.js';

const LEGACY_INTERVALS = [5, 10, 15, 20];

function validateLegacy(value) {
  if (
    !value ||
    typeof value.enabled !== 'boolean' ||
    !LEGACY_INTERVALS.includes(value.pdfInterval) ||
    !value.placements ||
    Object.keys(value.placements).length !== PLACEMENTS.length ||
    !PLACEMENTS.every(placement => typeof value.placements[placement] === 'boolean')
  ) {
    throw Error('Invalid configuration');
  }
  return {
    enabled: value.enabled,
    pdfInterval: value.pdfInterval,
    placements: Object.fromEntries(PLACEMENTS.map(placement => [placement, value.placements[placement]]))
  };
}

/**
 * Validates both the legacy V1.2 document and the additive V2 document.
 * Legacy input keeps returning the exact legacy shape so existing callers and
 * tests remain compatible. V2 input is normalized and stripped of secrets.
 */
export function validateConfig(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw Error('Invalid configuration');
  }
  if (!isV2Config(value)) return validateLegacy(value);
  const normalized = normalizeConfig(value, { strict: true });
  return stripSecrets(normalized);
}

/**
 * Public-safe config for GET responses and admin feedback. A secret-looking
 * field can never pass through even if a malformed document was stored.
 * Server-side token availability is derived from the environment/private doc
 * and can be supplied through `options`.
 */
export function safeConfig(value, options = {}) {
  try {
    if (value && typeof value === 'object' && !Array.isArray(value) && isV2Config(value)) {
      const normalized = validateConfig(value);
      const safe = stripSecrets(normalized);
      if (safe.providers?.adsterra) {
        const hasOverride = Object.prototype.hasOwnProperty.call(options, 'apiTokenConfigured');
        if (hasOverride) {
          safe.providers.adsterra.apiTokenConfigured = options.apiTokenConfigured === true;
          safe.providers.adsterra.apiTokenSource = options.apiTokenConfigured === true
            ? (options.apiTokenSource || safe.providers.adsterra.apiTokenSource || 'stored')
            : null;
        }
      }
      return safe;
    }
    return validateLegacy(value);
  } catch {
    if (
      value &&
      typeof value === 'object' &&
      typeof value.enabled === 'boolean' &&
      LEGACY_INTERVALS.includes(value.pdfInterval) &&
      value.placements &&
      typeof value.placements === 'object'
    ) {
      return {
        enabled: value.enabled,
        pdfInterval: value.pdfInterval,
        placements: Object.fromEntries(
          PLACEMENTS.map(placement => [
            placement,
            typeof value.placements[placement] === 'boolean' ? value.placements[placement] : false
          ])
        )
      };
    }
    return DEFAULT_CONFIG;
  }
}
