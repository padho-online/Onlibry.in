import { MOBILE_PRESETS, fitInheritedMobile, optimizeMobileLayout } from './mobile.js';

// Desktop, laptop and tablet share the 2.69:1 frame ratio of the laptop layout.
export const DEVICES = { desktop: [1440, 535, 1280], laptop: [1024, 381, 1024], tablet: [768, 286, 768],
  mobile: [MOBILE_PRESETS.standard.width, MOBILE_PRESETS.standard.height, 0] };
export const MAX_SLIDES = 40;
export const MAX_ELEMENTS = 60;
export const BANNER_LIMIT_KIB = 800;
export const MAX_BYTES = BANNER_LIMIT_KIB * 1024;
export const FONTS = { system: 'system-ui, sans-serif', sans: 'Arial, sans-serif', serif: 'Georgia, serif', mono: 'Consolas, monospace', inter: 'Inter, system-ui, sans-serif' };
export const TYPES = ['heading', 'paragraph', 'rich', 'image', 'button', 'link', 'icon', 'svg', 'shape', 'badge', 'divider', 'card', 'countdown', 'video', 'pattern', 'container', 'variable', 'qr'];
export const ID = /^[a-zA-Z0-9_-]{1,120}$/;
export const ASSET = /^[a-f0-9]{64}$/;
export const OFFICIAL_LOGO = '/favicon.png';
export const inlineLinkId = (elementId, index) => elementId.slice(0, 115) + '_r' + index;
const COLOR = /^#[\da-f]{6}([\da-f]{2})?$/i;
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/;
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const motion = ['none', 'fade', 'rise', 'slide', 'zoom'];

