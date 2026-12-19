import { MAX_ELEMENTS, newElement } from './model.js';

export const labelFor = key => ({ svg: 'SVG', qr: 'QR', x: 'X', y: 'Y', w: 'Width', h: 'Height' }[key] ||
  key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, first => first.toUpperCase()));
export const elementName = element => element.name || element.text?.trim().slice(0, 38) || labelFor(element.type);
export const movable = (elements, ids) => elements.filter(element => ids.includes(element.id) && !element.locked);

export function selectedGroup(elements, id) {
  const found = elements.find(element => element.id === id);
  if (!found?.group) return [id];
  return elements.filter(element => element.group === found.group).map(element => element.id);
}

export function alignElements(elements, selection, action) {
  const chosen = movable(elements, selection);
  if (chosen.length < 2) return elements;
  const horizontal = ['left', 'right', 'center', 'space-x'].includes(action);
  const key = horizontal ? 'x' : 'y';
  const size = horizontal ? 'w' : 'h';
  const start = Math.min(...chosen.map(item => item[key]));
  const end = Math.max(...chosen.map(item => item[key] + item[size]));
  const positions = new Map();
  if (action.startsWith('space')) {
    if (chosen.length < 3) return elements;
    const spacing = (end - start - chosen.reduce((sum, item) => sum + item[size], 0)) / (chosen.length - 1);
    let position = start;
    chosen.sort((a, b) => a[key] - b[key]).forEach(item => {
      positions.set(item.id, position);
      position += item[size] + spacing;
    });
  } else {
    for (const item of chosen) positions.set(item.id,
      ['left', 'top'].includes(action) ? start : ['right', 'bottom'].includes(action) ? end - item[size] : (start + end - item[size]) / 2);
  }
  return elements.map(item => positions.has(item.id) ? { ...item, [key]: Math.round(positions.get(item.id)) } : item);
}

export function orderElements(elements, selection, action) {
  const ordered = [...elements];
  const picked = new Set(movable(elements, selection).map(item => item.id));
  if (action === 'front' || action === 'back') {
    const selected = elements.filter(item => picked.has(item.id));
    const others = elements.filter(item => !picked.has(item.id));
    return action === 'front' ? [...others, ...selected] : [...selected, ...others];
  }
  const direction = action === 'forward' ? 1 : -1;
  for (let index = direction === 1 ? ordered.length - 2 : 1; index >= 0 && index < ordered.length; index -= direction) {
    if (picked.has(ordered[index].id) && !picked.has(ordered[index + direction].id)) {
      [ordered[index], ordered[index + direction]] = [ordered[index + direction], ordered[index]];
    }
  }
  return ordered;
}

export function cloneElements(elements, room) {
  const groups = new Map();
  return elements.slice(0, room).map(item => {
    if (item.group && !groups.has(item.group)) groups.set(item.group, crypto.randomUUID());
    return { ...structuredClone(item), id: crypto.randomUUID(), group: groups.get(item.group) || '', x: item.x + 12, y: item.y + 12 };
  });
}

export function insertElement(elements, type, fields) {
  if (elements.length >= MAX_ELEMENTS) return null;
  return newElement(type, fields);
}

export function contrast(foreground, background) {
  const luminance = hex => {
    const channels = hex.slice(1, 7).match(/../g)?.map(pair => parseInt(pair, 16) / 255) || [];
    const [r, g, b] = channels.map(channel => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
    return .2126 * r + .7152 * g + .0722 * b;
  };
  const a = luminance(foreground), b = luminance(background);
  return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
}
