import { useMemo, useState } from 'react';
import { Eye, Layers, Paintbrush, Plus, Trash2 } from 'lucide-react';
import { listPageGroups, getPlacementMeta } from '../core/placementRegistry.js';
import {
  AdPreviewCard,
  Badge,
  Button,
  DeviceChecks,
  Field,
  FrequencyFields,
  Panel,
  ScheduleFields
} from './ui.jsx';
import {
  PREVIEW_PRESETS,
  emptyDevices,
  emptyDimensions,
  emptyFrequency,
  emptySchedule,
  inputCls
} from './constants.js';

const PROVIDERS = [
  ['adsterra', 'Adsterra'],
  ['personal', 'Personal Ads'],
  ['google', 'Google Ad Manager (Legacy)']
];

export default function PagesPlacementsTab({
  config,
  busy,
  onPatchPlacement,
  onOpenCreativeStudio
}) {
  const pageGroups = useMemo(() => listPageGroups(), []);
  const [selectedPageId, setSelectedPageId] = useState(pageGroups[0]?.id || 'home');
  const [previewPlacement, setPreviewPlacement] = useState(null);
  const [previewPreset, setPreviewPreset] = useState(PREVIEW_PRESETS[4]);

  const activePage = pageGroups.find(p => p.id === selectedPageId) || pageGroups[0];
  const units = Object.entries(config.providers?.adsterra?.units || {});
  const campaigns = config.campaigns || [];

  const updateChain = (placementId, nextProviders) => {
    onPatchPlacement(placementId, { providers: nextProviders });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      {/* Page Selector Sidebar */}
      <Panel title="Website Pages" description="Select a page to manage its ad placements in display order.">
        <div className="space-y-1.5">
          {pageGroups.map(page => {
            const enabledCount = page.placements.filter(pid => config.unifiedPlacements?.[pid]?.enabled).length;
            const active = page.id === activePage.id;
            return (
              <button
                key={page.id}
                type="button"
                onClick={() => setSelectedPageId(page.id)}
                className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left transition ${
                  active
                    ? 'border-green-600 bg-green-50 text-green-900'
                    : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold">{page.label}</div>
                  <div className="truncate text-[10px] text-gray-500">{page.route}</div>
                </div>
                <Badge tone={enabledCount > 0 ? 'green' : 'gray'}>
                  {enabledCount}/{page.placements.length}
                </Badge>
              </button>
            );
          })}
        </div>
      </Panel>

      {/* Selected Page Placements */}
      <div className="space-y-4">
        <Panel
          title={activePage.label}
          description={`${activePage.description} Route: ${activePage.route}`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="blue">{activePage.placements.length} placements</Badge>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => activePage.placements.forEach(pid => onPatchPlacement(pid, { enabled: true }))}
              >
                Enable All on Page
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => activePage.placements.forEach(pid => onPatchPlacement(pid, { enabled: false }))}
              >
                Disable All on Page
              </Button>
            </div>
          }
        >
          {(activePage.id === 'mock_tests' || activePage.id === 'quizzes') && (
            <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              <strong>Exam Safety Protection:</strong> Active exam questions, answer options, timers, and submission buttons never show ads. Only pre-start and completed result transitions are eligible.
            </div>
          )}

          <div className="space-y-3">
            {activePage.placements.map((placementId, idx) => {
              const meta = getPlacementMeta(placementId);
              const entry = config.unifiedPlacements?.[placementId] || {
                enabled: false,
                providers: [],
                devices: emptyDevices(),
                dimensions: emptyDimensions(),
                schedule: emptySchedule(),
                frequency: emptyFrequency()
              };
              const chain = entry.providers || [];
              const firstPersonal = chain.find(p => p.provider === 'personal');
              const linkedCampaign = firstPersonal?.campaignId
                ? campaigns.find(c => c.id === firstPersonal.campaignId)
                : campaigns.find(c => (c.placements || []).includes(placementId));
              const linkedCreativeId = linkedCampaign?.creativeIds?.[0] || null;

              return (
                <div key={placementId} className="rounded-xl border border-gray-200 bg-white p-4 shadow-2xs">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-gray-100 text-[10px] font-bold text-gray-600">
                          {idx + 1}
                        </span>
                        <h3 className="text-sm font-bold text-gray-900">{meta?.shortLabel || placementId}</h3>
                        <code className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-600">{placementId}</code>
                        <Badge tone={entry.enabled ? 'green' : 'gray'}>{entry.enabled ? 'Enabled' : 'Disabled'}</Badge>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="secondary"
                        icon={Eye}
                        onClick={() => setPreviewPlacement(previewPlacement === placementId ? null : placementId)}
                      >
                        {previewPlacement === placementId ? 'Hide Preview' : 'Preview'}
                      </Button>
                      <Button
                        variant="ghost"
                        icon={Paintbrush}
                        onClick={() => onOpenCreativeStudio(linkedCreativeId)}
                      >
                        {linkedCreativeId ? 'Edit Creative' : 'Create Personal Ad'}
                      </Button>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1.5 text-xs font-semibold">
                        <input
                          type="checkbox"
                          disabled={busy}
                          checked={entry.enabled === true}
                          onChange={e => onPatchPlacement(placementId, { enabled: e.target.checked })}
                        />
                        Active
                      </label>
                    </div>
                  </div>

                  {/* Provider Fallback Order */}
                  <div className="mt-3 space-y-2 rounded-xl bg-gray-50 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-gray-700">
                        <Layers size={13} /> Advertising Provider Priority (Fallback Order)
                      </span>
                      <Button
                        variant="secondary"
                        icon={Plus}
                        disabled={busy}
                        onClick={() => updateChain(placementId, [...chain, { provider: 'adsterra', unitId: 'auto', devices: emptyDevices() }])}
                      >
                        Add Provider
                      </Button>
                    </div>

                    {chain.length === 0 ? (
                      <p className="text-xs text-gray-500">No providers assigned — this placement stays collapsed.</p>
                    ) : (
                      <div className="space-y-2">
                        {chain.map((step, stepIndex) => (
                          <div key={stepIndex} className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 bg-white p-2">
                            <span className="w-5 text-center text-xs font-bold text-gray-400">#{stepIndex + 1}</span>
                            <select
                              className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs font-medium"
                              disabled={busy}
                              value={step.provider}
                              onChange={e => {
                                const next = [...chain];
                                next[stepIndex] = { ...step, provider: e.target.value };
                                updateChain(placementId, next);
                              }}
                            >
                              {PROVIDERS.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
                            </select>

                            {step.provider === 'adsterra' && (
                              <select
                                className="min-w-[200px] flex-1 rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs"
                                disabled={busy}
                                value={step.unitId || 'auto'}
                                onChange={e => {
                                  const next = [...chain];
                                  next[stepIndex] = { ...step, unitId: e.target.value };
                                  updateChain(placementId, next);
                                }}
                              >
                                <option value="auto">Auto — Best verified unit for container width</option>
                                {units.map(([uid, unit]) => (
                                  <option key={uid} value={uid}>
                                    {unit.label || uid} ({unit.verificationStatus}/{unit.status})
                                  </option>
                                ))}
                              </select>
                            )}

                            {step.provider === 'personal' && (
                              <select
                                className="min-w-[200px] flex-1 rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs"
                                disabled={busy}
                                value={step.campaignId || ''}
                                onChange={e => {
                                  const next = [...chain];
                                  next[stepIndex] = { ...step, campaignId: e.target.value || undefined };
                                  updateChain(placementId, next);
                                }}
                              >
                                <option value="">Any active campaign matching this placement</option>
                                {campaigns.map(c => (
                                  <option key={c.id} value={c.id}>{c.name} ({c.status || (c.enabled ? 'active' : 'paused')})</option>
                                ))}
                              </select>
                            )}

                            <div className="ml-auto flex items-center gap-1">
                              <Button
                                variant="secondary"
                                disabled={busy || stepIndex === 0}
                                onClick={() => {
                                  const next = [...chain];
                                  [next[stepIndex - 1], next[stepIndex]] = [next[stepIndex], next[stepIndex - 1]];
                                  updateChain(placementId, next);
                                }}
                              >
                                Up
                              </Button>
                              <Button
                                variant="secondary"
                                disabled={busy || stepIndex === chain.length - 1}
                                onClick={() => {
                                  const next = [...chain];
                                  [next[stepIndex + 1], next[stepIndex]] = [next[stepIndex], next[stepIndex + 1]];
                                  updateChain(placementId, next);
                                }}
                              >
                                Down
                              </Button>
                              <Button
                                variant="danger"
                                icon={Trash2}
                                disabled={busy}
                                onClick={() => updateChain(placementId, chain.filter((_, i) => i !== stepIndex))}
                              >
                                Remove
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Device Visibility & Dimensions */}
                  <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <p className="mb-1 text-[11px] font-semibold text-gray-600">Visible on Devices</p>
                      <DeviceChecks
                        devices={entry.devices}
                        disabled={busy}
                        onChange={devices => onPatchPlacement(placementId, { devices })}
                      />
                    </div>
                    <div className="flex gap-2">
                      <Field label="Max Width (px, 0=auto)">
                        <input
                          type="number"
                          min="0"
                          max="3000"
                          className={inputCls}
                          style={{ width: 110 }}
                          disabled={busy}
                          value={entry.dimensions?.width ?? 0}
                          onChange={e => onPatchPlacement(placementId, {
                            dimensions: { ...(entry.dimensions || emptyDimensions()), width: Number(e.target.value) || 0 }
                          })}
                        />
                      </Field>
                      <Field label="Max Height (px, 0=auto)">
                        <input
                          type="number"
                          min="0"
                          max="3000"
                          className={inputCls}
                          style={{ width: 110 }}
                          disabled={busy}
                          value={entry.dimensions?.height ?? 0}
                          onChange={e => onPatchPlacement(placementId, {
                            dimensions: { ...(entry.dimensions || emptyDimensions()), height: Number(e.target.value) || 0 }
                          })}
                        />
                      </Field>
                    </div>
                  </div>

                  <details className="mt-3 rounded-lg border border-gray-200 p-2.5 text-xs">
                    <summary className="cursor-pointer font-semibold text-gray-700">Display Schedule & Frequency Caps</summary>
                    <div className="mt-3 space-y-3">
                      <FrequencyFields
                        frequency={entry.frequency}
                        disabled={busy}
                        onChange={frequency => onPatchPlacement(placementId, { frequency })}
                      />
                      <ScheduleFields
                        schedule={entry.schedule}
                        disabled={busy}
                        onChange={schedule => onPatchPlacement(placementId, { schedule })}
                      />
                    </div>
                  </details>

                  {previewPlacement === placementId && (
                    <div className="mt-3 space-y-2 rounded-xl border border-green-200 bg-green-50/40 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-green-900">Placement Preview</span>
                        <div className="flex flex-wrap gap-1">
                          {PREVIEW_PRESETS.map(preset => (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => setPreviewPreset(preset)}
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                previewPreset.id === preset.id ? 'bg-green-600 text-white' : 'bg-white border border-gray-200 text-gray-700'
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <AdPreviewCard
                        config={config}
                        placement={placementId}
                        width={previewPreset.width}
                        height={previewPreset.height}
                        title={`${meta?.shortLabel || placementId} — ${previewPreset.label}`}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Panel>
      </div>
    </div>
  );
}
