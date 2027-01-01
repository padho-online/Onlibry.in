import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, BarChart3, Check, Download, Globe, LayoutDashboard, Layers,
  Monitor, Paintbrush, RefreshCw, RotateCcw, Settings, Shield, Tag, Trash2
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  PDF_INTERVALS,
  PLACEMENTS,
  normalizeConfig,
  parseAdsterraCode,
  validateDeviceProfiles
} from '../../adsmanagerx/config.js';
import { resolveDeviceProfile } from '../../adsmanagerx/core/deviceResolver.js';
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
import {
  AdPreviewCard,
  Badge,
  Button,
  DeviceChecks,
  ErrorBox,
  Field,
  FrequencyFields,
  Panel,
  ScheduleFields,
  Stat,
  SuccessBox
} from '../../adsmanagerx/admin/ui.jsx';
import {
  DEVICES,
  PREVIEW_PRESETS,
  emptyDevices,
  emptyFrequency,
  emptySchedule,
  inputCls
} from '../../adsmanagerx/admin/constants.js';
import CreativeStudio from '../../adsmanagerx/admin/CreativeStudio.jsx';
import PagesPlacementsTab from '../../adsmanagerx/admin/PagesPlacementsTab.jsx';
import SubscriptionRulesTab from '../../adsmanagerx/admin/SubscriptionRulesTab.jsx';

const TABS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'providers', label: 'Ad Providers', icon: Globe },
  { id: 'pages', label: 'Pages & Placements', icon: Layers },
  { id: 'studio', label: 'Creative Studio', icon: Paintbrush },
  { id: 'campaigns', label: 'Campaign Manager', icon: Tag },
  { id: 'devices', label: 'Device & Responsive', icon: Monitor },
  { id: 'subscription', label: 'Subscription & Ad-Free', icon: Shield },
  { id: 'analytics', label: 'Analytics & Reports', icon: BarChart3 },
  { id: 'settings', label: 'Settings & Diagnostics', icon: Settings }
];

