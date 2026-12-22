import assert from 'node:assert/strict';
import {
  DEFAULT_CONFIG,
  defaultV2Config,
  normalizeConfig,
  parseAdsterraCode,
  validateDeviceProfiles
} from '../config.js';
import { getPlacementMeta, listPageGroups } from './placementRegistry.js';
import { evaluateEligibility, evaluateSubscriptionPolicy } from './eligibilityEngine.js';
import { scheduleAllows } from './schedule.js';
import {
  resolveDeviceProfile,
  resolveDeviceType,
  resolveOrientation,
  resolveSlotContext
} from './deviceResolver.js';
import { selectCandidates, selectCompatibleAdsterraUnits } from './adSelector.js';
import { createSlotLifecycle, resetSharedFrequencyEngine } from './providerRegistry.js';
import { createFrequencyEngine, mergeFrequency } from './frequencyEngine.js';
import { renderWithFallback } from './fallbackEngine.js';
import { adsterraAdapter, adsterraHostMatches } from '../providers/adsterraAdapter.js';
import {
  QUARANTINED_ADSTERRA_ENTRIES,
  adsterraCodeMatchesUnit,
  createSuppliedAdsterraUnits,
  isAdsterraUnitDeliverable
} from '../providers/adsterraRegistry.js';
import {
  claimAdsterraUnit,
  createAdsterraScriptElement,
  isAdsterraUnitClaimed,
  releaseAdsterraUnit,
  resetAdsterraLoaderForTests
} from '../providers/adsterraLoader.js';

const bannerCode = `<script type="text/javascript">
  atOptions = {
    'key' : 'abcdef1234567890',
    'format' : 'iframe',
    'height' : 250,
    'width' : 300,
    'params' : {}
  };
</script>
<script type="text/javascript" src="//www.highperformanceformat.com/abcdef1234567890/invoke.js"></script>`;
const nativeCode = `<script async="async" data-cfasync="false" src="//pl12345.profitabledisplaynetwork.com/abc123/invoke.js"></script>
<div id="container-abc123"></div>`;

function makeStorage() {
  const entries = new Map();
  return {
    getItem: key => entries.has(key) ? entries.get(key) : null,
    setItem: (key, value) => entries.set(key, String(value)),
    removeItem: key => entries.delete(key)
  };
}

function makeV2Config() {
  const base = defaultV2Config();
  return normalizeConfig({
    ...base,
    schemaVersion: 2,
    enabled: true,
    providers: {
      ...base.providers,
      adsterra: {
        ...base.providers.adsterra,
        enabled: true,
        publisherId: '123456',
        domain: 'onlibry.in',
        allowedScriptHosts: ['www.highperformanceformat.com'],
        units: {
          top: {
            kind: 'iframe',
            key: 'topkey',
            format: 'iframe',
            width: 300,
            height: 250,
            scriptUrl: 'https://www.highperformanceformat.com/topkey/invoke.js',
            verificationStatus: 'verified',
            status: 'active',
            verifiedAt: '2026-12-21T00:00:00.000Z',
            verifiedBy: 'test',
            devices: { mobile: true, tablet: true, laptop: true, desktop: true },
            placements: ['homepage_top']
          }
        }
      },
      personal: { enabled: true }
    },
    unifiedPlacements: {
      ...base.unifiedPlacements,
      homepage_top: {
        ...base.unifiedPlacements.homepage_top,
        enabled: true,
        providers: [
          { provider: 'adsterra', unitId: 'top' },
          { provider: 'personal' }
        ],
        devices: { desktop: true, tablet: true, mobile: true },
        schedule: { startAt: null, endAt: null, days: [], startHour: null, endHour: null, timezone: 'UTC' },
        frequency: { maxPerPage: 0, minIntervalSeconds: 0, cooldownMinutes: 0 }
      }
    },
    campaigns: [{
      id: 'c1',
      name: 'Fallback campaign',
      enabled: true,
      placements: ['homepage_top'],
      creativeIds: ['cr1']
    }],
    creatives: [{
      id: 'cr1',
      name: 'Creative one',
      enabled: true,
      imageUrl: 'https://static.onlibry.in/ad.png',
      targetUrl: 'https://onlibry.in/offers',
      width: 300,
      height: 250
    }]
  });
}

// Legacy documents normalize into the V2 engine while preserving legacy fields.
const legacy = normalizeConfig(DEFAULT_CONFIG);
assert.equal(legacy.schemaVersion, 2);
assert.equal(legacy.enabled, false);
assert.deepEqual(legacy.placements, DEFAULT_CONFIG.placements);
assert.equal(legacy.unifiedPlacements.homepage_top.providers[0].provider, 'google');
assert.equal(legacy.unifiedPlacements.current_affairs_top.enabled, false);