export function safeUrl(value, media = false) {
  // Reject characters browsers may otherwise normalize before navigation.
  // eslint-disable-next-line no-control-regex
  if (typeof value !== 'string' || /[\s\\\u0000-\u001f\u007f]/u.test(value)) return '';
  if (/^\/(?!\/)/.test(value) && !/^\/(?:%2f|%5c)/i.test(value)) return value;
  if (!media && /^#[\w-]+$/.test(value)) return value;
  try {
    const url = new URL(value);
    if ((url.protocol === 'https:' || (!media && url.protocol === 'http:')) && !url.username && !url.password && /^https?:\/\//i.test(value)) return url.href;
  } catch { /* An incomplete URL cannot be used. */ }
  return '';
}

const str = (base = '', max = 240, regex) => ({ type: 'text', base, max, regex });
const num = (base, min, max) => ({ type: 'number', base, min, max });
const bool = (base = false) => ({ type: 'checkbox', base });
const pick = (base, ...options) => ({ type: 'select', base, options });
const color = (base = '') => ({ type: 'color', base });
const url = (media = false) => ({ type: 'url', media, base: '' });
const date = () => ({ ...str('', 40, ISO), instant: true });
const placement = {
  x: num(24, -4096, 4096), y: num(24, -4096, 4096),
  w: num(260, 1, 4096), h: num(55, 1, 2400), rotation: num(0, -360, 360),
  hidden: bool(), locked: bool(), group: str('', 120, ID), opacity: num(1, 0, 1),
  animation: pick('none', ...motion), duration: num(600, 50, 8000), delay: num(0, 0, 8000),
  easing: pick('ease-out', 'ease', 'ease-in', 'ease-out', 'ease-in-out', 'linear')
};
const gradient = {
  gradient: pick('none', 'none', 'linear', 'radial', 'conic'), gradientEnd: color('#059669'),
  gradientAngle: num(135, 0, 360)
};
const appearance = {
  color: color('#ffffff'), fill: color(), ...gradient, radius: num(0, 0, 400),
  border: num(0, 0, 40), borderColor: color('#ffffff'), borderStyle: pick('solid', 'solid', 'dashed', 'dotted'),
  shadow: pick('none', 'none', 'soft', 'strong', 'glow'), padding: num(0, 0, 100)
};
const typography = {
  font: pick('system', ...Object.keys(FONTS)), fontSize: num(24, 6, 400), weight: num(600, 100, 900),
  italic: bool(), underline: bool(), strike: bool(),
  align: pick('left', 'left', 'center', 'right', 'justify'),
  vertical: pick('center', 'start', 'center', 'end'),
  letterSpacing: num(0, -8, 30), wordSpacing: num(0, -8, 40), lineHeight: num(1.15, .7, 3),
  wrap: pick('wrap', 'wrap', 'nowrap', 'balance'), overflow: pick('clip', 'clip', 'ellipsis', 'visible'),
  transform: pick('none', 'none', 'uppercase', 'lowercase', 'capitalize'),
  textShadow: pick('none', 'none', 'soft', 'strong', 'glow'), outline: num(0, 0, 4),
  outlineColor: color('#000000'), textGradient: color()
};
const media = {
  src: url(true), asset: str('', 64, ASSET), alt: str('', 300), fit: pick('cover', 'cover', 'contain', 'fill'),
  focalX: num(50, 0, 100), focalY: num(50, 0, 100), flipX: bool(), flipY: bool(),
  mask: pick('none', 'none', 'circle', 'ellipse', 'diamond', 'hexagon'),
  blur: num(0, 0, 24), brightness: num(100, 0, 250), contrast: num(100, 0, 250), saturation: num(100, 0, 300)
};
const link = { href: url(), newTab: bool(), label: str('', 160) };
const button = {
  variant: pick('solid', 'solid', 'outline', 'ghost', 'gradient'), icon: str('', 16), iconPosition: pick('before', 'before', 'after'),
  widthMode: pick('fixed', 'fixed', 'auto', 'full'), hoverColor: color(), hoverFill: color(), focusColor: color(), focusFill: color(),
  activeColor: color(), activeFill: color(), interaction: pick('none', 'none', 'lift', 'scale')
};
export const ELEMENT_FIELDS = {
  Placement: placement, Appearance: appearance, Typography: typography, Media: media, Link: link, Button: button,
  Content: { name: str('', 100), text: { ...str('', 3000), multiline: true }, target: date(),
    pattern: pick('dots', 'dots', 'lines', 'checks'), shape: pick('rectangle', 'rectangle', 'ellipse', 'triangle', 'diamond') }
};
export const BACKGROUND_FIELDS = {
  fill: color('#12372d'), ...gradient, ...media, opacity: num(1, 0, 1),
  kind: pick('color', 'color', 'image', 'video', 'pattern'), pattern: pick('dots', 'dots', 'lines', 'checks')
};
export const LAYOUT_FIELDS = { width: num(1440, 240, 3200), height: num(420, 100, 1600), minViewport: num(1600, 0, 3840), padding: num(0, 0, 100) };
export const SCHEDULE_FIELDS = {
  start: date(), end: date(), timezone: str('Asia/Kolkata', 80),
  dailyStart: str('', 5, TIME), dailyEnd: str('', 5, TIME),
  audience: pick('all', 'all', 'guest', 'signed-in', 'subscriber', 'non-subscriber'),
  priority: num(0, -1000, 1000)
};
const mobileHeight = () => num(0, 0, 1600);
export const SLIDE_FIELDS = { ...link, duration: num(0, 0, 60000), transitionDuration: num(0, 0, 5000), mobileHeight: mobileHeight(),
  transition: pick('inherit', 'inherit', 'slide', 'fade', 'zoom', 'crossfade', 'none') };
export const SETTINGS_FIELDS = {
  autoplay: bool(true), duration: num(5000, 1000, 60000), transitionDuration: num(500, 50, 5000),
  transition: pick('slide', 'slide', 'fade', 'zoom', 'crossfade', 'none'),
  loop: bool(true), swipe: bool(true), keyboard: bool(true), respectMotion: bool(true),
  pauseHover: bool(true), pauseTouch: bool(true), pauseInteraction: bool(true),
  progress: bool(), order: pick('manual', 'manual', 'priority', 'random'),
  heightMode: pick('responsive', 'responsive', 'fixed', 'auto'), fixedHeight: num(320, 100, 2400),
  linkRatios: bool(true), ratioPreset: pick('2.69:1', '16:9', '21:9', '3:1', '2.69:1', '4:1', 'custom'),
  ratioCustom: num(2.69, 1, 6), ratioDesktop: num(2.69, 1, 6), ratioLaptop: num(2.69, 1, 6), ratioTablet: num(2.69, 1, 6),
  minHeight: num(0, 0, 1600), maxHeight: num(0, 0, 2400),
  layoutMode: pick('full', 'full', 'contained'), containerWidth: num(1280, 240, 3200), maxWidth: num(0, 0, 3200),
  desktop: num(1, 1, 3), laptop: num(1, 1, 3), tablet: num(1, 1, 3), mobile: num(1, 1, 2), custom: num(1, 1, 3),
  showDesktop: bool(true), showLaptop: bool(true), showTablet: bool(true), showMobile: bool(true),
  mobileNavPosition: pick('outside', 'outside', 'inside'), mobileHeight: mobileHeight(), mobileMinHeight: mobileHeight(), mobileMaxHeight: mobileHeight(),
  arrows: bool(true), dots: bool(true),
  navPosition: pick('bottom', 'bottom', 'top', 'outside', 'outside-top'),
  navColor: color('#ffffff'), navFill: color('#15231dbf'), navSize: num(32, 16, 64), navOpacity: num(1, 0, 1),
  dotSize: num(23, 8, 48), dotGap: num(2, 0, 24), dotActiveColor: color(''), dotInactiveColor: color(''),
  navArrowsDesktop: bool(true), navArrowsTablet: bool(true), navArrowsMobile: bool(true),
  navDotsDesktop: bool(true), navDotsTablet: bool(true), navDotsMobile: bool(true),
  background: color(''), shadow: pick('none', 'none', 'soft', 'strong'), overflow: pick('clip', 'clip', 'visible'),
  imageFit: pick('cover', 'cover', 'contain', 'fill'),
  align: pick('center', 'center', 'left', 'right'),
  margin: num(24, 0, 100), marginTop: num(0, 0, 100), padding: num(0, 0, 50), gap: num(12, 0, 40),
  border: num(0, 0, 20), borderColor: color('#cbd5e1'), radius: num(14, 0, 100)
};

export function defaults(fields) {
  return Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.base]));
}

