import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import {
  PDF_INTERVALS,
  PLACEMENTS,
  normalizeConfig,
  parseAdsterraCode,
  validateDeviceProfiles
} from '../../adsmanagerx/config.js';
import { listPlacementMeta } from '../../adsmanagerx/core/placementRegistry.js';
import {
  resolveDeviceProfile,
  resolveSlotContext
} from '../../adsmanagerx/core/deviceResolver.js';
import { evaluateEligibility } from '../../adsmanagerx/core/eligibilityEngine.js';
import { selectCandidates } from '../../adsmanagerx/core/adSelector.js';
import {
  QUARANTINED_ADSTERRA_ENTRIES,
  adsterraCodeMatchesUnit
} from '../../adsmanagerx/providers/adsterraRegistry.js';
import {
  fetchAdConfig,
  saveAdConfig,
  fetchAdConfigHistory,
  rollbackAdConfig,
  clearAdsterraToken,
  syncAdsterra,
  fetchAdsterraStatus,
  fetchAdsterraStats,
  fetchAdAnalytics
} from '../../adsmanagerx/services/adConfigService.js';

const PROVIDERS = ['google', 'adsterra', 'personal'];
const DEVICES = [
  ['mobile', 'Mobile'],
  ['tablet', 'Tablet'],
  ['laptop', 'Laptop'],
  ['desktop', 'Desktop']
];
const PREVIEW_PRESETS = [
  { id: 'mobile', label: 'Mobile portrait', width: 390, height: 844 },
  { id: 'tablet_portrait', label: 'Tablet portrait', width: 768, height: 1024 },
  { id: 'tablet_landscape', label: 'Tablet landscape', width: 1024, height: 768 },
  { id: 'laptop', label: 'Laptop', width: 1280, height: 800 },
  { id: 'desktop', label: 'Desktop', width: 1440, height: 900 },
  { id: 'desktop_wide', label: 'Desktop wide', width: 1920, height: 1080 }
];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const inputCls = 'border rounded px-2 py-1 text-sm bg-white';
const cardCls = 'border rounded-lg p-4 space-y-3 bg-white';
const btnCls = 'border rounded px-3 py-1.5 text-sm disabled:opacity-50';

function emptySchedule() {
  return { startAt: null, endAt: null, days: [], startHour: null, endHour: null, timezone: 'UTC' };
}
function emptyFrequency() {
  return { maxPerPage: 0, minIntervalSeconds: 0, cooldownMinutes: 0 };
}
function emptyDevices() {
  return { mobile: true, tablet: true, laptop: true, desktop: true };
}
function emptyDimensions() {
  return { width: 0, height: 0 };
}

function Field({ label, children, hint }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-gray-700">{label}</span>
      {children}
      {hint && <span className="text-xs text-gray-500">{hint}</span>}
    </label>
  );
}

