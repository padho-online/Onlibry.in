import { useState } from 'react';
import { Copy, ImagePlus, Plus, Trash2 } from 'lucide-react';
import { Badge, Button, Field, Panel, PersonalCreativePreview } from './ui.jsx';
import { inputCls } from './constants.js';

const DEVICE_PREVIEW_SIZES = [
  { id: 'mobile', label: 'Mobile (390px)', width: 390 },
  { id: 'tablet', label: 'Tablet (768px)', width: 768 },
  { id: 'laptop', label: 'Laptop (1280px)', width: 1280 },
  { id: 'desktop', label: 'Desktop (1440px)', width: 1440 }
];

const DEFAULT_CREATIVE = {
  name: 'New Promo Banner',
  status: 'active',
  enabled: true,
  creativeType: 'banner_card',
  imageUrl: '',
  mobileImageUrl: '',
  targetUrl: 'https://onlibry.in/subscriptionx',
  alt: '',
  headline: 'Unlock Ad-Free Study & All Mock Tests',
  description: 'Get unlimited access to all PDFs, Books, and full-length mock tests.',
  ctaText: 'Explore Plans',
  bgColor: '#f0fdf4',
  gradientEnd: '#dcfce7',
  gradientAngle: 135,
  textColor: '#14532d',
  ctaBgColor: '#16a34a',
  ctaTextColor: '#ffffff',
  fontFamily: 'inherit',
  textAlign: 'left',
  contentPosition: 'left',
  imageFit: 'cover',
  focalX: 50,
  focalY: 50,
  borderRadius: 12,
  borderColor: '#bbf7d0',
  borderWidth: 1,
  overlayOpacity: 0,
  layoutVariant: 'split',
  width: 728,
  height: 0,
  startsAt: null,
  endsAt: null
};