function invalid(path, message) { throw new Error(path + ' — ' + message); }
function record(input, path) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid(path, 'expected an object');
  return input;
}

function readFields(input, fields, path, extra = []) {
  record(input, path);
  for (const key of Object.keys(input)) {
    if (!Object.hasOwn(fields, key) && !extra.includes(key)) invalid(path + '.' + key, 'unknown field');
  }
  const result = defaults(fields);
  for (const [key, field] of Object.entries(fields)) {
    if (!Object.hasOwn(input, key)) continue;
    const value = input[key];
    const where = path + '.' + key;
    switch (field.type) {
      case 'checkbox': if (typeof value !== 'boolean') invalid(where, 'expected true or false'); break;
      case 'number':
        if (typeof value !== 'number' || !Number.isFinite(value) || value < field.min || value > field.max)
          invalid(where, 'expected a number from ' + field.min + ' to ' + field.max);
        break;
      case 'select': if (!field.options.includes(value)) invalid(where, 'choose ' + field.options.join(', ')); break;
      case 'color': if (value !== '' && (typeof value !== 'string' || !COLOR.test(value))) invalid(where, 'use #RRGGBB or #RRGGBBAA'); break;
      case 'url': if (value !== '' && !safeUrl(value, field.media)) invalid(where, 'use an HTTPS URL or a site path'); break;
      default:
        if (typeof value !== 'string' || value.length > field.max || (value && field.regex && !field.regex.test(value))
          || (value && field.instant && !Number.isFinite(Date.parse(value)))) invalid(where, 'invalid text, identifier, or ISO timestamp with timezone');
    }
    result[key] = value;
  }
  return result;
}

const allElementFields = Object.assign({}, ...Object.values(ELEMENT_FIELDS));

export function newElement(type, values = {}) {
  const style = {
    heading: { fontSize: 48, weight: 800, h: 82, w: 365 }, paragraph: { fontSize: 18, weight: 400 },
    button: { fill: '#ffffff', color: '#064e3b', fontSize: 16, radius: 10, w: 160, h: 46, align: 'center', padding: 8 },
    image: { w: 160, h: 120 }, svg: { w: 160, h: 120 }, video: { w: 200, h: 120 },
    qr: { w: 100, h: 100, fit: 'contain' },
    shape: { fill: '#059669', w: 130, h: 100 }, badge: { fill: '#166534', radius: 12, fontSize: 13, align: 'center', w: 110, h: 28 },
    divider: { fill: '#ffffff', w: 180, h: 2 }, card: { fill: '#172b26', radius: 12, padding: 16, h: 100 },
    pattern: { w: 220, h: 160 }, container: { border: 1, radius: 10, w: 240, h: 140 }
  };
  return { id: crypto.randomUUID(), type, ...defaults(allElementFields), ...style[type],
    text: ['heading', 'paragraph', 'rich', 'button', 'link', 'badge', 'card', 'variable'].includes(type) ? type[0].toUpperCase() + type.slice(1) : '', ...values };
}

const runFields = { text: str('', 1000), href: url(), newTab: bool(), bold: bool(), italic: bool(),
  underline: bool(), strike: bool(), color: color() };