// Adsterra code parser accepts the real banner/native snippets only.
const parsedBanner = parseAdsterraCode(bannerCode);
assert.equal(parsedBanner.kind, 'iframe');
assert.equal(parsedBanner.key, 'abcdef1234567890');
assert.equal(parsedBanner.width, 300);
assert.equal(parsedBanner.height, 250);
assert.equal(parsedBanner.scriptUrl, 'https://www.highperformanceformat.com/abcdef1234567890/invoke.js');
const parsedNative = parseAdsterraCode(nativeCode);
assert.equal(parsedNative.kind, 'native');
assert.equal(parsedNative.containerId, 'container-abc123');
assert.equal(parsedNative.scriptUrl, 'https://pl12345.profitabledisplaynetwork.com/abc123/invoke.js');
assert.equal(parseAdsterraCode('<script src="http://example.com/invoke.js"></script>'), null);
assert.equal(parseAdsterraCode('<script src="https://localhost/invoke.js"></script>'), null);
assert.equal(parseAdsterraCode('alert(1)'), null);
assert.equal(adsterraHostMatches('onlibry.in', 'onlibry.in'), true);
assert.equal(adsterraHostMatches('www.onlibry.in', 'onlibry.in'), true);
assert.equal(adsterraHostMatches('evil.example', 'onlibry.in'), false);

// Eligibility fails closed and reports every protection reason.
const config = makeV2Config();
const okContext = { loading: false, device: 'desktop', now: Date.parse('2026-12-21T12:00:00Z') };
assert.equal(evaluateEligibility(config, 'homepage_top', okContext).eligible, true);
for (const reason of ['loading', 'isSubscribed', 'isPaid', 'isPurchased', 'isPreview', 'isExamActive', 'blocked']) {
  const context = reason === 'loading'
    ? { ...okContext, loading: true }
    : { ...okContext, [reason]: true };
  const result = evaluateEligibility(config, 'homepage_top', context);
  assert.equal(result.eligible, false, reason);
  assert.ok(result.reasons.length > 0, reason);
}
assert.equal(evaluateEligibility(config, 'homepage_top', { ...okContext, loading: undefined }).eligible, false);
assert.equal(evaluateEligibility({ ...config, killSwitch: true }, 'homepage_top', okContext).eligible, false);
assert.equal(evaluateEligibility({ ...config, enabled: false }, 'homepage_top', okContext).eligible, false);
assert.equal(evaluateEligibility(config, 'books_catalog', okContext).eligible, false);
assert.equal(evaluateEligibility(config, 'unknown_placement', okContext).eligible, false);
const mobileOnly = normalizeConfig({
  ...config,
  unifiedPlacements: {
    ...config.unifiedPlacements,
    homepage_top: {
      ...config.unifiedPlacements.homepage_top,
      devices: { desktop: false, tablet: false, mobile: true }
    }
  }
});
assert.equal(evaluateEligibility(mobileOnly, 'homepage_top', { ...okContext, device: 'desktop' }).eligible, false);
assert.equal(evaluateEligibility(mobileOnly, 'homepage_top', { ...okContext, device: 'mobile' }).eligible, true);
const mondayOnly = normalizeConfig({
  ...config,
  unifiedPlacements: {
    ...config.unifiedPlacements,
    homepage_top: {
      ...config.unifiedPlacements.homepage_top,
      schedule: { startAt: null, endAt: null, days: [1], startHour: null, endHour: null, timezone: 'UTC' }
    }
  }
});
assert.equal(evaluateEligibility(mondayOnly, 'homepage_top', { ...okContext, now: Date.parse('2026-12-21T12:00:00Z') }).eligible, true);
assert.equal(evaluateEligibility(mondayOnly, 'homepage_top', { ...okContext, now: Date.parse('2026-12-20T12:00:00Z') }).eligible, false);
const windowed = normalizeConfig({
  ...config,
  unifiedPlacements: {
    ...config.unifiedPlacements,
    homepage_top: {
      ...config.unifiedPlacements.homepage_top,
      schedule: {
        startAt: '2026-12-21T00:00:00Z',
        endAt: '2026-12-21T23:59:59Z',
        days: [],
        startHour: null,
        endHour: null,
        timezone: 'UTC'
      }
    }
  }
});
assert.equal(evaluateEligibility(windowed, 'homepage_top', { ...okContext, now: Date.parse('2026-12-20T12:00:00Z') }).eligible, false);
assert.equal(evaluateEligibility(windowed, 'homepage_top', { ...okContext, now: Date.parse('2026-12-22T12:00:00Z') }).eligible, false);

// Schedule hours support overnight windows and weekdays/timezones.
const overnight = { startHour: 22, endHour: 6, timezone: 'UTC' };
assert.equal(scheduleAllows(overnight, Date.parse('2026-12-21T23:00:00Z')), true);
assert.equal(scheduleAllows(overnight, Date.parse('2026-12-21T03:00:00Z')), true);
assert.equal(scheduleAllows(overnight, Date.parse('2026-12-21T12:00:00Z')), false);
assert.equal(scheduleAllows(overnight, Date.parse('2026-12-21T06:00:00Z')), false);
assert.equal(scheduleAllows({ timezone: 'UTC' }, Date.now()), true);

