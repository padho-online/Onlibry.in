import { useEffect, useMemo, useRef, useState } from 'react';
import { Field, Fields, Disclosure } from './Fields';
import { DEVICES, SETTINGS_FIELDS, bannerDeviceAt, layoutAt, mediaIds, validateBanner, validateSettings } from './model';
import { RATIO_PRESETS, deviceVisible, frameFor, frameRatio, navVisibility, sliderStyle } from './frame';
import { MOBILE_PRESETS, mobileGeometry } from './mobile';
import { Banner } from './Banner';
import SliderNav from './SliderNav';
import { useAssetSources } from './assets';
import { labelFor } from './studio-tools';
import { builtInTemplates } from './templates';

const PREVIEWS = [
  ['Desktop', 1440], ['Laptop', 1100], ['Tablet landscape', 1024], ['Tablet portrait', 820],
  ['Mobile landscape', 430], ['Mobile', 390]
];
const cap = value => value.charAt(0).toUpperCase() + value.slice(1);
const pick = names => Object.fromEntries(names.map(name => [name, SETTINGS_FIELDS[name]]));
const mobileRatio = MOBILE_PRESETS.standard.width + ' / ' + MOBILE_PRESETS.standard.height;
const clampWidth = value => Math.min(1920, Math.max(240, Number.isFinite(value) ? value : 390));

function LivePreview({ settings, banner, user }) {
  const [preset, setPreset] = useState('Desktop');
  const [customWidth, setCustomWidth] = useState(1280);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [measured, setMeasured] = useState({ width: 0, height: 0 });
  const host = useRef(null);
  const name = preset === 'Custom' ? 'Custom' : preset;
  const width = preset === 'Custom' ? clampWidth(Number(customWidth))
    : PREVIEWS.find(([label]) => label === name)?.[1] || 1440;
  const device = bannerDeviceAt(banner, width);
  const mobile = width < DEVICES.tablet[2];
  const visible = deviceVisible(settings, device);
  const layout = layoutAt(banner, device);
  const sources = useAssetSources(user, mediaIds(banner).sort().join(','));
  const columns = Math.max(1, Math.min(3, settings[device] || 1));
  const slides = Array.from({ length: columns + 1 }, (_, position) => ({
    id: 'preview-' + position, banner
  }));
  const multiple = slides.length > columns;
  const range = settings.loop ? slides.length : slides.length - columns + 1;
  const position = mobile ? (settings.mobileNavPosition === 'inside' ? 'inside' : 'outside') : settings.navPosition;
  const nav = navVisibility(settings, device);
  const showNav = multiple && (nav.arrows || nav.dots);
  const geometry = mobile ? mobileGeometry(layout, settings, banner.slide,
    'calc((100cqw - ' + settings.gap * (columns - 1) + 'px) / ' + columns + ')') : null;
  const style = {
    ...sliderStyle(settings, { device, columns, mobile }),
    ...(mobile ? { '--hs-mobile-stage-height': geometry.height, '--hs-mobile-ratio': mobileRatio } : {})
  };

  useEffect(() => {
    if (!settings.autoplay || (paused && settings.pauseInteraction) || !multiple || (!settings.loop && index >= range - 1)) return;
    const timer = setTimeout(() => setIndex(value => (value + 1) % range), Math.max(1000, settings.duration));
    return () => clearTimeout(timer);
  }, [settings.autoplay, settings.duration, settings.pauseInteraction, settings.loop, paused, index, multiple, range]);
  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const measure = () => {
      const element = node.querySelector('.hs-banner');
      if (!element) { setMeasured({ width: 0, height: 0 }); return; }
      const rect = element.getBoundingClientRect();
      setMeasured({ width: Math.round(rect.width * 10) / 10, height: Math.round(rect.height * 10) / 10 });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [width, device, mobile, settings, visible]);

  const current = Math.min(index, range - 1);
  const shown = Array.from({ length: columns }, (_, offset) => slides[(current + offset) % slides.length]);
  const navElement = showNav && <SliderNav config={settings} position={position} arrows={nav.arrows} dots={nav.dots}
    list={slides} range={range} index={current}
    onGo={value => {
      const target = settings.loop ? (value + range) % range : value;
      if (target === current) return;
      if (settings.pauseInteraction) setPaused(true);
      setIndex(target);
    }} />;
  const hidden = !visible;
  return <div className="hs-settings-preview">
    <div className="hs-actions hs-preview-controls" role="group" aria-label="Preview viewport">
      {PREVIEWS.map(([label]) => <button type="button" key={label} aria-pressed={preset === label}
        onClick={() => setPreset(label)}>{label}</button>)}
      <label className="hs-custom-preview">Custom width
        <input aria-label="Custom preview width" type="number" min="240" max="1920" value={customWidth}
          onChange={event => { setCustomWidth(event.target.value); setPreset('Custom'); }} /> px</label>
    </div>
    <p className="hs-preview-meta" role="status">
      {width} px · {labelFor(device)}{mobile ? ' layout' : ''} ·
      {hidden ? ' hidden on this device'
        : measured.width ? ' rendered ' + measured.width + ' × ' + measured.height + ' px · ratio '
          + (measured.height ? (measured.width / measured.height).toFixed(2) : '—') + ':1'
          + (!mobile && settings.heightMode === 'responsive' ? ' (configured ' + frameRatio(settings, device).toFixed(2) + ':1)' : '')
          + (settings.heightMode === 'fixed' && !mobile ? ' (fixed height)' : '')
          + (settings.heightMode === 'auto' && !mobile ? ' (auto artboard ratio)' : '')
          : ' measuring…'}
    </p>
    <div className="hs-preview-scroll">
      <div className="hs-preview-viewport" ref={host} style={{ '--hs-preview-width': width + 'px' }}>
        {hidden ? <p className="hs-preview-empty">Turned off in Device visibility for {labelFor(device)}.</p>
          : <section className="hs-slider hs-live-preview" data-mobile={mobile || undefined} data-height={settings.heightMode}
            data-overflow={settings.overflow} data-motion="force" aria-label="Slider settings preview" style={style}>
            {position === 'outside-top' && navElement}
            <div className="hs-slider-window" data-inside={position === 'inside' && Boolean(navElement) || undefined}>
              <div className="hs-slider-stage" style={{ borderRadius: settings.radius }}>
                <div className="hs-slider-frame">
                  {shown.map((slide, offset) => mobile
                    ? <div className="hs-mobile-slot" key={slide.id + offset}><div className="hs-mobile-art"
                      style={{ maxWidth: geometry.maxWidth }}>
                      <Banner banner={slide.banner} layout={layout} sources={sources} editor eager />
                    </div></div>
                    : <Banner key={slide.id + offset} banner={slide.banner} layout={layout} sources={sources} editor eager
                      frame={frameFor(settings, device)} />)}
                </div>
              </div>
              {position === 'inside' && navElement}
            </div>
            {position !== 'inside' && position !== 'outside-top' && navElement}
          </section>}
      </div>
    </div>
  </div>;
}