export function emptyLayout(device = 'desktop') {
  const [width, height, minViewport] = DEVICES[device] || [1600, 595, 1600];
  return { width, height, minViewport, padding: 0, backgrounds: [defaults(BACKGROUND_FIELDS)], elements: [] };
}

export function layoutFields(device) {
  const { width, height, minViewport } = emptyLayout(device);
  return { ...LAYOUT_FIELDS, width: { ...LAYOUT_FIELDS.width, base: width }, height: { ...LAYOUT_FIELDS.height, base: height },
    minViewport: { ...LAYOUT_FIELDS.minViewport, base: minViewport } };
}

export function blankBanner(title = 'Untitled banner') {
  return { schemaVersion: 2, title, layouts: { desktop: emptyLayout() }, slide: defaults(SLIDE_FIELDS),
    schedule: { ...defaults(SCHEDULE_FIELDS), devices: [] }, fallbacks: {} };
}

export function validateSettings(value) {
  const settings = readFields(value, SETTINGS_FIELDS, 'settings');
  for (const device of [...Object.keys(DEVICES), 'custom']) {
    if (!Number.isInteger(settings[device])) invalid('settings.' + device, 'enter a whole number');
  }
  for (const field of ['mobileHeight', 'mobileMinHeight', 'mobileMaxHeight', 'minHeight', 'maxHeight']) {
    if (settings[field] && settings[field] < 80) invalid('settings.' + field, 'use 0 or at least 80 pixels');
  }
  for (const [low, high] of [['mobileMinHeight', 'mobileMaxHeight'], ['minHeight', 'maxHeight']]) {
    if (settings[high] && settings[low] > settings[high]) invalid('settings.' + high, 'maximum must be at least the minimum');
  }
  return settings;
}