// Device breakpoints.
assert.equal(resolveDeviceType(320), 'mobile');
assert.equal(resolveDeviceType(768), 'tablet');
assert.equal(resolveDeviceType(1024), 'desktop');
assert.equal(resolveDeviceType(Number.NaN), 'desktop');

// Candidate selection keeps provider order and adds personal fallback creatives.
const frequency = createFrequencyEngine({ storage: makeStorage(), pathname: '/test' });
const candidates = selectCandidates({ rawConfig: config, placement: 'homepage_top', context: okContext, frequency });
assert.deepEqual(candidates.map(candidate => candidate.provider), ['adsterra', 'personal']);
assert.equal(candidates[0].unit.key, 'topkey');
assert.equal(candidates[1].creative.id, 'cr1');
const adsterraDisabled = normalizeConfig({
  ...config,
  providers: { ...config.providers, adsterra: { ...config.providers.adsterra, enabled: false } }
});
assert.deepEqual(
  selectCandidates({ rawConfig: adsterraDisabled, placement: 'homepage_top', context: okContext, frequency }).map(c => c.provider),
  ['personal']
);

// Fallback engine cleans up failed attempts, aborts timed-out attempts, and fills later.
let failedCleanup = 0;
let timedOutAborted = false;
const fallbackProviders = {
  first: {
    id: 'first',
    render({ signal }) {
      signal.addEventListener('abort', () => { timedOutAborted = true; });
      return new Promise(() => {});
    }
  },
  second: {
    id: 'second',
    render() {
      return Promise.resolve({ filled: false, reason: 'no_fill', cleanup() { failedCleanup += 1; } });
    }
  },
  third: {
    id: 'third',
    render() {
      return Promise.resolve({ filled: true, cleanup() {}, node: 'ok' });
    }
  }
};
const fallbackResult = await renderWithFallback({
  candidates: [{ provider: 'first' }, { provider: 'second' }, { provider: 'third' }],
  providerFor: id => fallbackProviders[id],
  timeoutMs: 10,
  renderOptions: {}
});
assert.equal(fallbackResult.filled, true);
assert.equal(fallbackResult.candidate.provider, 'third');
assert.equal(failedCleanup, 1);
assert.equal(timedOutAborted, true);
assert.deepEqual(fallbackResult.attempts.map(item => item.reason), ['timeout', 'no_fill', 'filled']);

const emptyFallback = await renderWithFallback({
  candidates: [{ provider: 'second' }],
  providerFor: id => fallbackProviders[id],
  timeoutMs: 10,
  renderOptions: {}
});
assert.equal(emptyFallback.filled, false);
assert.equal(emptyFallback.attempts[0].reason, 'no_fill');

// Lifecycle: no candidates collapses, failure falls back, success records frequency cap.
resetSharedFrequencyEngine();
const noCandidateConfig = normalizeConfig({
  ...config,
  unifiedPlacements: {
    ...config.unifiedPlacements,
    homepage_top: {
      ...config.unifiedPlacements.homepage_top,
      providers: [{ provider: 'adsterra', unitId: 'missing-unit' }]
    }
  }
});
const states = [];
const events = [];
const noFillLifecycle = createSlotLifecycle({
  slotId: 'slot-0',
  placement: 'homepage_top',
  config: noCandidateConfig,
  context: okContext,
  frequency: createFrequencyEngine({ storage: makeStorage(), pathname: '/test' }),
  providerFor: () => null,
  onState: state => states.push(state),
  onEvent: (type, data) => events.push([type, data])
});
const noFillResult = await noFillLifecycle.run({});
assert.equal(noFillResult.filled, false);
assert.equal(noFillResult.reason, 'no_candidates');
assert.equal(states.at(-1), 'empty');
assert.equal(events.at(-1)[0], 'ad_no_fill');

const fillEvents = [];
let personalCleanup = 0;
const personalStorage = makeStorage();
const personalConfig = normalizeConfig({
  ...config,
  providers: { ...config.providers, adsterra: { ...config.providers.adsterra, enabled: false } },
  unifiedPlacements: {
    ...config.unifiedPlacements,
    homepage_top: {
      ...config.unifiedPlacements.homepage_top,
      providers: [{ provider: 'personal' }],
      frequency: { maxPerPage: 1, minIntervalSeconds: 0, cooldownMinutes: 0 }
    }
  }
});
const personalFrequency = createFrequencyEngine({ storage: personalStorage, pathname: '/test' });
const personalLifecycle = createSlotLifecycle({
  slotId: 'slot-1',
  placement: 'homepage_top',
  config: personalConfig,
  context: okContext,
  frequency: personalFrequency,
  providerFor: provider => {
    assert.equal(provider, 'personal');
    return {
      id: 'personal',
      async render() {
        return {
          filled: true,
          cleanup() { personalCleanup += 1; }
        };
      }
    };
  },
  onState: () => {},
  onEvent: (type, data) => fillEvents.push([type, data])
});
const filled = await personalLifecycle.run({});
assert.equal(filled.filled, true);
assert.equal(fillEvents.some(([type]) => type === 'ad_impression'), true);
const capped = await createSlotLifecycle({
  slotId: 'slot-2',
  placement: 'homepage_top',
  config: personalConfig,
  context: okContext,
  frequency: personalFrequency,
  providerFor: () => ({ id: 'personal', render: async () => ({ filled: true }) })
}).run({});
assert.equal(capped.filled, false);
assert.equal(capped.reason, 'frequency_cap');
personalLifecycle.destroy();
assert.equal(personalCleanup, 1);