export default function CreativeStudio({
  config,
  busy,
  selectedCreativeId,
  onSelectCreative,
  onChangeCreatives,
  onChangeCampaigns
}) {
  const creatives = config.creatives || [];
  const campaigns = config.campaigns || [];
  const [mode, setMode] = useState('simple');
  const [previewDevice, setPreviewDevice] = useState('desktop');

  const activeId = creatives.some(c => c.id === selectedCreativeId)
    ? selectedCreativeId
    : (creatives[0]?.id || null);
  const selected = creatives.find(c => c.id === activeId) || null;

  const patchCreative = (patch) => {
    if (!selected) return;
    onChangeCreatives(creatives.map(item => {
      if (item.id !== selected.id) return item;
      const next = { ...item, ...patch };
      if (patch.status !== undefined) next.enabled = patch.status === 'active';
      return next;
    }));
  };

  const nextCreativeId = () => {
    let idx = creatives.length + 1;
    const ids = new Set(creatives.map(c => c.id));
    while (ids.has(`creative_${idx}`)) idx += 1;
    return `creative_${idx}`;
  };

  const addCreative = () => {
    const id = nextCreativeId();
    const next = { id, ...DEFAULT_CREATIVE, name: `Creative ${creatives.length + 1}` };
    onChangeCreatives([...creatives, next]);
    onSelectCreative(id);
  };

  const duplicateCreative = () => {
    if (!selected) return;
    const id = nextCreativeId();
    const copy = { ...selected, id, name: `${selected.name} (Copy)`, status: 'draft', enabled: false };
    onChangeCreatives([...creatives, copy]);
    onSelectCreative(id);
  };

  const deleteCreative = () => {
    if (!selected) return;
    if (!window.confirm(`Delete creative "${selected.name}"? This will also remove it from campaigns.`)) return;
    onChangeCreatives(creatives.filter(item => item.id !== selected.id));
    onChangeCampaigns(campaigns.map(c => ({
      ...c,
      creativeIds: (c.creativeIds || []).filter(cid => cid !== selected.id)
    })));
    onSelectCreative(null);
  };

  const toggleCampaignLink = (campaignId) => {
    if (!selected) return;
    onChangeCampaigns(campaigns.map(campaign => {
      if (campaign.id !== campaignId) return campaign;
      const list = campaign.creativeIds || [];
      const exists = list.includes(selected.id);
      return {
        ...campaign,
        creativeIds: exists ? list.filter(id => id !== selected.id) : [...list, selected.id]
      };
    }));
  };

  const currentDevicePreview = DEVICE_PREVIEW_SIZES.find(d => d.id === previewDevice) || DEVICE_PREVIEW_SIZES[3];

  return (
    <div className="space-y-4">
      <Panel
        title="Creative Studio (Personal Ads)"
        description="Design image banners and rich promotional cards with live responsive previews across Mobile, Tablet, Laptop, and Desktop."
        actions={
          <>
            <div className="inline-flex rounded-lg border border-gray-200 bg-gray-100 p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setMode('simple')}
                className={`rounded-md px-2.5 py-1 ${mode === 'simple' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-600'}`}
              >
                Simple
              </button>
              <button
                type="button"
                onClick={() => setMode('advanced')}
                className={`rounded-md px-2.5 py-1 ${mode === 'advanced' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-600'}`}
              >
                Advanced
              </button>
            </div>
            <Button icon={Plus} disabled={busy} onClick={addCreative}>New Creative</Button>
          </>
        }
      >
        <div className="mb-4 flex flex-wrap gap-2">
          {creatives.length === 0 ? (
            <div className="w-full rounded-xl border border-dashed border-gray-300 p-6 text-center text-xs text-gray-500">
              No Personal Ads creatives yet. Click <strong>New Creative</strong> to build your first banner or promotional card.
            </div>
          ) : (
            creatives.map(item => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectCreative(item.id)}
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  selected?.id === item.id
                    ? 'border-green-600 bg-green-50 text-green-900'
                    : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                }`}
              >
                <span>{item.name}</span>
                <Badge tone={item.status === 'active' ? 'green' : item.status === 'paused' ? 'amber' : 'gray'}>
                  {item.status || (item.enabled ? 'active' : 'paused')}
                </Badge>
              </button>
            ))
          )}
        </div>

        {selected && (
          <div className="grid gap-4 lg:grid-cols-[340px_1fr_280px]">
            {/* Left Panel: Editable Properties */}
            <div className="space-y-3 rounded-xl border border-gray-200 bg-gray-50/70 p-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wide text-gray-600">Properties</h3>
                <div className="flex gap-1">
                  <Button variant="secondary" icon={Copy} disabled={busy} onClick={duplicateCreative}>Duplicate</Button>
                  <Button variant="danger" icon={Trash2} disabled={busy} onClick={deleteCreative}>Delete</Button>
                </div>
              </div>

              <Field label="Creative Name">
                <input className={inputCls} disabled={busy} value={selected.name || ''}
                  onChange={e => patchCreative({ name: e.target.value })} />
              </Field>

              <div className="grid grid-cols-2 gap-2">
                <Field label="Format">
                  <select className={inputCls} disabled={busy} value={selected.creativeType || 'banner_card'}
                    onChange={e => patchCreative({ creativeType: e.target.value })}>
                    <option value="banner_card">Promo Card (Text + Image + CTA)</option>
                    <option value="image">Pure Image Banner</option>
                  </select>
                </Field>
                <Field label="Status">
                  <select className={inputCls} disabled={busy} value={selected.status || 'active'}
                    onChange={e => patchCreative({ status: e.target.value })}>
                    <option value="active">Active</option>
                    <option value="draft">Draft</option>
                    <option value="paused">Paused</option>
                    <option value="archived">Archived</option>
                  </select>
                </Field>
              </div>

              <Field label="Desktop / Primary Image URL (HTTPS or /path)" hint="Supports PNG, JPG, GIF, WebP. Leave blank for text-only Promo Card.">
                <div className="flex gap-1">
                  <input className={inputCls} disabled={busy} placeholder="https://..." value={selected.imageUrl || ''}
                    onChange={e => patchCreative({ imageUrl: e.target.value })} />
                  {selected.imageUrl && (
                    <Button variant="secondary" disabled={busy} onClick={() => patchCreative({ imageUrl: '' })}>Clear</Button>
                  )}
                </div>
              </Field>

              <Field label="Mobile Image URL (optional)">
                <input className={inputCls} disabled={busy} placeholder="https://... (optional mobile variant)"
                  value={selected.mobileImageUrl || ''}
                  onChange={e => patchCreative({ mobileImageUrl: e.target.value })} />
              </Field>

              <Field label="Destination URL (CTA Link)">
                <input className={inputCls} disabled={busy} placeholder="https://onlibry.in/..." value={selected.targetUrl || ''}
                  onChange={e => patchCreative({ targetUrl: e.target.value })} />
              </Field>

              {(selected.creativeType || 'banner_card') === 'banner_card' && (
                <>
                  <Field label="Layout Variant">
                    <select className={inputCls} disabled={busy} value={selected.layoutVariant || 'card'}
                      onChange={e => patchCreative({ layoutVariant: e.target.value })}>
                      <option value="split">Split (Image + Content)</option>
                      <option value="card">Stacked Card</option>
                      <option value="overlay">Background Image + Overlay</option>
                      <option value="compact">Compact Horizontal Bar</option>
                    </select>
                  </Field>
                  <Field label="Headline">
                    <input className={inputCls} disabled={busy} value={selected.headline || ''}
                      onChange={e => patchCreative({ headline: e.target.value })} />
                  </Field>
                  <Field label="Description">
                    <textarea className={inputCls} rows={2} disabled={busy} value={selected.description || ''}
                      onChange={e => patchCreative({ description: e.target.value })} />
                  </Field>
                  <Field label="CTA Button Text">
                    <input className={inputCls} disabled={busy} placeholder="Learn More" value={selected.ctaText || ''}
                      onChange={e => patchCreative({ ctaText: e.target.value })} />
                  </Field>
                </>
              )}

              {mode === 'advanced' && (
                <div className="space-y-2 border-t border-gray-200 pt-2">
                  <p className="text-[11px] font-bold uppercase text-gray-500">Styling & Framing</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Background">
                      <input type="color" className="h-8 w-full rounded border border-gray-300" disabled={busy}
                        value={selected.bgColor || '#ffffff'} onChange={e => patchCreative({ bgColor: e.target.value })} />
                    </Field>
                    <Field label="Gradient End (optional)">
                      <input className={inputCls} disabled={busy} placeholder="#dcfce7" value={selected.gradientEnd || ''}
                        onChange={e => patchCreative({ gradientEnd: e.target.value })} />
                    </Field>
                    <Field label="Text Color">
                      <input type="color" className="h-8 w-full rounded border border-gray-300" disabled={busy}
                        value={selected.textColor || '#111827'} onChange={e => patchCreative({ textColor: e.target.value })} />
                    </Field>
                    <Field label="CTA Button Color">
                      <input type="color" className="h-8 w-full rounded border border-gray-300" disabled={busy}
                        value={selected.ctaBgColor || '#16a34a'} onChange={e => patchCreative({ ctaBgColor: e.target.value })} />
                    </Field>
                    <Field label="Text Alignment">
                      <select className={inputCls} disabled={busy} value={selected.textAlign || 'left'}
                        onChange={e => patchCreative({ textAlign: e.target.value })}>
                        <option value="left">Left</option>
                        <option value="center">Center</option>
                        <option value="right">Right</option>
                      </select>
                    </Field>
                    <Field label="Image Fit">
                      <select className={inputCls} disabled={busy} value={selected.imageFit || 'cover'}
                        onChange={e => patchCreative({ imageFit: e.target.value })}>
                        <option value="cover">Cover</option>
                        <option value="contain">Contain</option>
                      </select>
                    </Field>
                    <Field label="Border Radius (px)">
                      <input type="number" min="0" max="48" className={inputCls} disabled={busy}
                        value={selected.borderRadius ?? 12} onChange={e => patchCreative({ borderRadius: Number(e.target.value) || 0 })} />
                    </Field>
                    <Field label="Overlay Opacity (%)">
                      <input type="number" min="0" max="90" className={inputCls} disabled={busy}
                        value={selected.overlayOpacity ?? 0} onChange={e => patchCreative({ overlayOpacity: Number(e.target.value) || 0 })} />
                    </Field>
                    <Field label="Focal X (%)">
                      <input type="number" min="0" max="100" className={inputCls} disabled={busy}
                        value={selected.focalX ?? 50} onChange={e => patchCreative({ focalX: Number(e.target.value) || 50 })} />
                    </Field>
                    <Field label="Focal Y (%)">
                      <input type="number" min="0" max="100" className={inputCls} disabled={busy}
                        value={selected.focalY ?? 50} onChange={e => patchCreative({ focalY: Number(e.target.value) || 50 })} />
                    </Field>
                  </div>
                </div>
              )}
            </div>

            {/* Center Panel: Live Creative Preview */}
            <div className="flex flex-col space-y-3 rounded-xl border border-gray-200 bg-gray-100/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-700">
                  <ImagePlus size={14} /> Live Responsive Preview
                </span>
                <div className="flex flex-wrap gap-1">
                  {DEVICE_PREVIEW_SIZES.map(d => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setPreviewDevice(d.id)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                        previewDevice === d.id ? 'bg-green-600 text-white' : 'bg-white text-gray-700 border border-gray-200'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex min-h-[260px] flex-1 items-center justify-center overflow-auto rounded-xl border border-dashed border-gray-300 bg-white p-4">
                <div style={{ width: '100%', maxWidth: `${currentDevicePreview.width}px` }}>
                  <PersonalCreativePreview creative={selected} device={previewDevice} maxWidth={currentDevicePreview.width} />
                </div>
              </div>
              <p className="text-[11px] text-gray-500">
                Simulated container max-width: {currentDevicePreview.width}px. Remember to click <strong>Save Changes</strong> in the header to persist edits.
              </p>
            </div>

            {/* Right Panel: Dimensions, Schedule & Campaigns */}
            <div className="space-y-3 rounded-xl border border-gray-200 bg-gray-50/70 p-3">
              <h3 className="text-xs font-bold uppercase tracking-wide text-gray-600">Dimensions & Publishing</h3>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Max Width (px)">
                  <input type="number" min="0" max="3000" className={inputCls} disabled={busy}
                    value={selected.width || 0} onChange={e => patchCreative({ width: Number(e.target.value) || 0 })} />
                </Field>
                <Field label="Min Height (px)">
                  <input type="number" min="0" max="3000" className={inputCls} disabled={busy}
                    value={selected.height || 0} onChange={e => patchCreative({ height: Number(e.target.value) || 0 })} />
                </Field>
              </div>
              <Field label="Alt Text">
                <input className={inputCls} disabled={busy} value={selected.alt || ''}
                  onChange={e => patchCreative({ alt: e.target.value })} />
              </Field>
              <Field label="Start Date (UTC ISO, optional)">
                <input className={inputCls} disabled={busy} placeholder="2026-01-01T00:00:00Z"
                  value={selected.startsAt || ''} onChange={e => patchCreative({ startsAt: e.target.value.trim() || null })} />
              </Field>
              <Field label="End Date (UTC ISO, optional)">
                <input className={inputCls} disabled={busy} placeholder="2026-12-31T23:59:59Z"
                  value={selected.endsAt || ''} onChange={e => patchCreative({ endsAt: e.target.value.trim() || null })} />
              </Field>

              <div className="border-t border-gray-200 pt-2">
                <p className="mb-1.5 text-xs font-semibold text-gray-700">Assigned Campaigns</p>
                {campaigns.length === 0 ? (
                  <p className="text-[11px] text-gray-500">Create a campaign in Campaign Manager to deliver this creative.</p>
                ) : (
                  <div className="space-y-1">
                    {campaigns.map(campaign => (
                      <label key={campaign.id} className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs">
                        <input
                          type="checkbox"
                          disabled={busy}
                          checked={(campaign.creativeIds || []).includes(selected.id)}
                          onChange={() => toggleCampaignLink(campaign.id)}
                        />
                        <span className="truncate font-medium text-gray-800">{campaign.name}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
}