export default function SettingsPanel({ settings, saved, banner, user, busy, onChange, onSave, onReload, notify }) {
  const templates = useMemo(() => builtInTemplates(), []);
  const [sampleIndex, setSampleIndex] = useState(0);
  const previewBanner = banner || templates[sampleIndex % templates.length]?.content || null;
  const error = useMemo(() => {
    try { validateSettings(settings); return ''; } catch (issue) { return issue.message; }
  }, [settings]);
  const bannerError = useMemo(() => {
    if (!previewBanner) return '';
    try { validateBanner(previewBanner); return ''; } catch (issue) { return issue.message; }
  }, [previewBanner]);
  const dirty = JSON.stringify(settings) !== JSON.stringify(saved);
  const patch = values => onChange(values);
  function setRatioPreset(value) {
    const preset = value === 'custom' ? null : RATIO_PRESETS[value];
    patch(preset
      ? { ratioPreset: value, ratioDesktop: +preset.toFixed(3), ratioLaptop: +preset.toFixed(3), ratioTablet: +preset.toFixed(3) }
      : { ratioPreset: value });
  }
  function resetDefaults() {
    if (!window.confirm('Reset all slider settings to the defaults? Use Restore last saved to bring back the saved settings.')) return;
    patch(validateSettings({}));
  }
  const previewSource = error ? settings : validateSettings(settings);
  return <div className="hs-settings">
    <Disclosure title="Live device preview" initial>
      <p><small>Preview uses {banner ? 'the selected slide' : 'a built-in sample'} and updates as you change any setting below.</small></p>
      {!banner && templates.length > 1 && <div className="hs-actions hs-preview-sample">
        <span>Sample: <strong>{templates[sampleIndex % templates.length]?.name}</strong></span>
        <button type="button" onClick={() => setSampleIndex(value => (value + 1) % templates.length)}>Next sample</button>
      </div>}
      {bannerError ? <p className="hs-warning">Preview unavailable: {bannerError}</p>
        : previewBanner && <LivePreview settings={previewSource} banner={previewBanner} user={user} />}
    </Disclosure>

    <Disclosure title="Responsive dimensions" initial>
      <p><small>Desktop, laptop and tablet layers adapt to the rendered frame. Link their ratios or set each device separately. Mobile uses its own canvas ratio.</small></p>
      <div className="hs-ratio-row">
        <Field name="ratioPreset" field={SETTINGS_FIELDS.ratioPreset} value={settings.ratioPreset} onChange={setRatioPreset} />
        {settings.ratioPreset === 'custom' && <Field name="ratioCustom" field={SETTINGS_FIELDS.ratioCustom}
          value={settings.ratioCustom} onChange={value => patch({ ratioCustom: value })} />}
        <Field name="linkRatios" field={SETTINGS_FIELDS.linkRatios} value={settings.linkRatios}
          onChange={value => patch({ linkRatios: value })} />
      </div>
      {settings.linkRatios === false && <div className="hs-ratio-row">
        {['desktop', 'laptop', 'tablet'].map(device => <Field key={device} name={'ratio' + cap(device)}
          field={SETTINGS_FIELDS['ratio' + cap(device)]} value={settings['ratio' + cap(device)]}
          onChange={value => patch({ ['ratio' + cap(device)]: value })} />)}
      </div>}
      <Fields fields={pick(['heightMode', 'fixedHeight', 'minHeight', 'maxHeight', 'layoutMode', 'containerWidth', 'maxWidth', 'padding', 'margin', 'marginTop', 'gap'])}
        data={settings} onChange={(key, value) => patch({ [key]: value })} />
      <p><small>Ratio presets: 16:9, 21:9, 3:1, 2.69:1, 4:1 or a custom ratio from 1 to 6. Min and max height set to 0 are ignored. Height follows the actual banner width, not the viewport width.</small></p>
    </Disclosure>

    <Disclosure title="Device visibility and columns">
      <Fields fields={pick(['desktop', 'laptop', 'tablet', 'mobile', 'custom'])} data={settings}
        onChange={(key, value) => patch({ [key]: value })} />
      <div className="hs-check-row">
        {['desktop', 'laptop', 'tablet', 'mobile'].map(device => <label key={device}>
          <input type="checkbox" checked={settings['show' + cap(device)] !== false}
            onChange={event => patch({ ['show' + cap(device)]: event.target.checked })} /> Show on {labelFor(device)}
        </label>)}
      </div>
      <p><small>Custom layouts follow desktop visibility. Hidden devices render no slider.</small></p>
    </Disclosure>

    <Disclosure title="Slider behaviour">
      <Fields fields={pick(['autoplay', 'duration', 'transition', 'transitionDuration', 'loop', 'swipe', 'keyboard', 'respectMotion', 'pauseHover', 'pauseTouch', 'pauseInteraction', 'progress', 'order'])}
        data={settings} onChange={(key, value) => patch({ [key]: value })} />
      <p><small>Durations are milliseconds. Pause on interaction stops autoplay after manual navigation. Reduced motion pauses autoplay and animation unless Respect reduced motion is turned off.</small></p>
    </Disclosure>

    <Disclosure title="Navigation controls">
      <Fields fields={pick(['arrows', 'dots', 'navPosition', 'navColor', 'navFill', 'navSize', 'navOpacity', 'dotSize', 'dotGap', 'dotActiveColor', 'dotInactiveColor'])}
        data={settings} onChange={(key, value) => patch({ [key]: value })} />
      <div className="hs-check-row">
        {['desktop', 'tablet', 'mobile'].map(group => <span className="hs-check-group" key={group}>
          <label><input type="checkbox" checked={settings['navArrows' + cap(group)] !== false}
            onChange={event => patch({ ['navArrows' + cap(group)]: event.target.checked })} /> Arrows on {labelFor(group)}</label>
          <label><input type="checkbox" checked={settings['navDots' + cap(group)] !== false}
            onChange={event => patch({ ['navDots' + cap(group)]: event.target.checked })} /> Dots on {labelFor(group)}</label>
        </span>)}
      </div>
      <p><small>Top and bottom place controls inside the banner frame. Outside places them below it; Outside-top places them above it. Laptop follows the desktop navigation group.</small></p>
    </Disclosure>

    <Disclosure title="Advanced appearance">
      <Fields fields={pick(['background', 'align', 'overflow', 'shadow', 'border', 'borderColor', 'imageFit', 'radius'])} data={settings}
        onChange={(key, value) => patch({ [key]: value })} />
      <p><small>Overflow controls the slider container; Clip keeps rounded corners clean. Image fit applies to background media. Radius, border and shadow apply to the slider frame.</small></p>
    </Disclosure>

    <Disclosure title="Mobile layout">
      <Fields fields={pick(['mobileHeight', 'mobileMinHeight', 'mobileMaxHeight', 'mobileNavPosition'])} data={settings}
        onChange={(key, value) => patch({ [key]: value })} />
      <p><small>Mobile height uses each canvas when set to 0. Enter a target height at 390 px or set minimum and maximum rendered heights in pixels. Mobile navigation defaults to Outside.</small></p>
    </Disclosure>

    {error && <p className="hs-warning" role="alert">{error}</p>}
    <div className="hs-actions hs-settings-actions">
      <button className="hs-primary" type="button" disabled={busy || Boolean(error) || !dirty} onClick={() => {
        if (error) { notify(error); return; }
        onSave();
      }}>Save slider settings</button>
      <button type="button" disabled={busy} onClick={() => {
        if (dirty && !window.confirm('Discard unsaved changes and restore the last saved settings?')) return;
        onReload();
      }}>Restore last saved</button>
      <button type="button" disabled={busy} onClick={resetDefaults}>Reset to defaults</button>
      <span role="status" className="hs-settings-state">{dirty ? 'Unsaved changes' : 'Saved settings loaded'}</span>
    </div>
  </div>;
}