const frequencyTests = createFrequencyEngine({
  storage: makeStorage(),
  pathname: '/same',
  now: () => 1_000_000
});
assert.equal(frequencyTests.canServe('x', { maxPerPage: 2, minIntervalSeconds: 0, cooldownMinutes: 0 }), true);
frequencyTests.recordImpression('x');
frequencyTests.recordImpression('x');
assert.equal(frequencyTests.canServe('x', { maxPerPage: 2, minIntervalSeconds: 0, cooldownMinutes: 0 }), false);
assert.equal(frequencyTests.canServe('x', { maxPerPage: 0, minIntervalSeconds: 10, cooldownMinutes: 0 }), false);
assert.equal(frequencyTests.canServe('x', { maxPerPage: 0, minIntervalSeconds: 0, cooldownMinutes: 0 }), true);

// ---------------------------------------------------------------------------
// Centralized Adsterra inventory, verification, loader and responsive sizing.
// ---------------------------------------------------------------------------
const supplied = createSuppliedAdsterraUnits();
assert.equal(Object.keys(supplied).length, 8);
assert.equal(Object.values(supplied).every(unit => unit.verificationStatus === 'pending'), true);
assert.equal(Object.values(supplied).every(unit => unit.status === 'inactive'), true);
assert.equal(Object.values(supplied).every(unit => isAdsterraUnitDeliverable(unit) === false), true);
assert.equal(supplied.supplied_468x60.width, 468);
assert.equal(supplied.supplied_468x60.height, 60);
assert.equal(supplied.supplied_160x600.width, 160);
assert.equal(supplied.supplied_native_container.kind, 'native');
assert.equal(supplied.supplied_native_container.containerId, 'container-3fc7294868bacdb64ddd6f42c80fbf0a');
assert.equal(supplied.supplied_script_b.kind, 'script');
assert.equal(QUARANTINED_ADSTERRA_ENTRIES.length, 2);
assert.equal(QUARANTINED_ADSTERRA_ENTRIES.every(entry => entry.verificationStatus === 'quarantined'), true);
const defaultInventory = defaultV2Config();
assert.equal(Object.keys(defaultInventory.providers.adsterra.units).length, 8);
assert.equal(Object.values(defaultInventory.providers.adsterra.units).every(unit => unit.verificationStatus === 'pending' && unit.status === 'inactive'), true);
// Even a verified "script" format unit is unsupported and never deliverable.
const scriptUnit = { ...supplied.supplied_script_b, verificationStatus: 'verified', status: 'active' };
assert.equal(isAdsterraUnitDeliverable(scriptUnit), false);

// Dashboard GET CODE must match URL, kind, key/container and dimensions exactly.
const unitC = supplied.supplied_468x60;
const unitCCode = `<script type="text/javascript">atOptions = {
  'key' : '${unitC.key}', 'format' : 'iframe', 'height' : ${unitC.height}, 'width' : ${unitC.width}, 'params' : {}
};</script><script type="text/javascript" src="${unitC.scriptUrl}"></script>`;
const parsedUnitCCode = parseAdsterraCode(unitCCode);
assert.equal(adsterraCodeMatchesUnit(parsedUnitCCode, unitC), true);
assert.equal(adsterraCodeMatchesUnit(parseAdsterraCode(unitCCode.replace('468', '470')), unitC), false);
assert.equal(adsterraCodeMatchesUnit(parsedUnitCCode, supplied.supplied_300x250), false);
const nativeUnit = supplied.supplied_native_container;
const nativeUnitCode = `<script async="async" data-cfasync="false" src="${nativeUnit.scriptUrl}"></script><div id="${nativeUnit.containerId}"></div>`;
assert.equal(adsterraCodeMatchesUnit(parseAdsterraCode(nativeUnitCode), nativeUnit), true);

function makeActiveUnit(id, width, height, overrides = {}) {
  return {
    kind: 'iframe',
    format: 'iframe',
    key: id,
    width,
    height,
    scriptUrl: `https://ads.example.com/${id}/invoke.js`,
    verificationStatus: 'verified',
    status: 'active',
    verifiedAt: '2026-12-21T00:00:00.000Z',
    verifiedBy: 'test',
    devices: { mobile: true, tablet: true, laptop: true, desktop: true },
    placements: ['homepage_top'],
    ...overrides
  };
}

