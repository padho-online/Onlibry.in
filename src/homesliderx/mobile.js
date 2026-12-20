export const MOBILE_PRESETS = {
  compact: { width: 390, height: 160 },
  standard: { width: 390, height: 192 }
};

export function mobileGeometry(layout, settings = {}, slide = {}, column = '100cqw') {
  const ratio = layout.height / layout.width;
  const target = slide.mobileHeight || settings.mobileHeight;
  const preferred = target ? target / MOBILE_PRESETS.standard.width : ratio;
  const height = 'clamp(' + (settings.mobileMinHeight || 0) + 'px, calc(' + column + ' * ' + preferred
    + '), ' + (settings.mobileMaxHeight || 3200) + 'px)';
  return { height, maxWidth: 'calc(' + height + ' / ' + ratio + ')' };
}

const decorative = new Set(['shape', 'pattern', 'divider', 'container']);
const media = new Set(['image', 'svg', 'video', 'qr']);
const actions = new Set(['button', 'link']);

function textOf(item) {
  if (item.type === 'countdown') return item.target ? '00d 00:00:00' : 'Set countdown date';
  if (item.type === 'icon') return item.icon || item.text || '✦';
  return item.runs?.length ? item.runs.map(run => run.text).join('') : item.text || item.label || '';
}

function textWidth(text, size, bold = false) {
  return [...text].reduce((sum, char) => sum + (/[\s.,:!ilItj1'|]/u.test(char) ? .34
    : /[MW@%—]/u.test(char) || char.codePointAt(0) > 255 ? 1 : /[A-Z0-9]/u.test(char) ? .69 : .57), 0)
    * size * (bold ? 1.05 : 1);
}

function lineCount(text, width, fontSize, bold) {
  let total = 0;
  for (const paragraph of text.split('\n')) {
    let lines = 1;
    let used = 0;
    for (const word of paragraph.split(/\s+/u)) {
      const size = textWidth(word, fontSize, bold);
      const space = used ? fontSize * .35 : 0;
      if (used && used + space + size > width) {
        lines++;
        used = 0;
      }
      if (size > width) lines += Math.ceil(size / width) - 1;
      used = size > width ? size % width : used + (used ? space : 0) + size;
    }
    total += lines;
  }
  return total;
}

export function optimizeMobileLayout(source, dimensions = MOBILE_PRESETS.standard) {
  const { width, height } = dimensions;
  if (!Number.isFinite(width) || width < 240 || width > 3200 || !Number.isFinite(height) || height < 100 || height > 1600) return null;
  const visible = source.elements.filter(item => !item.hidden && (!decorative.has(item.type) || item.href));
  const pictures = visible.filter(item => media.has(item.type));
  const hasActions = visible.some(item => actions.has(item.type));
  const inActionRow = item => actions.has(item.type) || (hasActions && item.type === 'countdown');
  const copy = visible.filter(item => !media.has(item.type) && !inActionRow(item)).sort((a, b) => a.y - b.y || a.x - b.x);
  const links = visible.filter(inActionRow).sort((a, b) => (a.type === 'countdown') - (b.type === 'countdown') || a.y - b.y || a.x - b.x);

  for (const tight of [false, true]) {
    const inset = tight ? 12 : 16;
    const gap = tight ? 4 : 6;
    const inner = width - inset * 2;
    const pictureWidth = pictures.length && copy.length ? Math.round(Math.min(110, inner * .20)) : 0;
    const copyWidth = inner - (pictureWidth ? pictureWidth + gap * 2 : 0);
    const placed = new Map();
    let y = inset;
    for (const item of copy) {
      const headline = item.type === 'heading';
      const badge = ['badge', 'icon'].includes(item.type);
      const fontSize = headline ? (tight ? 22 : 25) : badge ? 11 : (tight ? 13 : 14);
      const lineHeight = headline ? 1.10 : 1.20;
      const padding = badge ? 3 : 0;
      const text = textOf(item);
      const w = badge ? Math.min(copyWidth, Math.ceil(textWidth(text, fontSize, true)) + 22) : copyWidth;
      const lines = lineCount(text, w - padding * 2 - 2, fontSize, item.weight >= 600 || badge);
      const h = Math.max(badge ? 21 : 0, Math.ceil(lines * fontSize * lineHeight + 2 * padding + 2));
      placed.set(item.id, { x: inset, y, w, h, fontSize, lineHeight, padding, letterSpacing: 0, wordSpacing: 0,
        border: Math.min(item.border, 1), rotation: 0, wrap: 'wrap', align: badge ? 'center' : 'left' });
      y += h + gap;
    }
    let imageY = inset;
    for (const item of pictures) {
      const w = pictureWidth || Math.min(inner, 130);
      const h = Math.min(pictures.length === 1 ? 110 : 55, Math.max(26, Math.round(w * item.h / item.w)));
      const x = pictureWidth ? width - inset - w : Math.round((width - w) / 2);
      placed.set(item.id, { x, y: imageY, w, h, fit: 'contain', padding: 0, rotation: 0 });
      imageY += h + gap;
    }
    y = Math.max(y, imageY);
    let x = inset;
    let rowHeight = 0;
    for (const item of links) {
      const fontSize = tight ? 13 : 14;
      const reserve = item.icon ? 26 : 0;
      const text = textOf(item);
      const w = Math.min(inner, Math.max(88, Math.ceil(textWidth(text, fontSize, true)) + 24 + reserve));
      const h = Math.max(34, Math.ceil(lineCount(text, w - 18 - reserve, fontSize, true) * fontSize * 1.15 + 16));
      if (x + w > width - inset) {
        y += rowHeight + gap;
        x = inset;
        rowHeight = 0;
      }
      placed.set(item.id, { x, y, w, h, fontSize, lineHeight: 1.15, padding: 6, border: Math.min(item.border, 1),
        letterSpacing: 0, wordSpacing: 0, rotation: 0, wrap: 'wrap', widthMode: 'fixed', align: 'center' });
      rowHeight = Math.max(rowHeight, h);
      x += w + gap;
    }
    const bottom = links.length ? y + rowHeight : Math.max(inset, y - gap);
    if (bottom > height - inset) continue;
    return { ...source, width, height, minViewport: 0, padding: 0, elements: source.elements.map(item => {
      const placement = placed.get(item.id);
      return placement ? { ...item, ...placement } : { ...item, hidden: true };
    }) };
  }
  return null;
}

// For dense inherited designs, fit the original composition inside the
// compact canvas. The opt-in optimizer asks for a larger artboard instead.
export function fitInheritedMobile(source) {
  const { width, height } = MOBILE_PRESETS.standard;
  const scale = Math.min(1, width / source.width, height / source.height);
  const left = (width - source.width * scale) / 2;
  const top = (height - source.height * scale) / 2;
  return { ...source, width, height, padding: 0, minViewport: 0, elements: source.elements.map(item => ({
    ...item, x: left + (item.x + source.padding) * scale, y: top + (item.y + source.padding) * scale,
    w: Math.max(1, item.w * scale), h: Math.max(1, item.h * scale), fontSize: Math.max(6, item.fontSize * scale),
    border: item.border * scale, radius: item.radius * scale, padding: item.padding * scale,
    letterSpacing: item.letterSpacing * scale, wordSpacing: item.wordSpacing * scale, outline: item.outline * scale,
    ...(item.type === 'button' && item.widthMode === 'full' ? { widthMode: 'fixed', w: Math.max(1, Math.min(4096, (source.width - item.x - source.padding * 2) * scale)) } : {})
  })) };
}
