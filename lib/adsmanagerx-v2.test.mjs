import assert from 'node:assert/strict';
import {
  DEFAULT_CONFIG,
  defaultV2Config,
  normalizeConfig,
  publicConfig,
  stripSecrets
} from '../src/adsmanagerx/config.js';
import { validateConfig, safeConfig } from './adsmanagerx-config.js';

// Legacy contract remains byte-for-byte structurally identical.
assert.deepEqual(validateConfig(DEFAULT_CONFIG), DEFAULT_CONFIG);
assert.throws(() => validateConfig({ ...DEFAULT_CONFIG, pdfInterval: 3 }));
assert.throws(() => validateConfig({ ...DEFAULT_CONFIG, enabled: 'true' }));
const missingPlacement = { ...DEFAULT_CONFIG, placements: { ...DEFAULT_CONFIG.placements } };
delete missingPlacement.placements.homepage_top;
assert.throws(() => validateConfig(missingPlacement));
assert.equal(safeConfig(null).enabled, false);
assert.equal(safeConfig(missingPlacement).enabled, false);

// V2 validation normalizes, rejects invalid schedules/providers/units, and strips secrets.
const v2 = defaultV2Config();
const validated = validateConfig({
  ...v2,
  enabled: true,
  providers: {
    ...v2.providers,
    adsterra: {
      ...v2.providers.adsterra,
      apiToken: 'must-not-survive',
      units: {
        top: {
          code: `<script>atOptions={'key':'abc','format':'iframe','height':250,'width':300,'params':{}};</script><script src="https://www.highperformanceformat.com/abc/invoke.js"></script>`
        }
      }
    }
  }
});
assert.equal(validated.schemaVersion, 2);
assert.equal(validated.enabled, true);
assert.equal(validated.providers.adsterra.units.top.kind, 'iframe');
assert.equal(JSON.stringify(validated).includes('must-not-survive'), false);
assert.equal(validateConfig(v2).schemaVersion, 2);
assert.throws(() => validateConfig({ ...v2, providers: { ...v2.providers, adsterra: { ...v2.providers.adsterra, units: { bad: { code: 'alert(1)' } } } } }));
assert.throws(() => validateConfig({
  ...v2,
  unifiedPlacements: {
    ...v2.unifiedPlacements,
    homepage_top: { ...v2.unifiedPlacements.homepage_top, providers: [{ provider: 'bogus' }] }
  }
}));
assert.throws(() => validateConfig({
  ...v2,
  unifiedPlacements: {
    ...v2.unifiedPlacements,
    homepage_top: {
      ...v2.unifiedPlacements.homepage_top,
      schedule: { startAt: null, endAt: null, days: [], startHour: null, endHour: null, timezone: 'Not/AZone' }
    }
  }
}));

// Secret redaction is defense-in-depth for any config-shaped value.
const dirty = {
  providers: {
    adsterra: {
      apiToken: 'secret-token',
      apiKey: 'secret-key',
      apiTokenConfigured: true,
      apiTokenSource: 'stored'
    }
  },
  secrets: { password: 'x' }
};
const clean = stripSecrets(dirty);
assert.equal(JSON.stringify(clean).includes('secret-token'), false);
assert.equal(JSON.stringify(clean).includes('secret-key'), false);
assert.equal(JSON.stringify(clean).includes('"x"'), false);
assert.equal(clean.providers.adsterra.apiTokenConfigured, true);
const safeV2 = safeConfig({
  ...v2,
  enabled: true,
  providers: {
    ...v2.providers,
    adsterra: {
      ...v2.providers.adsterra,
      apiToken: 'hidden',
      apiTokenConfigured: true,
      apiTokenSource: 'stored'
    }
  }
}, { apiTokenConfigured: false, apiTokenSource: null });
assert.equal(safeV2.providers.adsterra.apiTokenConfigured, false);
assert.equal(safeV2.providers.adsterra.apiTokenSource, null);
assert.equal(JSON.stringify(safeV2).includes('hidden'), false);
const publicV2 = publicConfig({ ...v2, enabled: true }, { apiTokenConfigured: true, apiTokenSource: 'env' });
assert.equal(publicV2.providers.adsterra.apiTokenConfigured, true);
assert.equal(publicV2.providers.adsterra.apiTokenSource, 'env');
assert.equal(JSON.stringify(normalizeConfig({ ...v2, providers: { ...v2.providers, adsterra: { ...v2.providers.adsterra, apiToken: 'no' } } })).includes('"no"'), false);

// Four device profiles, responsive dimensions and supplied Adsterra inventory.
assert.equal(Object.keys(v2.providers.adsterra.units).length, 8);
assert.equal(v2.providers.adsterra.units.supplied_468x60.verificationStatus, 'pending');
assert.equal(v2.providers.adsterra.units.supplied_468x60.status, 'inactive');
assert.equal(v2.providers.adsterra.units.supplied_native_container.kind, 'native');
assert.equal(v2.deviceProfiles.mobile.maxWidth, 767);
assert.equal(v2.deviceProfiles.tablet.minWidth, 768);
assert.equal(v2.deviceProfiles.laptop.minWidth, 1200);
assert.equal(v2.deviceProfiles.laptop.maxWidth, 1439);
assert.equal(v2.deviceProfiles.desktop.minWidth, 1440);
assert.equal(v2.deviceProfiles.desktop.maxWidth, null);
assert.throws(() => validateConfig({
  ...v2,
  deviceProfiles: {
    ...v2.deviceProfiles,
    mobile: { ...v2.deviceProfiles.mobile, maxWidth: 800 }
  }
}));
assert.throws(() => validateConfig({
  ...v2,
  deviceProfiles: {
    ...v2.deviceProfiles,
    tablet: { ...v2.deviceProfiles.tablet, minWidth: 1000, maxWidth: 900 }
  }
}));
assert.throws(() => validateConfig({
  ...v2,
  deviceProfiles: {
    ...v2.deviceProfiles,
    desktop: { ...v2.deviceProfiles.desktop, minWidth: 'wide' }
  }
}));
assert.throws(() => validateConfig({
  ...v2,
  unifiedPlacements: {
    ...v2.unifiedPlacements,
    homepage_top: {
      ...v2.unifiedPlacements.homepage_top,
      dimensions: { width: -1, height: 250 }
    }
  }
}));
// An unverified unit can never validate as active in a saved config.
const unverifiedUnit = {
  kind: 'iframe',
  key: 'unverifiedkey',
  format: 'iframe',
  width: 300,
  height: 250,
  scriptUrl: 'https://bauval.org/22/unverifiedkey',
  verificationStatus: 'pending',
  status: 'active'
};
assert.throws(() => validateConfig({
  ...v2,
  providers: {
    ...v2.providers,
    adsterra: {
      ...v2.providers.adsterra,
      units: { unverifiedUnit }
    }
  }
}));

console.log('AdsManagerX V2 server config tests passed');