// Unverified units cannot be activated; strict validation rejects the attempt.
const pendingActiveRaw = {
  ...config,
  providers: {
    ...config.providers,
    adsterra: {
      ...config.providers.adsterra,
      units: {
        pending: {
          ...makeActiveUnit('pending', 300, 250, { verificationStatus: 'pending' })
        }
      }
    }
  }
};
assert.equal(normalizeConfig(pendingActiveRaw).providers.adsterra.units.pending.status, 'inactive');
assert.throws(() => normalizeConfig(pendingActiveRaw, { strict: true }));

// Four independent device profiles with inclusive boundaries and orientation.
const profiles = defaultV2Config().deviceProfiles;
assert.equal(resolveDeviceProfile(0, 800, profiles).id, 'mobile');
assert.equal(resolveDeviceProfile(767, 900, profiles).id, 'mobile');
assert.equal(resolveDeviceProfile(768, 1024, profiles).id, 'tablet');
assert.equal(resolveDeviceProfile(768, 1024, profiles).orientation, 'portrait');
assert.equal(resolveDeviceProfile(1024, 768, profiles).id, 'tablet');
assert.equal(resolveDeviceProfile(1024, 768, profiles).orientation, 'landscape');
assert.equal(resolveDeviceProfile(1199, 800, profiles).id, 'tablet');
assert.equal(resolveDeviceProfile(1200, 800, profiles).id, 'laptop');
assert.equal(resolveDeviceProfile(1439, 800, profiles).id, 'laptop');
assert.equal(resolveDeviceProfile(1440, 900, profiles).id, 'desktop');
assert.equal(resolveDeviceProfile(5000, 900, profiles).id, 'desktop');
assert.equal(resolveOrientation(768, 1024), 'portrait');
assert.equal(resolveOrientation(1024, 768), 'landscape');
assert.deepEqual(validateDeviceProfiles(profiles), []);
const overlappingProfiles = {
  ...profiles,
  mobile: { ...profiles.mobile, maxWidth: 800 }
};
assert.ok(validateDeviceProfiles(overlappingProfiles).some(error => /overlap/i.test(error)));
assert.throws(() => normalizeConfig({ ...defaultV2Config(), deviceProfiles: overlappingProfiles }, { strict: true }));
const invertedProfiles = {
  ...profiles,
  tablet: { ...profiles.tablet, minWidth: 1000, maxWidth: 900 }
};
assert.ok(validateDeviceProfiles(invertedProfiles).some(error => /maximum/i.test(error)));

// Device profile disablement, schedules and viewport/orientation changes.
const disabledDesktop = normalizeConfig({
  ...config,
  deviceProfiles: {
    ...config.deviceProfiles,
    desktop: { ...config.deviceProfiles.desktop, enabled: false }
  }
});
const disabledResult = evaluateEligibility(disabledDesktop, 'homepage_top', okContext);
assert.equal(disabledResult.eligible, false);
assert.ok(disabledResult.reasons.includes('device_profile_disabled'));
const scheduledDesktop = normalizeConfig({
  ...config,
  deviceProfiles: {
    ...config.deviceProfiles,
    desktop: {
      ...config.deviceProfiles.desktop,
      schedule: { startAt: null, endAt: null, days: [1], startHour: null, endHour: null, timezone: 'UTC' }
    }
  }
});
const sunday = Date.parse('2026-12-20T12:00:00Z');
const monday = Date.parse('2026-12-21T12:00:00Z');
assert.equal(evaluateEligibility(scheduledDesktop, 'homepage_top', { ...okContext, now: sunday }).eligible, false);
assert.equal(evaluateEligibility(scheduledDesktop, 'homepage_top', { ...okContext, now: monday }).eligible, true);
// Stricter frequency caps win: lowest non-zero maxPerPage, highest interval/cooldown.
assert.deepEqual(
  mergeFrequency(
    { maxPerPage: 3, minIntervalSeconds: 10, cooldownMinutes: 2 },
    { maxPerPage: 1, minIntervalSeconds: 30, cooldownMinutes: 0 }
  ),
  { maxPerPage: 1, minIntervalSeconds: 30, cooldownMinutes: 2 }
);

// Resolver keys react to SPA route, query, orientation and viewport changes.
const routeBase = resolveSlotContext({ width: 768, height: 1024, pathname: '/blog/a', search: '?x=1', config });
const routeLandscape = resolveSlotContext({ width: 1024, height: 768, pathname: '/blog/a', search: '?x=1', config });
const routeNext = resolveSlotContext({ width: 768, height: 1024, pathname: '/blog/b', search: '?x=1', config });
const searchNext = resolveSlotContext({ width: 768, height: 1024, pathname: '/blog/a', search: '?x=2', config });
assert.equal(routeBase.device, 'tablet');
assert.equal(routeBase.orientation, 'portrait');
assert.equal(routeLandscape.orientation, 'landscape');
assert.notEqual(routeBase.key, routeLandscape.key);
assert.notEqual(routeBase.key, routeNext.key);
assert.notEqual(routeBase.key, searchNext.key);