export function validateBanner(input, publish = false) {
  record(input, 'banner');
  if (new TextEncoder().encode(JSON.stringify(input)).length > MAX_BYTES)
    invalid('banner', 'configuration exceeds ' + BANNER_LIMIT_KIB + ' KiB');
  for (const key of Object.keys(input)) {
    if (!['schemaVersion', 'title', 'layouts', 'slide', 'schedule', 'fallbacks'].includes(key)) invalid(key, 'unknown banner field');
  }
  if (input.schemaVersion !== 2) invalid('schemaVersion', 'use version 2');
  if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 120) invalid('title', 'enter 1–120 characters');
  const layouts = {};
  for (const [device, layout] of Object.entries(record(input.layouts, 'layouts'))) {
    const path = 'layouts.' + device;
    if (!Object.hasOwn(DEVICES, device) && device !== 'custom') invalid(path, 'unknown device');
    const normalized = readFields(layout, layoutFields(device), path, ['backgrounds', 'elements']);
    if (device === 'custom' && normalized.minViewport < 240) invalid(path + '.minViewport', 'enter a breakpoint of 240 px or wider');
    normalized.minViewport = device === 'custom' ? normalized.minViewport : DEVICES[device][2];
    if (!Array.isArray(layout.backgrounds) || layout.backgrounds.length > 6) invalid(path, 'use up to 6 backgrounds');
    normalized.backgrounds = layout.backgrounds.map((bg, index) => readFields(bg, BACKGROUND_FIELDS, path + '.backgrounds.' + index));
    if (!Array.isArray(layout.elements) || layout.elements.length > MAX_ELEMENTS) invalid(path, 'use up to ' + MAX_ELEMENTS + ' elements');
    const seen = new Set();
    normalized.elements = layout.elements.map((element, index) => {
      const where = path + '.elements.' + index;
      const fields = readFields(element, allElementFields, where, ['id', 'type', 'runs']);
      if (typeof element.id !== 'string' || !ID.test(element.id) || seen.has(element.id)) invalid(where, 'element IDs must be unique');
      if (!TYPES.includes(element.type)) invalid(where, 'unknown element type');
      seen.add(element.id);
      const runs = element.runs ?? [];
      if (!Array.isArray(runs) || runs.length > 24) invalid(where, 'use up to 24 rich-text runs');
      const result = { ...fields, id: element.id, type: element.type,
        ...(runs.length ? { runs: runs.map((run, i) => readFields(run, runFields, where + '.runs.' + i)) } : {}) };
      if (publish && !result.hidden) {
        if (['image', 'svg', 'qr'].includes(result.type) && (!result.alt.trim() || !(result.src || result.asset))) invalid(where, 'visible images need a source and alt text');
        if (result.type === 'video' && (!result.src || !result.alt.trim())) invalid(where, 'video needs a URL and accessible label');
        if (['link', 'button'].includes(result.type) && (!result.href || !(result.label.trim() || result.text.trim()))) invalid(where, 'link needs a destination and label');
        if (result.type === 'countdown' && !result.target) invalid(where, 'countdown needs a target timestamp');
        if (result.href && result.runs?.some(run => run.href)) invalid(where, 'remove the outer link or the inline links');
      }
      return result;
    });
    if (publish && normalized.backgrounds.some(bg => (bg.kind === 'image' && !(bg.src || bg.asset)) || (bg.kind === 'video' && !bg.src)))
      invalid(path + '.backgrounds', 'media backgrounds need a source');
    layouts[device] = normalized;
  }
  if (!layouts.desktop) invalid('layouts.desktop', 'desktop is the base layout');
  const slide = readFields(input.slide ?? {}, SLIDE_FIELDS, 'slide');
  if (slide.mobileHeight && slide.mobileHeight < 80) invalid('slide.mobileHeight', 'use 0 or at least 80 pixels');
  const schedule = readFields(input.schedule ?? {}, SCHEDULE_FIELDS, 'schedule', ['devices']);
  schedule.devices = input.schedule?.devices ?? [];
  if (!Array.isArray(schedule.devices) || schedule.devices.length > 5 || schedule.devices.some(device => !Object.hasOwn(DEVICES, device) && device !== 'custom'))
    invalid('schedule.devices', 'choose supported devices');
  try { new Intl.DateTimeFormat('en', { timeZone: schedule.timezone }); } catch { invalid('schedule.timezone', 'use an IANA timezone such as Asia/Kolkata'); }
  if (schedule.start && schedule.end && Date.parse(schedule.end) <= Date.parse(schedule.start)) invalid('schedule.end', 'expiry must follow the start');
  if (Boolean(schedule.dailyStart) !== Boolean(schedule.dailyEnd)) invalid('schedule', 'enter both daily window times');
  const fallbacks = record(input.fallbacks ?? {}, 'fallbacks');
  if (Object.entries(fallbacks).length > 24 || Object.entries(fallbacks).some(([key, value]) => !/^[a-zA-Z]+\.[a-zA-Z]+$/.test(key) || typeof value !== 'string' || value.length > 120))
    invalid('fallbacks', 'use at most 24 variable keys with text fallbacks');
  const banner = { schemaVersion: 2, title: input.title.trim(), layouts, slide, schedule, fallbacks };
  if (new TextEncoder().encode(JSON.stringify(banner)).length > MAX_BYTES)
    invalid('banner', 'normalized configuration exceeds ' + BANNER_LIMIT_KIB + ' KiB');
  return banner;
}

export function deviceAt(width, customMinimum = Infinity) {
  if (width >= customMinimum) return 'custom';
  return Object.keys(DEVICES).find(device => width >= DEVICES[device][2]) || 'mobile';
}

export function bannerDeviceAt(banner, width) {
  const custom = banner?.layouts.custom;
  const hasArtwork = custom?.elements.some(element => !element.hidden && (element.opacity ?? 1) > 0) ||
    custom?.backgrounds.some(layer => {
      if ((layer.opacity ?? 1) <= 0) return false;
      if (layer.kind === 'image' || layer.kind === 'video') return Boolean(layer.asset || layer.src);
      return layer.kind === 'pattern' || Boolean(layer.gradient && layer.gradient !== 'none') ||
        Boolean(layer.fill && layer.fill !== BACKGROUND_FIELDS.fill.base);
    });
  return deviceAt(width, hasArtwork ? custom.minViewport : undefined);
}