function ScheduleFields({ schedule, onChange, disabled }) {
  const value = schedule || emptySchedule();
  const patch = (key, next) => onChange({ ...value, [key]: next });
  const toggleDay = day => {
    const days = Array.isArray(value.days) ? value.days : [];
    patch('days', days.includes(day) ? days.filter(item => item !== day) : [...days, day].sort((a, b) => a - b));
  };
  const hourValue = input => input.target.value === '' ? null : Number(input.target.value);
  return (
    <div className="grid gap-2 md:grid-cols-2">
      <Field label="Start (ISO UTC, optional)">
        <input className={inputCls} disabled={disabled} placeholder="2026-01-01T00:00:00Z"
          value={value.startAt || ''} onChange={event => patch('startAt', event.target.value.trim() || null)} />
      </Field>
      <Field label="End (ISO UTC, optional)">
        <input className={inputCls} disabled={disabled} placeholder="2026-12-31T23:59:59Z"
          value={value.endAt || ''} onChange={event => patch('endAt', event.target.value.trim() || null)} />
      </Field>
      <Field label="Start hour (0-23, optional)">
        <input className={inputCls} disabled={disabled} type="number" min="0" max="23"
          value={value.startHour ?? ''} onChange={event => patch('startHour', hourValue(event))} />
      </Field>
      <Field label="End hour (0-23, optional)">
        <input className={inputCls} disabled={disabled} type="number" min="0" max="23"
          value={value.endHour ?? ''} onChange={event => patch('endHour', hourValue(event))} />
      </Field>
      <Field label="Timezone">
        <input className={inputCls} disabled={disabled} placeholder="UTC"
          value={value.timezone || 'UTC'} onChange={event => patch('timezone', event.target.value)} />
      </Field>
      <div className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-gray-700">Days</span>
        <div className="flex flex-wrap gap-2">
          {WEEKDAYS.map((label, day) => (
            <label key={day} className="inline-flex items-center gap-1 text-xs border rounded px-2 py-1">
              <input type="checkbox" disabled={disabled} checked={(value.days || []).includes(day)}
                onChange={() => toggleDay(day)} />
              {label}
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}

function FrequencyFields({ frequency, onChange, disabled }) {
  const value = frequency || emptyFrequency();
  return (
    <div className="grid gap-2 md:grid-cols-3">
      {[
        ['maxPerPage', 'Max per page', 0, 20],
        ['minIntervalSeconds', 'Min interval (seconds)', 0, 3600],
        ['cooldownMinutes', 'Cooldown (minutes)', 0, 10080]
      ].map(([key, label, min, max]) => (
        <Field key={key} label={label}>
          <input className={inputCls} disabled={disabled} type="number" min={min} max={max}
            value={value[key] ?? 0}
            onChange={event => onChange({ ...value, [key]: Math.max(min, Math.min(max, Number(event.target.value) || 0)) })} />
        </Field>
      ))}
    </div>
  );
}

function DeviceChecks({ devices, onChange, disabled }) {
  const value = devices || emptyDevices();
  return (
    <div className="flex flex-wrap gap-3 text-sm">
      {DEVICES.map(([key, label]) => (
        <label key={key} className="inline-flex items-center gap-1">
          <input type="checkbox" disabled={disabled} checked={value[key] !== false}
            onChange={event => onChange({ ...value, [key]: event.target.checked })} />
          {label}
        </label>
      ))}
    </div>
  );
}

function AdPreviewCard({ config, placement, width, height, title }) {
  const normalized = useMemo(() => normalizeConfig(config), [config]);
  const slot = useMemo(() => resolveSlotContext({
    width, height, pathname: '/preview', search: '', config: normalized
  }), [normalized, width, height]);
  const preview = useMemo(() => {
    const context = {
      loading: false,
      device: slot.device,
      orientation: slot.orientation,
      width,
      viewportWidth: width,
      viewportHeight: height,
      hostname: 'onlibry.in',
      pathname: '/preview'
    };
    const eligibility = evaluateEligibility(normalized, placement, context);
    if (!eligibility.eligible) return { eligibility, candidates: [] };
    const candidates = selectCandidates({
      rawConfig: normalized,
      placement,
      context,
      frequency: null
    });
    return { eligibility, candidates };
  }, [normalized, placement, slot, width, height]);
  const candidate = preview.candidates[0] || null;
  const profile = slot.device ? normalized.deviceProfiles?.[slot.device] : null;
  const status = preview.eligibility.eligible
    ? (candidate ? `Selected: ${candidate.provider}${candidate.unitId ? ` / ${candidate.unitId}` : ''}` : 'Collapsed — no compatible provider/unit')
    : `Collapsed — ${preview.eligibility.reasons.join(', ')}`;
  let domainWarning = '';
  if (candidate?.provider === 'adsterra' && normalized.previewMode !== true) {
    const domain = String(normalized.providers?.adsterra?.domain || '').toLowerCase().replace(/^www\./, '');
    if (!domain || domain !== 'onlibry.in') domainWarning = 'Adsterra domain gate would reject on production onlibry.in.';
  }
  return (
    <div className="border rounded p-3 space-y-2 min-w-0" data-preview-placement={placement} data-preview-device={slot.device || 'unmatched'}>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <strong className="text-sm">{title || `${width}×${height}`}</strong>
        <span className="text-xs text-gray-500">
          {slot.device || 'No matching profile'} · {slot.orientation} · {width}×{height}
          {profile && profile.enabled === false ? ' · profile disabled' : ''}
        </span>
      </div>
      {!candidate ? (
        <p role="status" className="text-xs text-gray-600">{status}</p>
      ) : (
        <div className="space-y-1">
          <p className="text-xs text-gray-600">{status}</p>
          {domainWarning && <p className="text-xs text-amber-700">{domainWarning}</p>}
          <div className="overflow-auto max-w-full border border-dashed rounded p-1">
            {candidate.provider === 'adsterra' && candidate.unit?.kind === 'iframe' && (
              <div
                className="mx-auto flex items-center justify-center bg-slate-50 text-center text-xs text-slate-600"
                style={{ width: candidate.unit.width, height: candidate.unit.height, maxWidth: '100%' }}
              >
                <span>Adsterra iframe preview<br />{candidate.unit.width}×{candidate.unit.height}<br />{candidate.unit.key}</span>
              </div>
            )}
            {candidate.provider === 'adsterra' && candidate.unit?.kind === 'native' && (
              <div className="border rounded p-2 text-xs text-slate-600">
                Adsterra native preview · container {candidate.unit.containerId}
              </div>
            )}
            {candidate.provider === 'personal' && (
              <img
                src={candidate.creative.imageUrl}
                alt={candidate.creative.alt || candidate.creative.name || 'Personal ad preview'}
                style={{ display: 'block', maxWidth: '100%', width: candidate.creative.width || undefined, height: 'auto', margin: '0 auto' }}
              />
            )}
            {candidate.provider === 'google' && (
              <div className="mx-auto flex h-[250px] w-[300px] max-w-full items-center justify-center bg-slate-50 text-center text-xs text-slate-600">
                Google GPT preview · {candidate.placement}
              </div>
            )}
          </div>
          <p className="text-xs text-gray-500">
            {candidate.provider === 'adsterra'
              ? `format ${candidate.unit.kind}${candidate.unit.width ? ` · ${candidate.unit.width}×${candidate.unit.height}` : ''} · script host ${candidate.unit.scriptUrl}`
              : candidate.provider === 'personal'
                ? `creative ${candidate.creative.id}${candidate.creative.width ? ` · ${candidate.creative.width}×${candidate.creative.height || 'auto'}` : ''}`
                : 'legacy Google GPT candidate'}
          </p>
          <p className="text-[11px] text-gray-400">Preview only — third-party scripts are not executed here.</p>
        </div>
      )}
    </div>
  );
}

export default function AdsManagerX() {
  const { user } = useAuth();
  const [config, setConfig] = useState(null);
  const [message, setMessage] = useState('Loading settings...');
  const [busy, setBusy] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [adsterraStatus, setAdsterraStatus] = useState(null);
  const [syncResult, setSyncResult] = useState(null);
  const [adsterraStats, setAdsterraStats] = useState(null);
  const [unitDrafts, setUnitDrafts] = useState({});
  const [unitVerifyDrafts, setUnitVerifyDrafts] = useState({});
  const [newUnitId, setNewUnitId] = useState('');
  const [newUnitCode, setNewUnitCode] = useState('');
  const [simWidth, setSimWidth] = useState(1280);
  const [simHeight, setSimHeight] = useState(800);
  const [simPlacement, setSimPlacement] = useState('homepage_top');
  const [history, setHistory] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [analyticsDays, setAnalyticsDays] = useState(7);
  const [sectionError, setSectionError] = useState('');
  const placementMeta = useMemo(() => listPlacementMeta(), []);

  useEffect(() => {
    const controller = new AbortController();
    fetchAdConfig(controller.signal)
      .then(value => { setConfig(value); setMessage(''); })
      .catch(() => { if (!controller.signal.aborted) setMessage('Settings unavailable. Reload after deployment.'); });
    return () => controller.abort();
  }, []);

  const refreshAdsterraStatus = useCallback(async () => {
    if (!user) return;
    try {
      setAdsterraStatus(await fetchAdsterraStatus(user));
    } catch (error) {
      setSectionError(error.message);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return undefined;
    const controller = new AbortController();
    fetchAdsterraStatus(user, controller.signal)
      .then(setAdsterraStatus)
      .catch(error => { if (!controller.signal.aborted) setSectionError(error.message); });
    return () => controller.abort();
  }, [user]);

  const patchConfig = useCallback(updater => {
    setConfig(previous => {
      if (!previous) return previous;
      return typeof updater === 'function' ? updater(previous) : { ...previous, ...updater };
    });
  }, []);

  const patchPlacement = useCallback((placement, patch) => {
    patchConfig(previous => {
      const current = previous.unifiedPlacements?.[placement] || {
        enabled: false,
        providers: [{ provider: 'google' }],
        devices: emptyDevices(),
        dimensions: emptyDimensions(),
        schedule: emptySchedule(),
        frequency: emptyFrequency()
      };
      return {
        ...previous,
        unifiedPlacements: {
          ...previous.unifiedPlacements,
          [placement]: { ...current, ...patch }
        }
      };
    });
  }, [patchConfig]);

  const patchUnit = useCallback((id, patch) => {
    patchConfig(previous => {
      const current = previous.providers?.adsterra?.units?.[id];
      if (!current) return previous;
      return {
        ...previous,
        providers: {
          ...previous.providers,
          adsterra: {
            ...previous.providers.adsterra,
            units: {
              ...previous.providers.adsterra.units,
              [id]: { ...current, ...patch }
            }
          }
        }
      };
    });
  }, [patchConfig]);

  const patchDeviceProfile = useCallback((key, patch) => {
    patchConfig(previous => ({
      ...previous,
      deviceProfiles: {
        ...previous.deviceProfiles,
        [key]: {
          ...(previous.deviceProfiles?.[key] || {
            enabled: true,
            minWidth: 0,
            maxWidth: null,
            schedule: emptySchedule(),
            frequency: emptyFrequency()
          }),
          ...patch
        }
      }
    }));
  }, [patchConfig]);

  const patchChain = useCallback((placement, updater) => {
    patchConfig(previous => {
      const current = previous.unifiedPlacements?.[placement];
      if (!current) return previous;
      return {
        ...previous,
        unifiedPlacements: {
          ...previous.unifiedPlacements,
          [placement]: { ...current, providers: updater(current.providers || []) }
        }
      };
    });
  }, [patchConfig]);

  const units = config?.providers?.adsterra?.units || {};
  const unitIds = Object.keys(units);
  const campaigns = config?.campaigns || [];
  const creatives = config?.creatives || [];

  const patchCreative = (id, patch) => {
    patchConfig(previous => ({
      ...previous,
      creatives: previous.creatives.map(creative => creative.id === id ? { ...creative, ...patch } : creative)
    }));
  };
  const removeCreative = id => {
    patchConfig(previous => ({
      ...previous,
      creatives: previous.creatives.filter(creative => creative.id !== id),
      campaigns: previous.campaigns.map(campaign => ({
        ...campaign,
        creativeIds: (campaign.creativeIds || []).filter(creativeId => creativeId !== id)
      }))
    }));
  };
  const addCreative = () => {
    patchConfig(previous => {
      let index = previous.creatives.length + 1;
      let id = `creative_${index}`;
      const used = new Set(previous.creatives.map(item => item.id));
      while (used.has(id)) { index += 1; id = `creative_${index}`; }
      return {
        ...previous,
        creatives: [...previous.creatives, {
          id, name: 'New creative', enabled: true, type: 'image', imageUrl: '', targetUrl: '',
          alt: '', width: 300, height: 250, startsAt: null, endsAt: null
        }]
      };
    });
  };

  const patchCampaign = (id, patch) => {
    patchConfig(previous => ({
      ...previous,
      campaigns: previous.campaigns.map(campaign => campaign.id === id ? { ...campaign, ...patch } : campaign)
    }));
  };
  const addCampaign = () => {
    patchConfig(previous => {
      let index = previous.campaigns.length + 1;
      let id = `campaign_${index}`;
      const used = new Set(previous.campaigns.map(item => item.id));
      while (used.has(id)) { index += 1; id = `campaign_${index}`; }
      return {
        ...previous,
        campaigns: [...previous.campaigns, {
          id, name: 'New campaign', enabled: true, placements: [], creativeIds: [],
          devices: emptyDevices(), schedule: emptySchedule(), frequency: emptyFrequency()
        }]
      };
    });
  };

  function configToSave() {
    const nextUnits = { ...(config.providers?.adsterra?.units || {}) };
    for (const [id, code] of Object.entries(unitDrafts)) {
      if (code && code.trim()) {
        const previous = nextUnits[id] || {};
        const preserved = {};
        for (const field of ['label', 'devices', 'placements', 'allowMultiple']) {
          if (previous[field] !== undefined) preserved[field] = previous[field];
        }
        nextUnits[id] = {
          ...preserved,
          code: code.trim(),
          verificationStatus: 'pending',
          status: 'inactive',
          verifiedAt: null,
          verifiedBy: null,
          source: 'repasted_admin_code'
        };
      }
    }
    if (newUnitId.trim() && newUnitCode.trim()) {
      nextUnits[newUnitId.trim()] = {
        ...(nextUnits[newUnitId.trim()] || {}),
        code: newUnitCode.trim(),
        label: newUnitId.trim(),
        verificationStatus: 'pending',
        status: 'inactive',
        verifiedAt: null,
        verifiedBy: null,
        source: 'pasted_admin_code'
      };
    }
    return {
      ...config,
      providers: {
        ...config.providers,
        adsterra: {
          ...config.providers.adsterra,
          units: nextUnits
        }
      }
    };
  }

  const save = async () => {
    if (!user || !config) return;
    setBusy(true);
    setMessage('');
    try {
      const secrets = tokenInput.trim() ? { adsterraApiToken: tokenInput.trim() } : undefined;
      const saved = await saveAdConfig(user, configToSave(), secrets);
      setConfig(saved);
      setTokenInput('');
      setUnitDrafts({});
      setUnitVerifyDrafts({});
      setNewUnitId('');
      setNewUnitCode('');
      setMessage('Settings saved. Changes propagate within about one minute.');
      await refreshAdsterraStatus();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  const reloadConfig = async () => {
    setBusy(true);
    try {
      setConfig(await fetchAdConfig());
      setMessage('Settings reloaded.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  const clearToken = async () => {
    if (!user) return;
    if (!window.confirm('Clear the stored Adsterra Publisher API token?')) return;
    setBusy(true);
    try {
      await clearAdsterraToken(user);
      setConfig(await fetchAdConfig());
      setMessage('Stored Adsterra token cleared.');
      await refreshAdsterraStatus();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  const syncAdsterraNow = async () => {
    if (!user) return;
    setBusy(true);
    setSectionError('');
    setSyncResult(null);
    try {
      const result = await syncAdsterra(user);
      setSyncResult(result);
      await refreshAdsterraStatus();
    } catch (error) {
      setSectionError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const loadAdsterraStats = async () => {
    if (!user) return;
    setBusy(true);
    setSectionError('');
    setAdsterraStats(null);
    try {
      setAdsterraStats(await fetchAdsterraStats(user, { days: analyticsDays }));
    } catch (error) {
      setSectionError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const loadHistory = async () => {
    if (!user) return;
    setBusy(true);
    setSectionError('');
    try {
      setHistory(await fetchAdConfigHistory(user));
    } catch (error) {
      setSectionError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const rollback = async version => {
    if (!user) return;
    if (!window.confirm(`Restore configuration version ${version}?`)) return;
    setBusy(true);
    setSectionError('');
    try {
      const restored = await rollbackAdConfig(user, version);
      setConfig(restored);
      setUnitDrafts({});
      setUnitVerifyDrafts({});
      setMessage(`Restored version ${version} as a new saved version.`);
      await loadHistory();
      await refreshAdsterraStatus();
    } catch (error) {
      setSectionError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const loadAnalytics = async () => {
    if (!user) return;
    setBusy(true);
    setSectionError('');
    try {
      const result = await fetchAdAnalytics(user, analyticsDays);
      setAnalytics(result?.data || null);
    } catch (error) {
      setSectionError(error.message);
    } finally {
      setBusy(false);
    }
  };

  if (!config) {
    return (
      <section className="space-y-4">
        <h1 className="text-xl font-bold">AdsManagerX V2</h1>
        <p role="status">{message}</p>
      </section>
    );
  }

  const adsterra = config.providers?.adsterra || {};
  const tokenConfigured = Boolean(adsterra.apiTokenConfigured);
  const profileErrors = validateDeviceProfiles(config.deviceProfiles);
  const simResolved = resolveDeviceProfile(Number(simWidth), Number(simHeight), config.deviceProfiles);
  const simProfileEnabled = simResolved.id ? config.deviceProfiles?.[simResolved.id]?.enabled !== false : false;
  const verifyUnitAgainstDashboardCode = unitId => {
    const unit = config.providers?.adsterra?.units?.[unitId];
    const draft = unitVerifyDrafts[unitId] || '';
    if (!unit) return;
    const parsed = parseAdsterraCode(draft);
    if (!parsed) {
      setSectionError('Paste the exact parseable Adsterra dashboard GET CODE snippet (banner iframe or container/native) before matching.');
      return;
    }
    if (!adsterraCodeMatchesUnit(parsed, unit)) {
      setSectionError(`Pasted dashboard code does not match unit ${unitId}. Check script URL, key/container ID, format and dimensions.`);
      return;
    }
    patchUnit(unitId, {
      verificationStatus: 'verified',
      verifiedAt: new Date().toISOString(),
      verifiedBy: user?.email || user?.uid || 'admin',
      source: 'dashboard_match'
    });
    setUnitVerifyDrafts(previous => ({ ...previous, [unitId]: '' }));
    setSectionError('');
    setMessage(`Unit ${unitId} matched the pasted dashboard code. Use its Active toggle to enable delivery.`);
  };

  return (
    <section className="space-y-5 max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">AdsManagerX V2</h1>
          <p className="text-sm text-gray-600">Provider-independent ad control with universal empty-space collapse. Changes propagate within about one minute.</p>
        </div>
        <div className="flex gap-2">
          <button className={btnCls} disabled={busy} onClick={reloadConfig}>Reload saved</button>
          <button disabled={busy || profileErrors.length > 0} onClick={save} className="bg-green-700 text-white rounded px-4 py-2 disabled:opacity-50">{busy ? 'Saving...' : 'Save settings'}</button>
        </div>
      </div>
      {message && <p role="status" className="text-sm border rounded p-2 bg-slate-50">{message}</p>}

      <div className={cardCls}>
        <h2 className="font-semibold text-lg">Global controls</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="flex justify-between items-center border rounded p-3">
            <span>Master advertisements</span>
            <input type="checkbox" checked={config.enabled === true} disabled={busy}
              onChange={event => patchConfig({ enabled: event.target.checked })} />
          </label>
          <label className="flex justify-between items-center border rounded p-3">
            <span>Kill switch (force collapse all ads)</span>
            <input type="checkbox" checked={config.killSwitch === true} disabled={busy}
              onChange={event => patchConfig({ killSwitch: event.target.checked })} />
          </label>
          <label className="flex justify-between items-center border rounded p-3">
            <span>Preview mode (Adsterra host approval bypass; use only while testing)</span>
            <input type="checkbox" checked={config.previewMode === true} disabled={busy}
              onChange={event => patchConfig({ previewMode: event.target.checked })} />
          </label>
          <div className="grid gap-2 md:grid-cols-2">
            <Field label="PDF interval (pages)">
              <select className={inputCls} disabled={busy} value={config.pdfInterval}
                onChange={event => patchConfig({ pdfInterval: Number(event.target.value) })}>
                {PDF_INTERVALS.map(value => <option key={value} value={value}>{value}</option>)}
              </select>
            </Field>
            <Field label="Provider timeout (ms)">
              <input className={inputCls} type="number" min="1000" max="15000" disabled={busy}
                value={config.settings?.providerTimeoutMs ?? 8000}
                onChange={event => patchConfig(previous => ({
                  ...previous,
                  settings: { ...previous.settings, providerTimeoutMs: Number(event.target.value) || 8000 }
                }))} />
            </Field>
          </div>
        </div>
        {config.version && (
          <p className="text-xs text-gray-500">Version {config.version}{config.updatedAt ? ` · updated ${config.updatedAt}` : ''}{config.updatedBy ? ` by ${config.updatedBy}` : ''}</p>
        )}
      </div>

      <div className={cardCls}>
        <h2 className="font-semibold text-lg">Responsive device profiles & preview simulator</h2>
        <p className="text-sm text-gray-600">
          Four independently configurable profiles are resolved from the actual viewport width and orientation. Breakpoints use inclusive min/max ranges and must not overlap, and a profile can be disabled or restricted by its own schedule/frequency caps. Placement preview selects the best compatible verified unit from the measured container width.
        </p>
        {profileErrors.length > 0 && (
          <div role="alert" className="border border-red-300 bg-red-50 text-red-700 rounded p-2 text-sm space-y-1">
            {profileErrors.map(error => <div key={error}>{error}</div>)}
          </div>
        )}
        <div className="grid gap-3 md:grid-cols-2">
          {DEVICES.map(([key, label]) => {
            const profile = config.deviceProfiles?.[key] || {};
            return (
              <div key={key} className="border rounded p-3 space-y-2" data-device-profile={key}>
                <div className="flex items-center justify-between gap-2">
                  <strong>{label} profile</strong>
                  <label className="inline-flex items-center gap-2 text-sm">
                    <input type="checkbox" disabled={busy} checked={profile.enabled !== false}
                      onChange={event => patchDeviceProfile(key, { enabled: event.target.checked })} />
                    Enabled
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Min viewport width (px)">
                    <input className={inputCls} type="number" min="0" max="10000" disabled={busy}
                      value={profile.minWidth ?? ''}
                      onChange={event => patchDeviceProfile(key, {
                        minWidth: event.target.value === '' ? 0 : Number(event.target.value)
                      })} />
                  </Field>
                  <Field label="Max viewport width (blank = none)">
                    <input className={inputCls} type="number" min="0" max="10000" disabled={busy}
                      value={profile.maxWidth ?? ''}
                      onChange={event => patchDeviceProfile(key, {
                        maxWidth: event.target.value === '' ? null : Number(event.target.value)
                      })} />
                  </Field>
                </div>
                <details className="border-t pt-2">
                  <summary className="cursor-pointer text-sm">Device schedule & frequency caps</summary>
                  <div className="space-y-3 pt-2">
                    <ScheduleFields schedule={profile.schedule} disabled={busy}
                      onChange={schedule => patchDeviceProfile(key, { schedule })} />
                    <FrequencyFields frequency={profile.frequency} disabled={busy}
                      onChange={frequency => patchDeviceProfile(key, { frequency })} />
                  </div>
                </details>
              </div>
            );
          })}
        </div>

        <div className="border-t pt-3 space-y-3">
          <h3 className="font-semibold">Breakpoint simulator & per-placement preview</h3>
          <div className="flex flex-wrap gap-2">
            {PREVIEW_PRESETS.map(preset => (
              <button key={preset.id} className={btnCls} disabled={busy}
                onClick={() => { setSimWidth(preset.width); setSimHeight(preset.height); }}>
                {preset.label} ({preset.width}×{preset.height})
              </button>
            ))}
          </div>
          <div className="grid gap-2 md:grid-cols-4">
            <Field label="Viewport width (px)">
              <input className={inputCls} type="number" min="0" max="10000" disabled={busy}
                value={simWidth}
                onChange={event => setSimWidth(Math.max(0, Number(event.target.value) || 0))} />
            </Field>
            <Field label="Viewport height (px)">
              <input className={inputCls} type="number" min="0" max="10000" disabled={busy}
                value={simHeight}
                onChange={event => setSimHeight(Math.max(0, Number(event.target.value) || 0))} />
            </Field>
            <Field label="Placement">
              <select className={inputCls} disabled={busy} value={simPlacement}
                onChange={event => setSimPlacement(event.target.value)}>
                {PLACEMENTS.map(placement => <option key={placement} value={placement}>{placement}</option>)}
              </select>
            </Field>
            <div className="text-xs text-gray-600 self-end border rounded p-2">
              Resolved profile: <strong>{simResolved.id || 'none (no matching range)'}</strong>
              {simResolved.id ? ` · ${simResolved.orientation} · ${simProfileEnabled ? 'enabled' : 'disabled'}` : ''}
              <div>Actual available width drives Adsterra auto unit selection at runtime.</div>
            </div>
          </div>
          <AdPreviewCard config={config} placement={simPlacement}
            width={Number(simWidth) || 0} height={Number(simHeight) || 0}
            title={`${simPlacement} @ ${simWidth}×${simHeight}`} />
        </div>
      </div>

      <div className={cardCls}>
        <h2 className="font-semibold text-lg">Providers & Adsterra account</h2>
        <div className="grid gap-4 md:grid-cols-3">
          <div className="border rounded p-3 space-y-2">
            <label className="flex justify-between items-center">
              <strong>Google Ad Manager</strong>
              <input type="checkbox" checked={config.providers?.google?.enabled !== false} disabled={busy}
                onChange={event => patchConfig(previous => ({
                  ...previous,
                  providers: { ...previous.providers, google: { ...previous.providers.google, enabled: event.target.checked } }
                }))} />
            </label>
            <Field label="Network code">
              <input className={inputCls} disabled={busy} value={config.providers?.google?.networkCode || ''}
                onChange={event => patchConfig(previous => ({
                  ...previous,
                  providers: { ...previous.providers, google: { ...previous.providers.google, networkCode: event.target.value.trim() } }
                }))} />
            </Field>
            <p className="text-xs text-gray-500">Legacy GPT adapter remains available for rollback and fallback.</p>
          </div>
          <div className="border rounded p-3 space-y-2">
            <label className="flex justify-between items-center">
              <strong>Adsterra</strong>
              <input type="checkbox" checked={adsterra.enabled === true} disabled={busy}
                onChange={event => patchConfig(previous => ({
                  ...previous,
                  providers: { ...previous.providers, adsterra: { ...previous.providers.adsterra, enabled: event.target.checked } }
                }))} />
            </label>
            <Field label="Publisher ID">
              <input className={inputCls} disabled={busy} value={adsterra.publisherId || ''}
                onChange={event => patchConfig(previous => ({
                  ...previous,
                  providers: { ...previous.providers, adsterra: { ...previous.providers.adsterra, publisherId: event.target.value } }
                }))} />
            </Field>
            <Field label="Approved domain">
              <input className={inputCls} disabled={busy} placeholder="onlibry.in" value={adsterra.domain || ''}
                onChange={event => patchConfig(previous => ({
                  ...previous,
                  providers: { ...previous.providers, adsterra: { ...previous.providers.adsterra, domain: event.target.value } }
                }))} />
            </Field>
            <Field label="Allowed delivery script hosts" hint="Comma-separated hostnames from verified account codes; unlisted hosts are rejected.">
              <input className={inputCls} disabled={busy} placeholder="bauval.org"
                value={(adsterra.allowedScriptHosts || []).join(', ')}
                onChange={event => patchConfig(previous => ({
                  ...previous,
                  providers: {
                    ...previous.providers,
                    adsterra: {
                      ...previous.providers.adsterra,
                      allowedScriptHosts: event.target.value.split(',').map(host => host.trim()).filter(Boolean)
                    }
                  }
                }))} />
            </Field>
            <Field label="Publisher API token (write-only)" hint={tokenConfigured ? `Configured via ${adsterra.apiTokenSource || 'stored'} secret. Leave blank to keep.` : 'Enter token to store it server-side only.'}>
              <input className={inputCls} type="password" autoComplete="new-password" disabled={busy}
                placeholder={tokenConfigured ? '•••••••• (stored)' : 'ADSTERRA_PUBLISHER_API_TOKEN'}
                value={tokenInput} onChange={event => setTokenInput(event.target.value)} />
            </Field>
            <div className="flex flex-wrap gap-2">
              <button className={btnCls} disabled={busy} onClick={syncAdsterraNow}>Sync Adsterra</button>
              <button className={btnCls} disabled={busy} onClick={loadAdsterraStats}>Load Adsterra report</button>
              {tokenConfigured && <button className={btnCls} disabled={busy} onClick={clearToken}>Clear stored token</button>}
            </div>
          </div>
          <div className="border rounded p-3 space-y-2">
            <label className="flex justify-between items-center">
              <strong>Personal Ads</strong>
              <input type="checkbox" checked={config.providers?.personal?.enabled !== false} disabled={busy}
                onChange={event => patchConfig(previous => ({
                  ...previous,
                  providers: { ...previous.providers, personal: { ...previous.providers.personal, enabled: event.target.checked } }
                }))} />
            </label>
            <p className="text-xs text-gray-600">Campaigns and image creatives below are used as fallback or primary ads. Invalid or failed creatives collapse completely.</p>
            <div className="text-xs text-gray-600">
              Adsterra verification: {adsterraStatus?.configured ? `token configured (${adsterraStatus.source})` : 'token not configured'}
              {adsterraStatus?.missing?.length ? <div>Missing: {adsterraStatus.missing.join(', ')}</div> : null}
            </div>
            {syncResult && (
              <div className="text-xs border rounded p-2 bg-slate-50">
                Synced {syncResult.domainCount} domain(s). Configured domain matched: {syncResult.domainMatched ? 'yes' : 'no'}.
              </div>
            )}
            {adsterraStatus?.lastSync && !syncResult && (
              <div className="text-xs text-gray-500">Last sync: {adsterraStatus.lastSync.lastSyncAt} · {adsterraStatus.lastSync.domainCount} domain(s) · match: {adsterraStatus.lastSync.domainMatched ? 'yes' : 'no'}</div>
            )}
          </div>
        </div>

        <div className="border rounded p-3 space-y-2">
          <h3 className="font-semibold">Adsterra units ({unitIds.length})</h3>
          <p className="text-xs text-gray-600">Central registry of Adsterra delivery units. Supplied units start inactive and pending dashboard verification; activate only after pasting the exact dashboard GET CODE and confirming an exact match. Raw HTML/JS is parsed into structured fields and never stored or injected directly. Publisher API credentials stay server-side only.</p>
          <p className="text-xs text-gray-500">Verified active: {unitIds.filter(id => units[id].verificationStatus === 'verified' && units[id].status === 'active').length} · Pending verification: {unitIds.filter(id => units[id].verificationStatus === 'pending').length}</p>
          {unitIds.length === 0 && <p className="text-sm text-gray-500">No Adsterra units configured.</p>}
          {unitIds.map(id => {
            const unit = units[id];
            return (
              <div key={id} className="border rounded p-3 space-y-2">
                <div className="flex flex-wrap justify-between gap-2">
                  <div>
                    <strong>{unit.label || id}</strong> <span className="text-xs text-gray-500">({id})</span>{' '}
                    <span className="text-xs text-gray-600">
                      {unit.kind} · {unit.kind === 'iframe' ? `${unit.width}×${unit.height} key ${unit.key}` : unit.containerId}
                    </span>
                    <div className="text-xs text-gray-500 break-all">{unit.scriptUrl}</div>
                    <div className="text-xs text-gray-600">
                      Verification: {unit.verificationStatus || 'pending'} · Status: {unit.status || 'inactive'}
                      {unit.verifiedAt ? ` · Last verified ${unit.verifiedAt}${unit.verifiedBy ? ` by ${unit.verifiedBy}` : ''}` : ''}
                    </div>
                  </div>
                  <button className={btnCls} disabled={busy} onClick={() => {
                    patchConfig(previous => {
                      const nextUnits = { ...previous.providers.adsterra.units };
                      delete nextUnits[id];
                      return {
                        ...previous,
                        providers: { ...previous.providers, adsterra: { ...previous.providers.adsterra, units: nextUnits } }
                      };
                    });
                    setUnitDrafts(previous => { const next = { ...previous }; delete next[id]; return next; });
                  }}>Remove</button>
                </div>
                <div className="grid gap-2 md:grid-cols-2">
                  <Field label="Provider status">
                    <label className="inline-flex items-center gap-2 text-sm">
                      <input type="checkbox" disabled={busy || unit.verificationStatus !== 'verified'} checked={unit.status === 'active'}
                        onChange={event => patchUnit(id, { status: event.target.checked ? 'active' : 'inactive' })} />
                      {unit.status === 'active' ? 'Active' : 'Inactive'}
                      {unit.verificationStatus !== 'verified' ? ' (verify first)' : ''}
                    </label>
                  </Field>
                  <Field label="Allow multiple concurrent placements" hint="Only when Adsterra terms and format permit unit reuse.">
                    <input type="checkbox" disabled={busy} checked={unit.allowMultiple === true}
                      onChange={event => patchUnit(id, { allowMultiple: event.target.checked })} />
                  </Field>
                </div>
                <Field label="Device eligibility">
                  <DeviceChecks devices={unit.devices} disabled={busy}
                    onChange={devices => patchUnit(id, { devices })} />
                </Field>
                <Field label="Assigned placements">
                  <select multiple size={4} className={inputCls} disabled={busy} value={unit.placements || []}
                    onChange={event => patchUnit(id, { placements: Array.from(event.target.selectedOptions, option => option.value) })}>
                    {PLACEMENTS.map(placement => <option key={placement} value={placement}>{placement}</option>)}
                  </select>
                </Field>
                {unit.verificationStatus !== 'verified' ? (
                  <div className="space-y-1 border-t pt-2">
                    <Field label="Verify against Adsterra dashboard GET CODE" hint="Paste the exact dashboard code. Matching succeeds only when URL, kind, key/container and dimensions match; activation remains a separate step.">
                      <textarea className={inputCls + ' w-full font-mono'} rows={2} disabled={busy}
                        placeholder="Paste exact dashboard GET CODE output..."
                        value={unitVerifyDrafts[id] || ''}
                        onChange={event => setUnitVerifyDrafts(previous => ({ ...previous, [id]: event.target.value }))} />
                    </Field>
                    <div className="flex flex-wrap gap-2">
                      <button className={btnCls} disabled={busy} onClick={() => verifyUnitAgainstDashboardCode(id)}>Verify match</button>
                      <button className={btnCls} disabled={busy} onClick={() => patchUnit(id, {
                        verificationStatus: 'rejected', status: 'inactive', verifiedAt: null, verifiedBy: null
                      })}>Reject</button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 border-t pt-2 text-xs text-green-700">
                    <span>Dashboard code matched.</span>
                    <button className={btnCls} disabled={busy} onClick={() => patchUnit(id, {
                      verificationStatus: 'pending', status: 'inactive', verifiedAt: null, verifiedBy: null
                    })}>Invalidate verification</button>
                  </div>
                )}
                <details>
                  <summary className="cursor-pointer text-xs">Original script configuration</summary>
                  <pre className="text-xs overflow-auto max-h-40 mt-1">{JSON.stringify(unit.scriptConfig || {}, null, 2)}</pre>
                </details>
                <textarea className={inputCls + ' w-full font-mono'} rows={2} disabled={busy}
                  placeholder="Paste replacement Adsterra ad-unit code (resets verification/pending)"
                  value={unitDrafts[id] || ''}
                  onChange={event => setUnitDrafts(previous => ({ ...previous, [id]: event.target.value }))} />
              </div>
            );
          })}
          <div className="border rounded p-2 space-y-1 text-xs">
            <h4 className="font-semibold text-sm">Quarantined supplied entries ({QUARANTINED_ADSTERRA_ENTRIES.length}) — never delivered</h4>
            <p className="text-gray-600">These additional URLs were supplied without a verified format, account association, or approved placement. They are quarantined outside the executable registry and are never injected. Any accompanying unverified key is treated as a server-side credential, not public unit metadata.</p>
            {QUARANTINED_ADSTERRA_ENTRIES.map(entry => (
              <div key={entry.id} className="border-t pt-1">
                <div className="text-amber-800">{entry.verificationStatus} · {entry.id}</div>
                <div className="break-all text-gray-500">{entry.url}</div>
                <div className="text-gray-600">{entry.reason}</div>
              </div>
            ))}
          </div>
          <div className="grid gap-2 md:grid-cols-3">
            <Field label="New unit ID">
              <input className={inputCls} disabled={busy} placeholder="home_banner_300x250"
                value={newUnitId} onChange={event => setNewUnitId(event.target.value)} />
            </Field>
            <div className="md:col-span-2">
              <Field label="Ad-unit code">
                <textarea className={inputCls + ' w-full font-mono'} rows={2} disabled={busy}
                  placeholder="<script ...>..." value={newUnitCode}
                  onChange={event => setNewUnitCode(event.target.value)} />
              </Field>
            </div>
          </div>
        </div>

        {sectionError && <p role="alert" className="text-sm text-red-700">{sectionError}</p>}
        {adsterraStats && (
          <details className="border rounded p-3">
            <summary className="cursor-pointer text-sm font-medium">Adsterra report response ({adsterraStats.domain}, {adsterraStats.start_date} → {adsterraStats.finish_date})</summary>
            <pre className="text-xs overflow-auto max-h-80 mt-2">{JSON.stringify(adsterraStats.data, null, 2)}</pre>
          </details>
        )}
      </div>

      <div className={cardCls}>
        <h2 className="font-semibold text-lg">Placements</h2>
        <p className="text-sm text-gray-600">Every placement collapses with no DOM, height, gap, border or background when disabled, ineligible, outside schedule, over frequency cap, no-fill, blocked or timed out.</p>
        <div className="space-y-3">
          {PLACEMENTS.map(placement => {
            const entry = config.unifiedPlacements?.[placement];
            if (!entry) return null;
            const meta = placementMeta.find(item => item.id === placement);
            const chain = entry.providers || [];
            return (
              <div key={placement} className="border rounded-lg p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <label className="inline-flex items-center gap-2 font-medium">
                      <input type="checkbox" checked={entry.enabled === true} disabled={busy}
                        onChange={event => patchPlacement(placement, { enabled: event.target.checked })} />
                      {meta?.label || placement}
                    </label>
                    <div className="text-xs text-gray-500">{placement} · {meta?.kind || 'display'}</div>
                  </div>
                  <DeviceChecks devices={entry.devices} disabled={busy}
                    onChange={devices => patchPlacement(placement, { devices })} />
                </div>
                <div className="grid gap-2 md:grid-cols-2">
                  <Field label="Placement max width (0 = actual container width)" hint="Combined with the measured container width; fixed units that overflow collapse.">
                    <input className={inputCls} type="number" min="0" max="3000" disabled={busy}
                      value={entry.dimensions?.width || 0}
                      onChange={event => patchPlacement(placement, {
                        dimensions: { ...(entry.dimensions || emptyDimensions()), width: Math.max(0, Number(event.target.value) || 0) }
                      })} />
                  </Field>
                  <Field label="Placement max height (0 = unrestricted)" hint="Fixed ad frames taller than the available height are rejected.">
                    <input className={inputCls} type="number" min="0" max="3000" disabled={busy}
                      value={entry.dimensions?.height || 0}
                      onChange={event => patchPlacement(placement, {
                        dimensions: { ...(entry.dimensions || emptyDimensions()), height: Math.max(0, Number(event.target.value) || 0) }
                      })} />
                  </Field>
                </div>
                <div className="space-y-2">
                  <div className="text-sm font-medium">Provider fallback chain</div>
                  {chain.map((candidate, index) => (
                    <div key={`${placement}-${index}`} className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-gray-500 w-5">{index + 1}.</span>
                      <select className={inputCls} disabled={busy} value={candidate.provider}
                        onChange={event => {
                          const provider = event.target.value;
                          const next = provider === 'adsterra'
                            ? { provider, unitId: unitIds[0] || '' }
                            : provider === 'personal'
                              ? { provider, campaignId: '' }
                              : { provider: 'google' };
                          patchChain(placement, current => current.map((item, position) => position === index ? next : item));
                        }}>
                        {PROVIDERS.map(provider => <option key={provider} value={provider}>{provider}</option>)}
                      </select>
                      {candidate.provider === 'adsterra' && (
                        <select className={inputCls} disabled={busy} value={candidate.unitId || ''}
                          onChange={event => patchChain(placement, current => current.map((item, position) =>
                            position === index ? { ...item, unitId: event.target.value } : item))}>
                          <option value="">Select unit…</option>
                          <option value="auto">Auto - best compatible verified unit</option>
                          {unitIds.map(id => {
                            const unit = units[id];
                            return (
                              <option key={id} value={id}>
                                {unit.label || id} ({id}) {unit.kind}{unit.width ? ` ${unit.width}x${unit.height}` : ''} · {unit.verificationStatus === 'verified' ? (unit.status === 'active' ? 'active' : 'inactive') : `${unit.verificationStatus || 'pending'} (not deliverable)`}
                              </option>
                            );
                          })}
                        </select>
                      )}
                      {candidate.provider === 'personal' && (
                        <select className={inputCls} disabled={busy} value={candidate.campaignId || ''}
                          onChange={event => patchChain(placement, current => current.map((item, position) =>
                            position === index ? { ...item, campaignId: event.target.value } : item))}>
                          <option value="">Any active campaign</option>
                          {campaigns.map(campaign => <option key={campaign.id} value={campaign.id}>{campaign.name} ({campaign.id})</option>)}
                        </select>
                      )}
                      <button className={btnCls} disabled={busy || index === 0}
                        onClick={() => patchChain(placement, current => {
                          if (index === 0) return current;
                          const next = [...current];
                          [next[index - 1], next[index]] = [next[index], next[index - 1]];
                          return next;
                        })}>Up</button>
                      <button className={btnCls} disabled={busy || index === chain.length - 1}
                        onClick={() => patchChain(placement, current => {
                          if (index === current.length - 1) return current;
                          const next = [...current];
                          [next[index + 1], next[index]] = [next[index], next[index + 1]];
                          return next;
                        })}>Down</button>
                      <button className={btnCls} disabled={busy || chain.length <= 1}
                        onClick={() => patchChain(placement, current => current.filter((_, position) => position !== index))}>Remove</button>
                    </div>
                  ))}
                  <button className={btnCls} disabled={busy}
                    onClick={() => patchChain(placement, current => [...current, { provider: 'google' }])}>Add fallback provider</button>
                </div>
                <details className="border-t pt-2">
                  <summary className="cursor-pointer text-sm">Schedule & frequency caps</summary>
                  <div className="space-y-3 pt-2">
                    <ScheduleFields schedule={entry.schedule} disabled={busy}
                      onChange={schedule => patchPlacement(placement, { schedule })} />
                    <FrequencyFields frequency={entry.frequency} disabled={busy}
                      onChange={frequency => patchPlacement(placement, { frequency })} />
                  </div>
                </details>
              </div>
            );
          })}
        </div>
      </div>

      <div className={cardCls}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-lg">Personal Ads creatives & campaigns</h2>
          <div className="flex gap-2">
            <button className={btnCls} disabled={busy} onClick={addCreative}>Add creative</button>
            <button className={btnCls} disabled={busy} onClick={addCampaign}>Add campaign</button>
          </div>
        </div>
        <h3 className="font-medium">Creatives</h3>
        {creatives.length === 0 && <p className="text-sm text-gray-500">No personal creatives.</p>}
        {creatives.map(creative => (
          <div key={creative.id} className="border rounded p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 font-medium">
                <input type="checkbox" disabled={busy} checked={creative.enabled === true}
                  onChange={event => patchCreative(creative.id, { enabled: event.target.checked })} />
                {creative.id}
              </label>
              <button className={btnCls} disabled={busy} onClick={() => removeCreative(creative.id)}>Remove creative</button>
            </div>
            <div className="grid gap-2 md:grid-cols-3">
              <Field label="Name"><input className={inputCls} disabled={busy} value={creative.name || ''}
                onChange={event => patchCreative(creative.id, { name: event.target.value })} /></Field>
              <Field label="Image HTTPS URL"><input className={inputCls} disabled={busy} value={creative.imageUrl || ''}
                onChange={event => patchCreative(creative.id, { imageUrl: event.target.value })} /></Field>
              <Field label="Target URL (optional)"><input className={inputCls} disabled={busy} value={creative.targetUrl || ''}
                onChange={event => patchCreative(creative.id, { targetUrl: event.target.value })} /></Field>
              <Field label="Alt text"><input className={inputCls} disabled={busy} value={creative.alt || ''}
                onChange={event => patchCreative(creative.id, { alt: event.target.value })} /></Field>
              <Field label="Width (0 = natural)"><input className={inputCls} type="number" min="0" max="3000" disabled={busy} value={creative.width || 0}
                onChange={event => patchCreative(creative.id, { width: Number(event.target.value) || 0 })} /></Field>
              <Field label="Height (0 = natural)"><input className={inputCls} type="number" min="0" max="3000" disabled={busy} value={creative.height || 0}
                onChange={event => patchCreative(creative.id, { height: Number(event.target.value) || 0 })} /></Field>
              <Field label="Starts at (ISO UTC)"><input className={inputCls} disabled={busy} value={creative.startsAt || ''}
                onChange={event => patchCreative(creative.id, { startsAt: event.target.value.trim() || null })} /></Field>
              <Field label="Ends at (ISO UTC)"><input className={inputCls} disabled={busy} value={creative.endsAt || ''}
                onChange={event => patchCreative(creative.id, { endsAt: event.target.value.trim() || null })} /></Field>
            </div>
          </div>
        ))}
        <h3 className="font-medium pt-2">Campaigns</h3>
        {campaigns.length === 0 && <p className="text-sm text-gray-500">No personal campaigns.</p>}
        {campaigns.map(campaign => (
          <div key={campaign.id} className="border rounded p-3 space-y-3">
            <div className="grid gap-2 md:grid-cols-3">
              <div className="flex items-end gap-2">
                <label className="inline-flex items-center gap-2 text-sm pb-1">
                  <input type="checkbox" disabled={busy} checked={campaign.enabled === true}
                    onChange={event => patchCampaign(campaign.id, { enabled: event.target.checked })} />
                  Enabled
                </label>
                <Field label={`Campaign (${campaign.id})`}>
                  <input className={inputCls} disabled={busy} value={campaign.name || ''}
                    onChange={event => patchCampaign(campaign.id, { name: event.target.value })} />
                </Field>
              </div>
              <Field label="Placements">
                <select multiple size={4} className={inputCls} disabled={busy} value={campaign.placements || []}
                  onChange={event => patchCampaign(campaign.id, { placements: Array.from(event.target.selectedOptions, option => option.value) })}>
                  {PLACEMENTS.map(placement => <option key={placement} value={placement}>{placement}</option>)}
                </select>
              </Field>
              <Field label="Creatives">
                <select multiple size={4} className={inputCls} disabled={busy} value={campaign.creativeIds || []}
                  onChange={event => patchCampaign(campaign.id, { creativeIds: Array.from(event.target.selectedOptions, option => option.value) })}>
                  {creatives.map(creative => <option key={creative.id} value={creative.id}>{creative.name} ({creative.id})</option>)}
                </select>
              </Field>
            </div>
            <DeviceChecks devices={campaign.devices} disabled={busy}
              onChange={devices => patchCampaign(campaign.id, { devices })} />
            <details className="border-t pt-2">
              <summary className="cursor-pointer text-sm">Campaign schedule & frequency caps</summary>
              <div className="space-y-3 pt-2">
                <ScheduleFields schedule={campaign.schedule} disabled={busy}
                  onChange={schedule => patchCampaign(campaign.id, { schedule })} />
                <FrequencyFields frequency={campaign.frequency} disabled={busy}
                  onChange={frequency => patchCampaign(campaign.id, { frequency })} />
              </div>
            </details>
          </div>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className={cardCls}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold text-lg">Configuration history</h2>
            <button className={btnCls} disabled={busy} onClick={loadHistory}>Load history</button>
          </div>
          {history.length === 0 && <p className="text-sm text-gray-500">Save or load history to inspect versions.</p>}
          {history.map(entry => (
            <div key={entry.version} className="flex flex-wrap items-center justify-between gap-2 border rounded p-2 text-sm">
              <div>
                <strong>Version {entry.version}</strong>
                <div className="text-xs text-gray-500">{entry.savedAt || 'unknown time'}{entry.savedBy ? ` · ${entry.savedBy}` : ''}{entry.rolledBackFrom ? ` · rollback of v${entry.rolledBackFrom}` : ''}</div>
              </div>
              <button className={btnCls} disabled={busy} onClick={() => rollback(entry.version)}>Rollback</button>
            </div>
          ))}
        </div>

        <div className={cardCls}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-lg">Ad analytics (LoggerX)</h2>
            <div className="flex items-center gap-2">
              <select className={inputCls} value={analyticsDays} onChange={event => setAnalyticsDays(Number(event.target.value))}>
                {[7, 14, 30, 60, 90].map(days => <option key={days} value={days}>{days} days</option>)}
              </select>
              <button className={btnCls} disabled={busy} onClick={loadAnalytics}>Load analytics</button>
            </div>
          </div>
          {!analytics && <p className="text-sm text-gray-500">Load request, impression, click and no-fill totals from LoggerX ads events.</p>}
          {analytics && (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                {[
                  ['Requests', analytics.totals?.requests],
                  ['Impressions', analytics.totals?.impressions],
                  ['Clicks', analytics.totals?.clicks],
                  ['No-fill', analytics.totals?.noFill],
                  ['Fill rate %', analytics.totals?.fillRate],
                  ['CTR %', analytics.totals?.ctr],
                  ['Timeouts', analytics.totals?.timeouts]
                ].map(([label, value]) => (
                  <div key={label} className="border rounded p-2">
                    <div className="text-xs text-gray-500">{label}</div>
                    <strong>{value ?? 0}</strong>
                  </div>
                ))}
              </div>
              <div className="overflow-auto">
                <table className="w-full text-xs border">
                  <thead><tr><th className="text-left p-1">Placement</th><th>Req</th><th>Imp</th><th>Click</th><th>No-fill</th></tr></thead>
                  <tbody>
                    {(analytics.byPlacement || []).slice(0, 20).map(row => (
                      <tr key={row.placement} className="border-t">
                        <td className="p-1">{row.placement}</td><td className="text-center">{row.requests}</td>
                        <td className="text-center">{row.impressions}</td><td className="text-center">{row.clicks}</td>
                        <td className="text-center">{row.noFill}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      <p className="text-sm text-gray-600">
        Premium, purchased content, active exam, ad-free subscription and preview protections are enforced before any provider request. A collapsed slot leaves no wrapper, gap, height, border or background. Adsterra token is stored server-side and never returned by the API.
      </p>
    </section>
  );
}