// Central registry auto-selection uses measured container width and placement limits.
const autoConfig = normalizeConfig({
  ...defaultV2Config(),
  enabled: true,
  providers: {
    ...defaultV2Config().providers,
    google: { enabled: false, networkCode: '12345678' },
    personal: { enabled: false },
    adsterra: {
      enabled: true,
      publisherId: '123456',
      domain: 'onlibry.in',
      allowedScriptHosts: ['ads.example.com'],
      units: {
        u300: makeActiveUnit('u300', 300, 250),
        u320: makeActiveUnit('u320', 320, 50),
        u728: makeActiveUnit('u728', 728, 90, { devices: { mobile: false, tablet: false, laptop: false, desktop: true } }),
        mobileOnly: makeActiveUnit('mobileOnly', 350, 50, {
          devices: { mobile: true, tablet: false, laptop: false, desktop: false },
          placements: ['homepage_middle']
        })
      }
    }
  },
  unifiedPlacements: {
    ...defaultV2Config().unifiedPlacements,
    homepage_top: {
      ...defaultV2Config().unifiedPlacements.homepage_top,
      enabled: true,
      providers: [{ provider: 'adsterra', unitId: 'auto' }],
      devices: { mobile: true, tablet: true, laptop: true, desktop: true },
      dimensions: { width: 0, height: 0 },
      schedule: { startAt: null, endAt: null, days: [], startHour: null, endHour: null, timezone: 'UTC' },
      frequency: { maxPerPage: 0, minIntervalSeconds: 0, cooldownMinutes: 0 }
    }
  }
});
const autoContext = { loading: false, device: 'desktop', now: monday, width: 340, height: 800 };
const autoCandidates = selectCandidates({
  rawConfig: autoConfig,
  placement: 'homepage_top',
  context: autoContext,
  frequency: createFrequencyEngine({ storage: makeStorage(), pathname: '/auto' })
});
assert.deepEqual(autoCandidates.map(candidate => candidate.unitId), ['u320', 'u300']);
const ranked = selectCompatibleAdsterraUnits({
  providerConfig: autoConfig.providers.adsterra,
  placement: 'homepage_top',
  device: 'desktop',
  context: { width: 340 },
  entry: autoConfig.unifiedPlacements.homepage_top
});
assert.equal(ranked[0].unitId, 'u320');
assert.deepEqual(
  selectCandidates({ rawConfig: autoConfig, placement: 'homepage_top', context: { ...autoContext, width: 300 } })
    .map(candidate => candidate.unitId),
  ['u300']
);
assert.deepEqual(
  selectCandidates({ rawConfig: autoConfig, placement: 'homepage_top', context: { ...autoContext, width: 200 } }),
  []
);
assert.deepEqual(
  selectCandidates({ rawConfig: autoConfig, placement: 'homepage_top', context: { ...autoContext, width: 750 } })
    .map(candidate => candidate.unitId),
  ['u728', 'u320', 'u300']
);
// Laptop/tablet exclude the desktop-only 728 unit even when it fits.
assert.equal(
  selectCandidates({ rawConfig: autoConfig, placement: 'homepage_top', context: { ...autoContext, device: 'laptop', width: 750 } })[0].unitId,
  'u320'
);
const heightLimited = normalizeConfig({
  ...autoConfig,
  unifiedPlacements: {
    ...autoConfig.unifiedPlacements,
    homepage_top: {
      ...autoConfig.unifiedPlacements.homepage_top,
      dimensions: { width: 0, height: 100 }
    }
  }
});
assert.deepEqual(
  selectCandidates({ rawConfig: heightLimited, placement: 'homepage_top', context: { ...autoContext, width: 340 } })
    .map(candidate => candidate.unitId),
  ['u320']
);

// One centralized script lease prevents duplicate concurrent injection.
resetAdsterraLoaderForTests();
assert.equal(claimAdsterraUnit('lease-unit'), true);
assert.equal(claimAdsterraUnit('lease-unit'), false);
assert.equal(isAdsterraUnitClaimed('lease-unit'), true);
releaseAdsterraUnit('lease-unit');
assert.equal(isAdsterraUnitClaimed('lease-unit'), false);
assert.equal(claimAdsterraUnit('multi-unit', { allowMultiple: true }), true);
assert.equal(claimAdsterraUnit('multi-unit', { allowMultiple: true }), true);
releaseAdsterraUnit('multi-unit');
assert.equal(isAdsterraUnitClaimed('multi-unit'), true);
releaseAdsterraUnit('multi-unit');
assert.equal(isAdsterraUnitClaimed('multi-unit'), false);
resetAdsterraLoaderForTests();
const createdTags = [];
const fakeDocument = {
  createElement(tagName) {
    const element = { tagName, attrs: {}, async: false, src: '' };
    element.setAttribute = (name, value) => { element.attrs[name] = value; };
    createdTags.push(element);
    return element;
  }
};
const scriptElement = createAdsterraScriptElement(unitC, 'supplied_468x60', fakeDocument);
assert.equal(scriptElement.tagName, 'script');
assert.equal(scriptElement.src, unitC.scriptUrl);
assert.equal(scriptElement.attrs['data-amx-adsterra-unit'], 'supplied_468x60');
assert.equal(scriptElement.attrs['data-cfasync'], 'false');
assert.equal('innerHTML' in scriptElement, false);