function downloadAnalyticsCsv(rows) {
  if (!rows?.length) return;
  const escape = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const headers = ['Placement', 'Requests', 'Impressions', 'Clicks', 'No-Fill', 'Timeouts', 'Fill Rate %', 'CTR %'];
  const lines = [
    headers.map(escape).join(','),
    ...rows.map(r => [r.placement, r.requests, r.impressions, r.clicks, r.noFill, r.timeouts, r.fillRate, r.ctr].map(escape).join(','))
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'adsmanagerx-analytics.csv';
  link.click();
  URL.revokeObjectURL(url);
}

export default function AdsManagerX() {
  const { user } = useAuth();
  const [tab, setTab] = useState('overview');
  const [config, setConfig] = useState(null);
  const [savedSnapshot, setSavedSnapshot] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const [apiTokenInput, setApiTokenInput] = useState('');
  const [adsterraStatus, setAdsterraStatus] = useState(null);
  const [adsterraReport, setAdsterraReport] = useState(null);
  const [newUnitId, setNewUnitId] = useState('');
  const [newUnitCode, setNewUnitCode] = useState('');
  const [unitCodeDrafts, setUnitCodeDrafts] = useState({});
  const [unitVerifyDrafts, setUnitVerifyDrafts] = useState({});

  const [selectedCreativeId, setSelectedCreativeId] = useState(null);
  const [history, setHistory] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [analyticsDays, setAnalyticsDays] = useState(7);

  const [simWidth, setSimWidth] = useState(1440);
  const [simHeight, setSimHeight] = useState(900);
  const [simPlacement, setSimPlacement] = useState('homepage_top');

  const dirty = useMemo(
    () => Boolean(config && savedSnapshot && JSON.stringify(config) !== savedSnapshot),
    [config, savedSnapshot]
  );

  const patchConfig = useCallback(patch => {
    setConfig(prev => (prev ? normalizeConfig({ ...prev, ...patch }) : prev));
  }, []);

  const patchPlacement = useCallback((placement, patch) => {
    setConfig(prev => {
      if (!prev) return prev;
      const current = prev.unifiedPlacements?.[placement] || {};
      const nextUnified = { ...prev.unifiedPlacements, [placement]: { ...current, ...patch } };
      return normalizeConfig({
        ...prev,
        unifiedPlacements: nextUnified,
        placements: Object.fromEntries(PLACEMENTS.map(p => [p, nextUnified[p]?.enabled === true]))
      });
    });
  }, []);

  const patchAdsterra = useCallback(patch => {
    setConfig(prev => (prev ? normalizeConfig({
      ...prev,
      providers: { ...prev.providers, adsterra: { ...prev.providers.adsterra, ...patch } }
    }) : prev));
  }, []);

  const patchDeviceProfile = useCallback((key, patch) => {
    setConfig(prev => (prev ? normalizeConfig({
      ...prev,
      deviceProfiles: {
        ...prev.deviceProfiles,
        [key]: { ...(prev.deviceProfiles?.[key] || {}), ...patch }
      }
    }) : prev));
  }, []);

  const loadAll = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const cfg = await fetchAdConfig(undefined, { fresh: true });
      setConfig(cfg);
      setSavedSnapshot(JSON.stringify(cfg));
      if (user) {
        const [hist, status, stats] = await Promise.all([
          fetchAdConfigHistory(user).catch(() => []),
          fetchAdsterraStatus(user).catch(() => null),
          fetchAdAnalytics(user, analyticsDays).catch(() => null)
        ]);
        setHistory(hist);
        setAdsterraStatus(status?.status || null);
        setAnalytics(stats);
      }
    } catch (e) {
      setError(e?.message || 'Unable to load AdsManagerX settings.');
    } finally {
      setBusy(false);
    }
  }, [user, analyticsDays]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) loadAll();
    });
    return () => { cancelled = true; };
  }, [loadAll]);

  const handleSave = async () => {
    if (!config) return;
    const profileErrors = validateDeviceProfiles(config.deviceProfiles);
    if (profileErrors.length) {
      setError(profileErrors.join(' '));
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const secrets = apiTokenInput.trim() ? { adsterraApiToken: apiTokenInput.trim() } : undefined;
      const saved = await saveAdConfig(user, config, secrets);
      setConfig(saved);
      setSavedSnapshot(JSON.stringify(saved));
      setApiTokenInput('');
      setMessage('Settings saved and published. Changes propagate within ~1 minute.');
      const hist = await fetchAdConfigHistory(user).catch(() => []);
      setHistory(hist);
    } catch (e) {
      setError(e?.message || 'Could not save settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyUnit = (unitId) => {
    const unit = config?.providers?.adsterra?.units?.[unitId];
    if (!unit) return;
    const raw = (unitVerifyDrafts[unitId] || '').trim();
    const parsed = parseAdsterraCode(raw);
    if (!parsed) {
      setError('Could not parse Adsterra GET CODE snippet. Paste the exact HTTPS banner or native code.');
      return;
    }
    if (!adsterraCodeMatchesUnit(parsed, unit)) {
      setError(`Dashboard GET CODE does not match unit "${unitId}" (URL, key/container ID, or dimensions differ).`);
      return;
    }
    patchAdsterra({
      units: {
        ...config.providers.adsterra.units,
        [unitId]: {
          ...unit,
          verificationStatus: 'verified',
          verifiedAt: new Date().toISOString(),
          verifiedBy: user?.email || user?.uid || 'admin',
          source: 'dashboard_match'
        }
      }
    });
    setUnitVerifyDrafts(prev => ({ ...prev, [unitId]: '' }));
    setMessage(`Unit "${unitId}" verified against dashboard GET CODE. Enable it and click Save Changes.`);
    setError('');
  };

  const handleAddOrUpdateUnit = (unitId, rawCode) => {
    const id = unitId.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
    const parsed = parseAdsterraCode(rawCode);
    if (!id || !parsed) {
      setError('Provide a valid Unit ID and exact HTTPS Adsterra GET CODE.');
      return;
    }
    const existing = config.providers.adsterra.units?.[id] || {};
    patchAdsterra({
      units: {
        ...config.providers.adsterra.units,
        [id]: {
          ...existing,
          id,
          label: existing.label || id,
          kind: parsed.kind,
          format: parsed.kind,
          key: parsed.key || '',
          width: parsed.width || 0,
          height: parsed.height || 0,
          scriptUrl: parsed.scriptUrl,
          containerId: parsed.containerId || '',
          status: 'inactive',
          verificationStatus: 'pending',
          devices: existing.devices || emptyDevices(),
          placements: existing.placements || []
        }
      }
    });
    setNewUnitId('');
    setNewUnitCode('');
    setUnitCodeDrafts(prev => ({ ...prev, [id]: '' }));
    setMessage(`Unit "${id}" registered as pending. Verify and activate it, then Save Changes.`);
    setError('');
  };

  if (!config) {
    return (
      <div className="space-y-4">
        <ErrorBox message={error} />
        <Panel title="AdsManagerX V3" description="Loading advertising configuration…" />
      </div>
    );
  }

  const unitsList = Object.entries(config.providers?.adsterra?.units || {});
  const activeUnitsCount = unitsList.filter(([, u]) => u.status === 'active').length;
  const verifiedUnitsCount = unitsList.filter(([, u]) => u.verificationStatus === 'verified').length;
  const enabledPlacementsCount = PLACEMENTS.filter(p => config.unifiedPlacements?.[p]?.enabled).length;
  const activeCampaignsCount = (config.campaigns || []).filter(c => c.enabled).length;
  const profileErrors = validateDeviceProfiles(config.deviceProfiles);
  const simResolved = resolveDeviceProfile(Number(simWidth), Number(simHeight), config.deviceProfiles);

  return (
    <div className="space-y-4">
      {/* SubscriptionX-style Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-gray-900">AdsManagerX</h1>
          <p className="mt-1 text-xs text-gray-500">
            Page-centric ad management, Adsterra & Personal Ads Creative Studio, responsive rules, and SubscriptionX ad-free controls.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {config.killSwitch && <Badge tone="red">Kill Switch Active</Badge>}
          {dirty && <Badge tone="amber">Unsaved Changes</Badge>}
          <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-3 py-1 text-[10px] font-bold uppercase text-green-700">
            <Activity size={12} /> {config.enabled ? 'Ads Live' : 'Ads Paused'}
          </span>
          <Button variant="secondary" icon={RefreshCw} disabled={busy} onClick={loadAll}>
            Reload
          </Button>
          <Button icon={Check} disabled={busy || profileErrors.length > 0} onClick={handleSave}>
            {busy ? 'Saving…' : 'Save Changes'}
          </Button>
        </div>
      </div>

      {/* Pill Navigation */}
      <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {TABS.map(entry => {
          const Icon = entry.icon;
          return (
            <button
              key={entry.id}
              type="button"
              onClick={() => setTab(entry.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                tab === entry.id ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              <Icon size={13} /> {entry.label}
            </button>
          );
        })}
      </div>

      <ErrorBox message={error} />
      <SuccessBox message={message} />

      {/* 1. OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Registered Ad Units" value={unitsList.length} hint={`${verifiedUnitsCount} verified · ${activeUnitsCount} active`} tone="green" />
            <Stat label="Enabled Placements" value={`${enabledPlacementsCount} / ${PLACEMENTS.length}`} hint="Page anchors active" tone="blue" />
            <Stat label="Personal Campaigns" value={activeCampaignsCount} hint={`${(config.creatives || []).length} creatives in Studio`} tone="purple" />
            <Stat label="Ad-Free Subscribers" value={config.subscriptionRules?.hideAllAdsForAdFree !== false ? 'Protected' : 'Custom'} hint="Server-verified via SubscriptionX" tone="amber" />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Advertising Provider Status" description="Active delivery networks and fallback readiness.">
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between rounded-xl border border-gray-200 p-3">
                  <div>
                    <div className="font-bold text-gray-900">Adsterra (Primary Network)</div>
                    <div className="text-gray-500">
                      Domain: {config.providers.adsterra.domain || 'Not set'} · Publisher ID: {config.providers.adsterra.publisherId || 'Not set'}
                    </div>
                  </div>
                  <Badge tone={config.providers.adsterra.enabled ? 'green' : 'gray'}>
                    {config.providers.adsterra.enabled ? 'Enabled' : 'Disabled'}
                  </Badge>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-gray-200 p-3">
                  <div>
                    <div className="font-bold text-gray-900">Personal Ads (Fallback & Promo Cards)</div>
                    <div className="text-gray-500">{(config.creatives || []).length} creatives · {activeCampaignsCount} active campaigns</div>
                  </div>
                  <Badge tone={config.providers.personal.enabled ? 'green' : 'gray'}>
                    {config.providers.personal.enabled ? 'Enabled' : 'Disabled'}
                  </Badge>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-gray-200 p-3">
                  <div>
                    <div className="font-bold text-gray-900">Google Ad Manager (Legacy GPT)</div>
                    <div className="text-gray-500">Network Code: {config.providers.google.networkCode}</div>
                  </div>
                  <Badge tone={config.providers.google.enabled ? 'amber' : 'gray'}>
                    {config.providers.google.enabled ? 'Legacy Active' : 'Disabled'}
                  </Badge>
                </div>
              </div>
            </Panel>

            <Panel title="Configuration Health & Quick Actions" description="Checks derived from your live configuration.">
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between rounded-xl border border-gray-200 p-3">
                  <span>Publisher Reporting API Token</span>
                  <Badge tone={config.providers.adsterra.apiTokenConfigured ? 'green' : 'amber'}>
                    {config.providers.adsterra.apiTokenConfigured ? `Configured (${config.providers.adsterra.apiTokenSource})` : 'Not Configured'}
                  </Badge>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-gray-200 p-3">
                  <span>Zero-Empty-Space Protection</span>
                  <Badge tone="green">Active</Badge>
                </div>
                {config.previewMode && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-800">
                    <strong>Preview Mode is ON:</strong> Adsterra domain verification is bypassed for testing. Turn off in Settings before production traffic.
                  </div>
                )}
                <div className="flex flex-wrap gap-2 pt-2">
                  <Button variant="secondary" onClick={() => setTab('pages')}>Manage Pages & Placements</Button>
                  <Button variant="secondary" onClick={() => setTab('studio')}>Open Creative Studio</Button>
                  <Button variant="secondary" onClick={() => setTab('subscription')}>Test Subscription Rules</Button>
                </div>
              </div>
            </Panel>
          </div>
        </div>
      )}

      {/* 2. AD PROVIDERS */}
      {tab === 'providers' && (
        <div className="space-y-4">
          <Panel title="Adsterra Account & Reporting" description="Configure your approved domain, Publisher ID, allowed script hosts, and server-side reporting sync.">
            <div className="grid gap-3 md:grid-cols-3">
              <label className="flex items-center gap-2 rounded-xl border border-gray-200 p-3 text-xs font-semibold">
                <input type="checkbox" disabled={busy} checked={config.providers.adsterra.enabled}
                  onChange={e => patchAdsterra({ enabled: e.target.checked })} />
                Enable Adsterra Network
              </label>
              <label className="flex items-center gap-2 rounded-xl border border-gray-200 p-3 text-xs font-semibold">
                <input type="checkbox" disabled={busy} checked={config.providers.personal.enabled}
                  onChange={e => patchConfig({ providers: { ...config.providers, personal: { enabled: e.target.checked } } })} />
                Enable Personal Ads
              </label>
              <label className="flex items-center gap-2 rounded-xl border border-gray-200 p-3 text-xs font-semibold">
                <input type="checkbox" disabled={busy} checked={config.providers.google.enabled}
                  onChange={e => patchConfig({ providers: { ...config.providers, google: { ...config.providers.google, enabled: e.target.checked } } })} />
                Enable Legacy Google GPT
              </label>
            </div>

            <div className="mt-3 grid gap-3 md:grid-cols-3">
              <Field label="Publisher ID (Account ID)">
                <input className={inputCls} disabled={busy} value={config.providers.adsterra.publisherId || ''}
                  onChange={e => patchAdsterra({ publisherId: e.target.value })} />
              </Field>
              <Field label="Approved Domain">
                <input className={inputCls} disabled={busy} value={config.providers.adsterra.domain || ''}
                  onChange={e => patchAdsterra({ domain: e.target.value })} />
              </Field>
              <Field label="Allowed Script Hosts (comma-separated)">
                <input className={inputCls} disabled={busy}
                  value={(config.providers.adsterra.allowedScriptHosts || []).join(', ')}
                  onChange={e => patchAdsterra({ allowedScriptHosts: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })} />
              </Field>
            </div>

            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <Field
                label="Publisher API Token (write-only)"
                hint={config.providers.adsterra.apiTokenConfigured
                  ? `Token configured via ${config.providers.adsterra.apiTokenSource}. Leave blank to keep existing.`
                  : 'Enter your Adsterra Publisher API token (stored server-side only).'}
              >
                <input type="password" className={inputCls} disabled={busy} placeholder="Paste new token to update…"
                  value={apiTokenInput} onChange={e => setApiTokenInput(e.target.value)} />
              </Field>
              <div className="flex flex-wrap items-end gap-2">
                <Button variant="secondary" disabled={busy} onClick={async () => {
                  setBusy(true); setError('');
                  try { const res = await syncAdsterra(user); setAdsterraStatus(res.status || res); setMessage('Adsterra domain sync completed.'); }
                  catch (e) { setError(e.message); } finally { setBusy(false); }
                }}>Sync Adsterra</Button>
                <Button variant="secondary" disabled={busy} onClick={async () => {
                  setBusy(true); setError('');
                  try { const res = await fetchAdsterraStats(user, { days: 7 }); setAdsterraReport(res); setMessage('Adsterra report loaded.'); }
                  catch (e) { setError(e.message); } finally { setBusy(false); }
                }}>Load Adsterra Report</Button>
                <Button variant="danger" disabled={busy} onClick={async () => {
                  if (!window.confirm('Clear stored Adsterra API token from Firestore?')) return;
                  setBusy(true);
                  try { await clearAdsterraToken(user); await loadAll(); setMessage('Stored token cleared.'); }
                  catch (e) { setError(e.message); } finally { setBusy(false); }
                }}>Clear Stored Token</Button>
              </div>
            </div>

            {adsterraStatus && (
              <div className="mt-3 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs">
                <strong>Sync Status:</strong> {adsterraStatus.lastSyncOk ? 'Connected' : 'Error'} · Domains: {(adsterraStatus.domains || []).join(', ') || 'None'}
              </div>
            )}
            {adsterraReport && (
              <div className="mt-3 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs">
                <strong>Adsterra 7-Day Report:</strong> {JSON.stringify(adsterraReport.summary || adsterraReport.totals || 'Loaded')}
              </div>
            )}
          </Panel>

          <Panel title={`Adsterra Units (${unitsList.length})`} description="Verify units against Adsterra dashboard GET CODE before activating.">
            <div className="space-y-3">
              {unitsList.map(([id, unit]) => (
                <div key={id} className="rounded-xl border border-gray-200 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-sm text-gray-900">{unit.label || id}</strong>
                      <code className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px]">{id}</code>
                      <Badge tone={unit.verificationStatus === 'verified' ? 'green' : 'amber'}>{unit.verificationStatus}</Badge>
                      <Badge tone={unit.status === 'active' ? 'green' : 'gray'}>{unit.status}</Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 font-semibold">
                        <input
                          type="checkbox"
                          disabled={busy || unit.verificationStatus !== 'verified'}
                          checked={unit.status === 'active'}
                          onChange={e => patchAdsterra({
                            units: { ...config.providers.adsterra.units, [id]: { ...unit, status: e.target.checked ? 'active' : 'inactive' } }
                          })}
                        />
                        Active
                      </label>
                      <Button variant="danger" icon={Trash2} disabled={busy} onClick={() => {
                        if (!window.confirm(`Remove unit "${id}"?`)) return;
                        const next = { ...config.providers.adsterra.units };
                        delete next[id];
                        patchAdsterra({ units: next });
                      }}>Remove</Button>
                    </div>
                  </div>
                  <div className="mt-1 text-gray-500">
                    Format: {unit.kind} {unit.width ? `(${unit.width}×${unit.height})` : ''} · Script: {unit.scriptUrl}
                  </div>
                  <details className="mt-2">
                    <summary className="cursor-pointer font-semibold text-gray-700">Verify GET CODE / Edit Devices & Placements</summary>
                    <div className="mt-2 space-y-2">
                      <DeviceChecks devices={unit.devices} disabled={busy} onChange={devices => patchAdsterra({
                        units: { ...config.providers.adsterra.units, [id]: { ...unit, devices } }
                      })} />
                      <div className="flex gap-2">
                        <textarea className={inputCls} rows={2} placeholder="Paste exact Adsterra GET CODE to verify match…"
                          value={unitVerifyDrafts[id] || ''}
                          onChange={e => setUnitVerifyDrafts(p => ({ ...p, [id]: e.target.value }))} />
                        <Button variant="secondary" disabled={busy} onClick={() => handleVerifyUnit(id)}>Verify Match</Button>
                      </div>
                      <div className="flex gap-2">
                        <textarea className={inputCls} rows={2} placeholder="Paste replacement GET CODE (resets to pending)…"
                          value={unitCodeDrafts[id] || ''}
                          onChange={e => setUnitCodeDrafts(p => ({ ...p, [id]: e.target.value }))} />
                        <Button variant="secondary" disabled={busy} onClick={() => handleAddOrUpdateUnit(id, unitCodeDrafts[id] || '')}>Replace</Button>
                      </div>
                    </div>
                  </details>
                </div>
              ))}
            </div>

            <div className="mt-4 grid gap-2 rounded-xl border border-dashed border-gray-300 p-3 md:grid-cols-[200px_1fr_auto]">
              <input className={inputCls} placeholder="New Unit ID (e.g. banner_top)" value={newUnitId} onChange={e => setNewUnitId(e.target.value)} />
              <input className={inputCls} placeholder="Paste exact Adsterra GET CODE…" value={newUnitCode} onChange={e => setNewUnitCode(e.target.value)} />
              <Button variant="secondary" disabled={busy} onClick={() => handleAddOrUpdateUnit(newUnitId, newUnitCode)}>Add Unit</Button>
            </div>

            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs">
              <strong className="text-amber-900">Quarantined Entries ({QUARANTINED_ADSTERRA_ENTRIES.length})</strong>
              <p className="text-amber-800">Unverified or intrusive URLs (Smartlink / Popunder) are quarantined and never executed.</p>
              <ul className="mt-1 list-disc pl-5 text-amber-800">
                {QUARANTINED_ADSTERRA_ENTRIES.map(q => <li key={q.id}><code>{q.url}</code> — {q.reason}</li>)}
              </ul>
            </div>
          </Panel>
        </div>
      )}

      {/* 3. PAGES & PLACEMENTS */}
      {tab === 'pages' && (
        <PagesPlacementsTab
          config={config}
          busy={busy}
          onPatchPlacement={patchPlacement}
          onOpenCreativeStudio={creativeId => {
            if (creativeId) setSelectedCreativeId(creativeId);
            setTab('studio');
          }}
        />
      )}

      {/* 4. CREATIVE STUDIO */}
      {tab === 'studio' && (
        <CreativeStudio
          config={config}
          busy={busy}
          selectedCreativeId={selectedCreativeId}
          onSelectCreative={setSelectedCreativeId}
          onChangeCreatives={creatives => patchConfig({ creatives })}
          onChangeCampaigns={campaigns => patchConfig({ campaigns })}
        />
      )}

      {/* 5. CAMPAIGN MANAGER */}
      {tab === 'campaigns' && (
        <Panel
          title="Campaign Manager"
          description="Group creatives, target pages/placements, set priority, rotation, schedules, and frequency caps."
          actions={
            <Button disabled={busy} onClick={() => {
              const id = `campaign_${Date.now().toString(36)}`;
              patchConfig({
                campaigns: [...(config.campaigns || []), {
                  id,
                  name: `Campaign ${(config.campaigns || []).length + 1}`,
                  status: 'active',
                  enabled: true,
                  priority: 50,
                  rotation: 'sequential',
                  subscriptionEligibility: 'all',
                  placements: ['homepage_top'],
                  creativeIds: [],
                  devices: emptyDevices(),
                  schedule: emptySchedule(),
                  frequency: emptyFrequency()
                }]
              });
            }}>New Campaign</Button>
          }
        >
          {(config.campaigns || []).length === 0 ? (
            <p className="text-xs text-gray-500">No Personal Ads campaigns yet. Click <strong>New Campaign</strong> to create one.</p>
          ) : (
            <div className="space-y-3">
              {(config.campaigns || []).map((campaign, idx) => (
                <div key={campaign.id} className="space-y-3 rounded-xl border border-gray-200 p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <strong className="text-sm text-gray-900">{campaign.name}</strong>
                      <Badge tone={campaign.status === 'active' || campaign.enabled ? 'green' : 'gray'}>
                        {campaign.status || (campaign.enabled ? 'active' : 'paused')}
                      </Badge>
                    </div>
                    <Button variant="danger" icon={Trash2} disabled={busy} onClick={() => {
                      if (!window.confirm(`Delete campaign "${campaign.name}"?`)) return;
                      patchConfig({ campaigns: config.campaigns.filter((_, i) => i !== idx) });
                    }}>Delete</Button>
                  </div>

                  <div className="grid gap-3 md:grid-cols-4">
                    <Field label="Campaign Name">
                      <input className={inputCls} disabled={busy} value={campaign.name}
                        onChange={e => {
                          const next = [...config.campaigns];
                          next[idx] = { ...campaign, name: e.target.value };
                          patchConfig({ campaigns: next });
                        }} />
                    </Field>
                    <Field label="Status">
                      <select className={inputCls} disabled={busy} value={campaign.status || (campaign.enabled ? 'active' : 'paused')}
                        onChange={e => {
                          const next = [...config.campaigns];
                          next[idx] = { ...campaign, status: e.target.value, enabled: e.target.value === 'active' };
                          patchConfig({ campaigns: next });
                        }}>
                        <option value="active">Active</option>
                        <option value="paused">Paused</option>
                        <option value="draft">Draft</option>
                        <option value="archived">Archived</option>
                      </select>
                    </Field>
                    <Field label="Priority (1–100)">
                      <input type="number" min="1" max="100" className={inputCls} disabled={busy} value={campaign.priority ?? 50}
                        onChange={e => {
                          const next = [...config.campaigns];
                          next[idx] = { ...campaign, priority: Number(e.target.value) || 50 };
                          patchConfig({ campaigns: next });
                        }} />
                    </Field>
                    <Field label="Visitor Eligibility">
                      <select className={inputCls} disabled={busy} value={campaign.subscriptionEligibility || 'all'}
                        onChange={e => {
                          const next = [...config.campaigns];
                          next[idx] = { ...campaign, subscriptionEligibility: e.target.value };
                          patchConfig({ campaigns: next });
                        }}>
                        <option value="all">All Eligible Visitors</option>
                        <option value="free_only">Free Visitors Only</option>
                        <option value="non_ad_free">Non-Ad-Free Users</option>
                      </select>
                    </Field>
                  </div>

                  <DeviceChecks devices={campaign.devices} disabled={busy} onChange={devices => {
                    const next = [...config.campaigns];
                    next[idx] = { ...campaign, devices };
                    patchConfig({ campaigns: next });
                  }} />

                  <details className="rounded-lg border border-gray-200 p-2.5">
                    <summary className="cursor-pointer font-semibold text-gray-700">Target Placements, Schedule & Frequency</summary>
                    <div className="mt-3 space-y-3">
                      <div className="flex flex-wrap gap-1.5">
                        {PLACEMENTS.map(pid => (
                          <label key={pid} className="inline-flex items-center gap-1 rounded border border-gray-200 px-2 py-1 text-[11px]">
                            <input
                              type="checkbox"
                              disabled={busy}
                              checked={(campaign.placements || []).includes(pid)}
                              onChange={e => {
                                const next = [...config.campaigns];
                                const set = new Set(campaign.placements || []);
                                if (e.target.checked) set.add(pid); else set.delete(pid);
                                next[idx] = { ...campaign, placements: [...set] };
                                patchConfig({ campaigns: next });
                              }}
                            />
                            {pid}
                          </label>
                        ))}
                      </div>
                      <FrequencyFields frequency={campaign.frequency} disabled={busy} onChange={frequency => {
                        const next = [...config.campaigns];
                        next[idx] = { ...campaign, frequency };
                        patchConfig({ campaigns: next });
                      }} />
                      <ScheduleFields schedule={campaign.schedule} disabled={busy} onChange={schedule => {
                        const next = [...config.campaigns];
                        next[idx] = { ...campaign, schedule };
                        patchConfig({ campaigns: next });
                      }} />
                    </div>
                  </details>
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}

      {/* 6. DEVICE & RESPONSIVE */}
      {tab === 'devices' && (
        <div className="space-y-4">
          <Panel title="Responsive Device Profiles" description="Configure viewport breakpoints and caps for Mobile, Tablet, Laptop, and Desktop.">
            {profileErrors.length > 0 && <ErrorBox message={profileErrors.join(' ')} />}
            <div className="grid gap-3 md:grid-cols-2">
              {DEVICES.map(([key, label]) => {
                const profile = config.deviceProfiles?.[key] || {};
                return (
                  <div key={key} className="space-y-2 rounded-xl border border-gray-200 p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <strong className="text-sm text-gray-900">{label}</strong>
                      <label className="inline-flex items-center gap-1.5 font-semibold">
                        <input type="checkbox" disabled={busy} checked={profile.enabled !== false}
                          onChange={e => patchDeviceProfile(key, { enabled: e.target.checked })} />
                        Enabled
                      </label>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="Min Viewport Width (px)">
                        <input type="number" className={inputCls} disabled={busy} value={profile.minWidth ?? 0}
                          onChange={e => patchDeviceProfile(key, { minWidth: Number(e.target.value) || 0 })} />
                      </Field>
                      <Field label="Max Viewport Width (blank = ∞)">
                        <input type="number" className={inputCls} disabled={busy} value={profile.maxWidth ?? ''}
                          onChange={e => patchDeviceProfile(key, { maxWidth: e.target.value === '' ? null : Number(e.target.value) })} />
                      </Field>
                    </div>
                  </div>
                );
              })}
            </div>
          </Panel>

          <Panel title="Breakpoint Simulator" description="Preview how any placement adapts across screen sizes without executing third-party scripts.">
            <div className="mb-3 flex flex-wrap gap-1.5">
              {PREVIEW_PRESETS.map(preset => (
                <Button key={preset.id} variant="secondary" onClick={() => { setSimWidth(preset.width); setSimHeight(preset.height); }}>
                  {preset.label} ({preset.width}×{preset.height})
                </Button>
              ))}
            </div>
            <div className="mb-3 grid gap-3 md:grid-cols-3">
              <Field label="Viewport Width (px)">
                <input type="number" className={inputCls} value={simWidth} onChange={e => setSimWidth(Number(e.target.value) || 320)} />
              </Field>
              <Field label="Viewport Height (px)">
                <input type="number" className={inputCls} value={simHeight} onChange={e => setSimHeight(Number(e.target.value) || 568)} />
              </Field>
              <Field label="Placement">
                <select className={inputCls} value={simPlacement} onChange={e => setSimPlacement(e.target.value)}>
                  {PLACEMENTS.map(p => <option key={p} value={p}>{p}</option>)}
                </select>
              </Field>
            </div>
            <p className="mb-2 text-xs text-gray-600">
              Resolved Profile: <strong>{simResolved.id || 'None'}</strong> ({simResolved.orientation})
            </p>
            <AdPreviewCard config={config} placement={simPlacement} width={Number(simWidth) || 320} height={Number(simHeight) || 568} />
          </Panel>
        </div>
      )}

      {/* 7. SUBSCRIPTION & AD-FREE */}
      {tab === 'subscription' && (
        <SubscriptionRulesTab
          config={config}
          busy={busy}
          onPatchSubscriptionRules={patch => patchConfig({
            subscriptionRules: { ...(config.subscriptionRules || {}), ...patch }
          })}
        />
      )}

      {/* 8. ANALYTICS & REPORTS */}
      {tab === 'analytics' && (
        <Panel
          title="Analytics & Reports (LoggerX)"
          description="Internal placement delivery metrics from LoggerX. Revenue and CPM remain sourced only from verified Adsterra reporting."
          actions={
            <>
              <select className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs" value={analyticsDays}
                onChange={e => setAnalyticsDays(Number(e.target.value) || 7)}>
                <option value={7}>Last 7 days</option>
                <option value={30}>Last 30 days</option>
                <option value={90}>Last 90 days</option>
              </select>
              <Button variant="secondary" icon={Download} onClick={() => downloadAnalyticsCsv(analytics?.byPlacement || [])}>
                Export CSV
              </Button>
            </>
          }
        >
          {!analytics ? (
            <p className="text-xs text-gray-500">Analytics data unavailable or loading.</p>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <Stat label="Requests" value={analytics.totals?.requests ?? 0} tone="blue" />
                <Stat label="Impressions" value={analytics.totals?.impressions ?? 0} tone="green" />
                <Stat label="Clicks" value={analytics.totals?.clicks ?? 0} tone="purple" />
                <Stat label="No-Fill" value={analytics.totals?.noFill ?? 0} tone="amber" />
                <Stat label="Fill Rate" value={`${analytics.totals?.fillRate ?? 0}%`} tone="green" />
                <Stat label="CTR" value={`${analytics.totals?.ctr ?? 0}%`} tone="blue" />
              </div>

              <div className="overflow-x-auto rounded-xl border border-gray-200">
                <table className="min-w-full text-left text-xs">
                  <thead className="bg-gray-50 text-[10px] uppercase tracking-wide text-gray-500">
                    <tr>
                      <th className="px-3 py-2 font-bold">Placement</th>
                      <th className="px-3 py-2 font-bold">Requests</th>
                      <th className="px-3 py-2 font-bold">Impressions</th>
                      <th className="px-3 py-2 font-bold">Clicks</th>
                      <th className="px-3 py-2 font-bold">No-Fill</th>
                      <th className="px-3 py-2 font-bold">Fill Rate</th>
                      <th className="px-3 py-2 font-bold">CTR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 bg-white">
                    {(analytics.byPlacement || []).map(row => (
                      <tr key={row.placement} className="hover:bg-gray-50">
                        <td className="px-3 py-2 font-medium text-gray-900">{row.placement}</td>
                        <td className="px-3 py-2">{row.requests}</td>
                        <td className="px-3 py-2">{row.impressions}</td>
                        <td className="px-3 py-2">{row.clicks}</td>
                        <td className="px-3 py-2">{row.noFill}</td>
                        <td className="px-3 py-2">{row.fillRate}%</td>
                        <td className="px-3 py-2">{row.ctr}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Panel>
      )}

      {/* 9. SETTINGS & DIAGNOSTICS */}
      {tab === 'settings' && (
        <div className="space-y-4">
          <Panel title="Global Delivery & Emergency Controls" description="Master switches, PDF reader interval, provider timeout, and emergency kill switch.">
            <div className="grid gap-3 md:grid-cols-2">
              <label className="flex items-center gap-2 rounded-xl border border-gray-200 p-3 text-xs font-semibold">
                <input type="checkbox" disabled={busy} checked={config.enabled === true}
                  onChange={e => patchConfig({ enabled: e.target.checked })} />
                Master Advertisements Enabled
              </label>
              <label className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50/60 p-3 text-xs font-semibold text-red-800">
                <input type="checkbox" disabled={busy} checked={config.killSwitch === true}
                  onChange={e => patchConfig({ killSwitch: e.target.checked })} />
                Emergency Kill Switch (Force Collapse All Ads Immediately)
              </label>
              <label className="flex items-center gap-2 rounded-xl border border-gray-200 p-3 text-xs font-semibold">
                <input type="checkbox" disabled={busy} checked={config.previewMode === true}
                  onChange={e => patchConfig({ previewMode: e.target.checked })} />
                Preview Mode (Bypass Adsterra domain check for testing only)
              </label>
              <div className="grid grid-cols-2 gap-2">
                <Field label="PDF Reader Page Interval">
                  <select className={inputCls} disabled={busy} value={config.pdfInterval}
                    onChange={e => patchConfig({ pdfInterval: Number(e.target.value) })}>
                    {PDF_INTERVALS.map(n => <option key={n} value={n}>Every {n} pages</option>)}
                  </select>
                </Field>
                <Field label="Provider Timeout (ms)">
                  <input type="number" min="1000" max="15000" className={inputCls} disabled={busy}
                    value={config.settings?.providerTimeoutMs ?? 8000}
                    onChange={e => patchConfig({ settings: { providerTimeoutMs: Number(e.target.value) || 8000 } })} />
                </Field>
              </div>
            </div>
          </Panel>

          <Panel title="Configuration Version History & Rollback" description="Restore any previously saved configuration snapshot.">
            {history.length === 0 ? (
              <p className="text-xs text-gray-500">No version history snapshots recorded yet.</p>
            ) : (
              <div className="space-y-2">
                {history.map(item => (
                  <div key={item.version} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 p-3 text-xs">
                    <div>
                      <strong>Version {item.version}</strong> · {item.savedAt} · by {item.savedBy}
                    </div>
                    <Button variant="secondary" icon={RotateCcw} disabled={busy} onClick={async () => {
                      if (!window.confirm(`Rollback to Version ${item.version}?`)) return;
                      setBusy(true); setError('');
                      try {
                        const restored = await rollbackAdConfig(user, item.version);
                        setConfig(restored);
                        setSavedSnapshot(JSON.stringify(restored));
                        setMessage(`Rolled back to Version ${item.version}.`);
                      } catch (e) { setError(e.message); } finally { setBusy(false); }
                    }}>Rollback</Button>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