export function adaptLayout(source, device, stack = true) {
  if (device === 'mobile') return optimizeMobileLayout(source) || fitInheritedMobile(source);
  const target = emptyLayout(device);
  // The laptop, tablet and desktop artboards share one ratio, so content scales
  // proportionally instead of stacking into an overly tall banner.
  const sameShape = Math.abs(target.width / target.height - source.width / source.height) < .02;
  if (!stack || target.width >= 520 || sameShape) {
    const sx = target.width / source.width, sy = target.height / source.height;
    target.elements = source.elements.map(element => ({ ...element,
      x: Math.round(element.x * sx), y: Math.round(element.y * sy),
      w: Math.max(1, Math.round(element.w * sx)), h: Math.max(1, Math.round(element.h * sy)),
      fontSize: Math.max(6, Math.round(element.fontSize * Math.min(sx, sy)))
    }));
  } else {
    let y = 20;
    target.elements = source.elements.map(element => {
      const decorative = ['shape', 'pattern', 'divider', 'container'].includes(element.type);
      if (decorative || element.hidden) return { ...element, hidden: true };
      const mediaElement = ['image', 'svg', 'video', 'qr'].includes(element.type);
      const w = Math.min(target.width - 40, mediaElement ? Math.min(element.w, 160) : element.w);
      const h = Math.min(mediaElement ? 100 : 180, Math.max(24, element.h));
      const result = { ...element, x: 20, y, w, h, rotation: 0, fontSize: Math.min(element.fontSize, target.width < 500 ? 32 : 40) };
      y += h + 8;
      return result;
    });
    target.height = Math.min(1600, Math.max(target.height, y + 12));
  }
  return { ...target, backgrounds: structuredClone(source.backgrounds) };
}

export function layoutAt(banner, device) {
  return banner.layouts[device] || (device === 'custom' ? banner.layouts.desktop : adaptLayout(banner.layouts.desktop, device));
}

export function scheduleState(schedule, now = Date.now()) {
  if (schedule.end && Date.parse(schedule.end) <= now) return 'expired';
  if (schedule.start && Date.parse(schedule.start) > now) return 'scheduled';
  return 'published';
}

export function isEligible(schedule, audience, now = Date.now()) {
  if (scheduleState(schedule, now) !== 'published') return false;
  const { dailyStart, dailyEnd, timezone, audience: rule } = schedule;
  if (rule !== 'all' && !(rule === audience || (rule === 'signed-in' && audience !== 'guest'))) return false;
  if (!dailyStart || dailyStart === dailyEnd) return true;
  const local = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  return dailyStart < dailyEnd ? local >= dailyStart && local < dailyEnd : local >= dailyStart || local < dailyEnd;
}

export function mediaIds(banner) {
  return [...new Set(Object.values(banner.layouts).flatMap(layout => [...layout.backgrounds, ...layout.elements].map(item => item.asset).filter(Boolean)))];
}

const legacyColors = {
  emerald: ['#047857', '#0d9488'], orange: ['#c2410c', '#be123c'], blue: ['#1d4ed8', '#0369a1'],
  purple: ['#6d28d9', '#a21caf'], rose: ['#be123c', '#c2410c'], slate: ['#1e293b', '#0f172a']
};

export function legacyToBanner(card) {
  const banner = blankBanner(String(card.title || 'Homepage banner').slice(0, 120));
  const href = safeUrl(card.link);
  banner.slide = { ...banner.slide, href, newTab: /^https?:/.test(href) };
  const colors = legacyColors[String(card.image_url).split('template:')[1]] || ['#1e293b', '#115e59'];
  for (const [device, [width, height]] of Object.entries(DEVICES)) {
    if (device === 'mobile') continue;
    const layout = emptyLayout(device);
    const image = safeUrl(card.image_url, true);
    layout.backgrounds = [
      { ...defaults(BACKGROUND_FIELDS), fill: colors[0], gradient: 'linear', gradientEnd: colors[1] },
      ...(image ? [{ ...defaults(BACKGROUND_FIELDS), kind: 'image', src: image }] : []),
      { ...defaults(BACKGROUND_FIELDS), fill: '#000000', gradient: 'linear', gradientEnd: '#00000019', opacity: .52 }
    ];
    const w = width - 48;
    const headingY = Math.round(height * .14);
    const headingH = Math.round(height * .22);
    const paragraphY = headingY + headingH + Math.round(height * .03);
    const tablet = device === 'tablet';
    layout.elements = [
      newElement('heading', { text: String(card.title || '').slice(0, 3000), y: headingY, w, h: headingH,
        fontSize: tablet ? 27 : device === 'laptop' ? 36 : 42 }),
      newElement('paragraph', { text: String(card.description || '').slice(0, 3000), y: paragraphY, w,
        h: Math.round(height * .17), fontSize: tablet ? 14 : device === 'laptop' ? 18 : 20 })
    ];
    if (card.button_text && href) layout.elements.push(newElement('button', { text: String(card.button_text).slice(0, 3000), href,
      newTab: banner.slide.newTab, y: height - 76, widthMode: 'auto', w: w - 12, fontSize: tablet ? 15 : 16 }));
    banner.layouts[device] = layout;
  }
  banner.layouts.mobile = adaptLayout(banner.layouts.desktop, 'mobile');
  return banner;
}