// Adapter fails closed on unverified units, host mismatch, overflow and reuse.
const savedWindow = globalThis.window;
const savedDocument = globalThis.document;
try {
  globalThis.window = { location: { hostname: 'onlibry.in' } };
  globalThis.document = { createElement: () => { throw Error('unexpected DOM creation'); } };
  const goodCandidate = { provider: 'adsterra', unitId: 'u300', placement: 'homepage_top' };
  assert.equal(adsterraAdapter.isConfigured(goodCandidate, { config: autoConfig, width: 340 }), true);
  const badDomain = normalizeConfig({
    ...autoConfig,
    providers: { ...autoConfig.providers, adsterra: { ...autoConfig.providers.adsterra, domain: 'evil.example' } }
  });
  assert.equal(adsterraAdapter.isConfigured(goodCandidate, { config: badDomain, width: 340 }), false);
  const previewMode = normalizeConfig({
    ...autoConfig,
    previewMode: true,
    providers: { ...autoConfig.providers, adsterra: { ...autoConfig.providers.adsterra, domain: '' } }
  });
  assert.equal(adsterraAdapter.isConfigured(goodCandidate, { config: previewMode, width: 340 }), true);
  const unknownHost = normalizeConfig({
    ...autoConfig,
    providers: { ...autoConfig.providers, adsterra: { ...autoConfig.providers.adsterra, allowedScriptHosts: ['bauval.org'] } }
  });
  assert.equal(adsterraAdapter.isConfigured(goodCandidate, { config: unknownHost, width: 340 }), false);
  assert.deepEqual(
    await adsterraAdapter.render({ candidate: goodCandidate, container: {}, config: unknownHost, width: 340 }),
    { filled: false, reason: 'script_host_not_allowed' }
  );
  const unverifiedConfig = normalizeConfig({
    ...autoConfig,
    providers: {
      ...autoConfig.providers,
      adsterra: {
        ...autoConfig.providers.adsterra,
        units: { top: makeActiveUnit('top', 300, 250, { verificationStatus: 'pending', status: 'inactive' }) }
      }
    }
  });
  assert.deepEqual(
    await adsterraAdapter.render({ candidate: { provider: 'adsterra', unitId: 'top' }, container: {}, config: unverifiedConfig, width: 340 }),
    { filled: false, reason: 'unit_unverified' }
  );
  const narrowContainer = { parentElement: { clientWidth: 200 }, clientWidth: 200 };
  assert.deepEqual(
    await adsterraAdapter.render({ candidate: goodCandidate, container: narrowContainer, config: autoConfig, width: 200 }),
    { filled: false, reason: 'width_overflow' }
  );
  resetAdsterraLoaderForTests();
  assert.equal(claimAdsterraUnit('u300'), true);
  const wideContainer = { parentElement: { clientWidth: 340 }, clientWidth: 340 };
  try {
    assert.deepEqual(
      await adsterraAdapter.render({ candidate: goodCandidate, container: wideContainer, config: autoConfig, width: 340 }),
      { filled: false, reason: 'unit_in_use' }
    );
  } finally {
    releaseAdsterraUnit('u300');
    resetAdsterraLoaderForTests();
  }
} finally {
  if (savedWindow === undefined) delete globalThis.window;
  else globalThis.window = savedWindow;
  if (savedDocument === undefined) delete globalThis.document;
  else globalThis.document = savedDocument;
}

// PDF/Books defaults and active-exam protection remain fail-closed.
assert.equal(evaluateEligibility(config, 'pdf_reader_inline', okContext).eligible, true);
assert.equal(evaluateEligibility(config, 'books_catalog', okContext).eligible, false);
assert.equal(evaluateEligibility(config, 'current_affairs_top', okContext).eligible, false);
const booksEnabled = normalizeConfig({
  ...config,
  unifiedPlacements: {
    ...config.unifiedPlacements,
    books_catalog: {
      ...config.unifiedPlacements.books_catalog,
      enabled: true,
      devices: { mobile: true, tablet: true, laptop: true, desktop: true },
      providers: [{ provider: 'personal' }]
    }
  }
});
assert.equal(evaluateEligibility(booksEnabled, 'books_catalog', okContext).eligible, true);
assert.equal(evaluateEligibility(booksEnabled, 'books_catalog', { ...okContext, isPaid: true }).eligible, false);
assert.equal(evaluateEligibility(booksEnabled, 'books_catalog', { ...okContext, isPurchased: true }).eligible, false);
assert.equal(evaluateEligibility(booksEnabled, 'books_catalog', { ...okContext, isPreview: true }).eligible, false);
for (const placement of ['mock_test_start', 'mock_test_result', 'quiz_test_start', 'quiz_test_result']) {
  const blockedExam = evaluateEligibility(config, placement, { ...okContext, isExamActive: true });
  assert.equal(blockedExam.eligible, false);
  assert.ok(blockedExam.reasons.includes('exam_active'));
}

