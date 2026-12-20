// Shared frame geometry for the public carousel, studio preview and Slider Settings.

export const RATIO_PRESETS = {
  '16:9': 16 / 9,
  '21:9': 21 / 9,
  '3:1': 3,
  '2.69:1': 2.69,
  '4:1': 4
};
export const RATIO_OPTIONS = [...Object.keys(RATIO_PRESETS), 'custom'];
export const DEFAULT_RATIO = RATIO_PRESETS['2.69:1'];
export const FRAME_DEVICES = ['desktop', 'laptop', 'tablet'];
const SHADOWS = { none: 'none', soft: '0 12px 30px #0f241c24', strong: '0 18px 44px #0f241c3d' };

const ratioValue = value => {
  const number = Number(value);
  return Number.isFinite(number) && number >= 1 && number <= 6 ? number : 0;
};
const capitalize = value => value.charAt(0).toUpperCase() + value.slice(1);

export function presetRatio(settings = {}) {
  const preset = settings.ratioPreset;
  if (preset === 'custom') return ratioValue(settings.ratioCustom) || DEFAULT_RATIO;
  return RATIO_PRESETS[preset] || DEFAULT_RATIO;
}

export function frameRatio(settings = {}, device = 'desktop') {
  const base = presetRatio(settings);
  if (settings.linkRatios === false && FRAME_DEVICES.includes(device)) {
    return ratioValue(settings['ratio' + capitalize(device)]) || base;
  }
  return base;
}

export function frameSize(width, ratio, minHeight = 0, maxHeight = 0) {
  const raw = width > 0 && ratio > 0 ? width / ratio : 0;
  const height = Math.min(maxHeight || Infinity, Math.max(minHeight || 0, raw));
  return { width, height, ratio: height > 0 ? width / height : ratio };
}

export function deviceGroup(device) {
  return device === 'mobile' ? 'mobile' : device === 'tablet' ? 'tablet' : 'desktop';
}

export function deviceVisible(settings = {}, device) {
  const key = device === 'custom' ? 'showDesktop' : 'show' + capitalize(device);
  return settings[key] !== false;
}

export function navVisibility(settings = {}, device) {
  const group = capitalize(deviceGroup(device));
  return {
    arrows: settings.arrows !== false && settings['navArrows' + group] !== false,
    dots: settings.dots !== false && settings['navDots' + group] !== false
  };
}

// Fit an authoring canvas to the frame ratio, shrinking and centring content
// when the current artboard is taller than the target ratio.
export function shrinkLayout(layout, ratio) {
  const height = Math.round(layout.width / ratio);
  const scale = Math.min(1, height / layout.height);
  const dx = layout.width * (1 - scale) / 2;
  const dy = (height - layout.height * scale) / 2;
  const round = value => Math.round(value * 100) / 100;
  return { ...layout, height, elements: layout.elements.map(element => ({
    ...element, x: round(element.x * scale + dx), y: round(element.y * scale + dy),
    w: round(element.w * scale), h: round(element.h * scale),
    fontSize: Math.max(6, round(element.fontSize * scale)), radius: round(element.radius * scale),
    padding: round(element.padding * scale), border: round(element.border * scale),
    letterSpacing: round(element.letterSpacing * scale), wordSpacing: round(element.wordSpacing * scale),
    outline: round(element.outline * scale)
  })) };
}

// Frame description for a rendered slide. Mobile keeps its own geometry.
export function frameFor(settings = {}, device = 'desktop') {
  if (settings.heightMode === 'fixed') {
    return { fixed: true, height: settings.fixedHeight, ratio: 0, minHeight: 0, maxHeight: settings.fixedHeight };
  }
  if (settings.heightMode === 'auto') return null;
  const ratio = frameRatio(settings, device);
  return { ratio, minHeight: settings.minHeight || 0, maxHeight: settings.maxHeight || 0 };
}

export function sliderStyle(settings = {}, { device = 'desktop', columns = 1, mobile = false } = {}) {
  const widthLimit = settings.layoutMode === 'contained' ? settings.containerWidth || 1280 : settings.maxWidth || 0;
  const gap = settings.gap ?? 12;
  const fixed = settings.heightMode === 'fixed';
  const auto = settings.heightMode === 'auto';
  const minHeight = mobile || fixed ? 0 : settings.minHeight || 0;
  const maxHeight = mobile ? 0 : fixed ? settings.fixedHeight : settings.maxHeight || 0;
  const ratio = frameRatio(settings, device);
  let stageMin;
  if (!mobile && !auto) {
    if (fixed) stageMin = settings.fixedHeight + 'px';
    else {
      const column = '((100cqw - ' + gap * (columns - 1) + 'px) / ' + columns + ')';
      stageMin = 'clamp(' + minHeight + 'px, calc(' + column + ' / ' + ratio + '), ' + (maxHeight || 4000) + 'px)';
    }
  }
  const align = settings.align === 'left' ? '0 auto' : settings.align === 'right' ? 'auto 0' : 'auto';
  return {
    boxSizing: 'border-box',
    maxWidth: widthLimit || undefined,
    marginInline: align,
    marginTop: settings.marginTop || undefined,
    marginBottom: settings.margin,
    padding: settings.padding,
    background: settings.background || undefined,
    border: settings.border + 'px solid ' + settings.borderColor,
    borderRadius: settings.radius,
    '--hs-gap': gap + 'px',
    '--hs-columns': columns,
    '--hs-nav-color': settings.navColor,
    '--hs-nav-fill': settings.navFill,
    '--hs-nav-color-active': settings.dotActiveColor || settings.navColor,
    '--hs-dot-inactive': settings.dotInactiveColor || settings.navColor,
    '--hs-nav-size': (settings.navSize ?? 32) + 'px',
    '--hs-nav-opacity': settings.navOpacity ?? 1,
    '--hs-dot-size': (settings.dotSize ?? 23) + 'px',
    '--hs-dot-gap': (settings.dotGap ?? 2) + 'px',
    '--hs-shadow': SHADOWS[settings.shadow] || 'none',
    '--hs-image-fit': settings.imageFit || undefined,
    '--hs-frame-width': (settings.border * 2 + (settings.padding || 0) * 2) + 'px',
    '--hs-frame-ratio': ratio,
    '--hs-min-height': minHeight ? minHeight + 'px' : '0px',
    '--hs-max-height': maxHeight ? maxHeight + 'px' : '99999px',
    '--hs-fixed-height': fixed ? settings.fixedHeight + 'px' : '0px',
    '--hs-stage-min': stageMin
  };
}