// Failed provider chains collapse without console errors.
const realConsoleError = console.error;
let consoleErrorCalls = 0;
console.error = () => { consoleErrorCalls += 1; };
let attemptedThrowingProvider = false;
try {
  const quietResult = await renderWithFallback({
    candidates: [{ provider: 'throwing' }, { provider: 'personal' }],
    providerFor: id => id === 'throwing'
      ? { id, render() { attemptedThrowingProvider = true; throw Error('provider failure'); } }
      : { id, render() { return Promise.resolve({ filled: false, reason: 'no_fill' }); } },
    timeoutMs: 50,
    renderOptions: {}
  });
  assert.equal(quietResult.filled, false);
  assert.equal(attemptedThrowingProvider, true);
  assert.equal(quietResult.attempts[0].reason, 'error');
  assert.equal(quietResult.attempts[1].reason, 'no_fill');
} finally {
  console.error = realConsoleError;
}
assert.equal(consoleErrorCalls, 0);

// ---------------------------------------------------------------------------
// V3: Page-centric registry, Creative Studio banner_card, SubscriptionX rules
// ---------------------------------------------------------------------------
const pageGroups = listPageGroups();
const groupedPlacements = pageGroups.flatMap(g => g.placements);
assert.equal(new Set(groupedPlacements).size, groupedPlacements.length);
assert.equal(getPlacementMeta('homepage_top').pageId, 'home');
assert.equal(getPlacementMeta('pdf_reader_inline').pageId, 'pdf_reader');

// SubscriptionX plan-to-ad-eligibility mapping:
// 1) Ad-free subscriber with default rules hides both third-party and personal ads.
const subBaseConfig = normalizeConfig({
  ...config,
  creatives: [{
    id: 'card_1',
    name: 'Promo Card',
    status: 'active',
    creativeType: 'banner_card',
    headline: 'Go Ad-Free',
    description: 'Unlimited mock tests',
    ctaText: 'Upgrade',
    targetUrl: 'https://onlibry.in/subscriptionx'
  }],
  campaigns: [
    { id: 'camp_low', name: 'Low Priority', status: 'active', priority: 10, placements: ['homepage_top'], creativeIds: ['card_1'] },
    { id: 'camp_high', name: 'High Priority', status: 'active', priority: 90, placements: ['homepage_top'], creativeIds: ['card_1'] }
  ],
  subscriptionRules: {
    hideAllAdsForAdFree: true,
    hidePersonalAdsForAdFree: true,
    planRules: {
      plan_pro: { adFree: true, hideThirdPartyAds: true, hidePersonalAds: true },
      plan_basic_promo: { adFree: false, hideThirdPartyAds: true, hidePersonalAds: false }
    }
  }
});
assert.equal(evaluateEligibility(subBaseConfig, 'homepage_top', { ...okContext, isSubscribed: true }).eligible, false);
// 2) Plan hiding third-party ads while allowing internal Personal Ads promos:
const basicPromoContext = { ...okContext, isSubscribed: false, activePlanIds: ['plan_basic_promo'] };
assert.equal(evaluateEligibility(subBaseConfig, 'homepage_top', basicPromoContext).eligible, true);
const basicPromoCandidates = selectCandidates({ rawConfig: subBaseConfig, placement: 'homepage_top', context: basicPromoContext, frequency: null });
assert.equal(basicPromoCandidates.some(c => c.provider === 'adsterra'), false);
assert.equal(basicPromoCandidates[0].provider, 'personal');
assert.equal(basicPromoCandidates[0].campaignId, 'camp_high');

// 3) Loading entitlement fails closed to prevent ad flicker.
assert.equal(evaluateEligibility(subBaseConfig, 'homepage_top', { ...okContext, loading: true }).eligible, false);

// 4) evaluateSubscriptionPolicy exposes exact boolean flags.
const policyCheck = evaluateSubscriptionPolicy(subBaseConfig, { isSubscribed: true, activePlanIds: ['plan_pro'] });
assert.equal(policyCheck.hideAll, true);
assert.equal(policyCheck.hideThirdPartyAds, true);
assert.equal(policyCheck.hidePersonalAds, true);

console.log('AdsManagerX V2/V3 core tests passed');
