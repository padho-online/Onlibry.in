import { bookSvgDataUrl, prepareSafeBookSvg } from './mathSvg.js';

const svgNamespace = 'http://www.w3.org/2000/svg';
const primitives = 'path,line,polyline,polygon,rect,circle,ellipse,text,use';
const definitions = 'defs,symbol,marker,clipPath,mask,pattern';
const edges = box => [box.x, box.y, box.x + box.width, box.y + box.height];
const viewportOf = root => root.getAttribute('viewBox').trim().split(/[\s,]+/).map(Number);

function svgLength(value, root) {
  const number = parseFloat(value) || 0;
  const [, , width, height] = viewportOf(root);
  return value.endsWith('%') ? number * Math.hypot(width, height) / Math.SQRT2 / 100 : number;
}

function transformedBox([left, top, right, bottom], matrix, padding = 0) {
  const points = [[left, top], [right, top], [left, bottom], [right, bottom]]
    .map(([x, y]) => new DOMPoint(x, y).matrixTransform(matrix));
  const x = points.map(point => point.x);
  const y = points.map(point => point.y);
  return [Math.min(...x) - padding, Math.min(...y) - padding, Math.max(...x) + padding, Math.max(...y) + padding];
}

function strokeRadius(element, style, matrix, root) {
  if (style.stroke === 'none' || Number(style.strokeOpacity) === 0) return 0;
  const width = svgLength(style.strokeWidth, root);
  const joins = element.matches('path,polyline,polygon') && ['miter', 'miter-clip'].includes(style.strokeLinejoin);
  const extension = joins ? Math.max(1, Number(style.strokeMiterlimit) || 4) : style.strokeLinecap === 'square' ? Math.SQRT2 : 1;
  return width / 2 * extension * Math.hypot(matrix.a, matrix.b, matrix.c, matrix.d);
}

function markersOf(element, style, matrix, root) {
  let padding = 0;
  const scale = Math.hypot(matrix.a, matrix.b, matrix.c, matrix.d);
  for (const property of ['markerStart', 'markerMid', 'markerEnd']) {
    const id = (element.getAttribute(property.replace(/[A-Z]/g, value => '-' + value.toLowerCase())) || style[property])
      ?.match(/#([\w-]+)/)?.[1];
    const marker = id && root.getElementById(id);
    if (!marker || marker.localName !== 'marker') continue;
    const units = marker.getAttribute('markerUnits') === 'userSpaceOnUse' ? 1 : svgLength(style.strokeWidth, root) || 1;
    const width = marker.markerWidth.baseVal.value;
    const height = marker.markerHeight.baseVal.value;
    const view = marker.viewBox.baseVal;
    const refX = marker.refX.baseVal.value;
    const refY = marker.refY.baseVal.value;
    const ref = (value, origin, length, size) => length > 0 ? (value - origin) * size / length : value;
    const x = ref(refX, view.x, view.width, width);
    const y = ref(refY, view.y, view.height, height);
    padding = Math.max(padding, Math.hypot(Math.max(Math.abs(x), Math.abs(width - x)),
      Math.max(Math.abs(y), Math.abs(height - y))) * units * scale);
  }
  return padding;
}

function connectorPoints(element, matrix) {
  if (element.localName === 'path' && !['marker-start', 'marker-mid', 'marker-end'].some(attr => element.hasAttribute(attr))) return null;
  const length = element.getTotalLength();
  if (!(length > 0)) return null;
  const steps = element.localName === 'line' ? 1 : 24;
  return Array.from({ length: steps + 1 }, (_, index) => {
    const point = element.getPointAtLength(length * index / steps);
    return new DOMPoint(point.x, point.y).matrixTransform(matrix);
  });
}

function overlap(a, b) {
  return Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 1 &&
    Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 1;
}

function crosses(a, b, c, d) {
  const side = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

function diagramWarnings(labels, connectors, shapes, bounds) {
  const warnings = [];
  if (labels.some((label, i) => labels.slice(i + 1).some(other => overlap(label, other)))) {
    warnings.push({ code: 'SVG_LABEL_OVERLAP', name: 'SVG labels may overlap' });
  }
  if (connectors.some((points, i) => connectors.slice(i + 1).some(other =>
    points.slice(1).some((point, j) => other.slice(1).some((end, k) => crosses(points[j], point, other[k], end)))))) {
    warnings.push({ code: 'SVG_CONNECTOR_INTERSECTION', name: 'SVG connectors may intersect' });
  }
  const tolerance = Math.max(3, Math.min(12, Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1]) * 0.015));
  const nearby = (point, box) => point.x >= box[0] - tolerance && point.x <= box[2] + tolerance &&
    point.y >= box[1] - tolerance && point.y <= box[3] + tolerance;
  const unattached = shapes.length >= 2 && connectors.some((points, index) => [points[0], points.at(-1)].some(point =>
    !shapes.some(box => nearby(point, box)) && !connectors.some((other, i) => i !== index &&
      other.some(end => Math.hypot(end.x - point.x, end.y - point.y) <= tolerance))));
  if (unattached) {
    warnings.push({ code: 'SVG_DISCONNECTED_CONNECTOR', name: 'An SVG connector may have an unattached endpoint' });
  }
  if (shapes.length > 2 && connectors.length > 0) {
    const endpoints = connectors.flatMap(points => [points[0], points.at(-1)]);
    const connected = shapes.filter(box => endpoints.some(point => nearby(point, box))).length;
    if (connected > 1 && connected < shapes.length) {
      warnings.push({ code: 'SVG_DISCONNECTED_ELEMENT', name: 'An SVG shape may be disconnected from the diagram' });
    }
  }
  return warnings;
}

function boundsOf(root, inspect) {
  const inverse = root.getScreenCTM()?.inverse();
  if (!inverse) return {};
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  const labels = [];
  const connectors = [];
  const shapes = [];
  for (const element of root.querySelectorAll(primitives)) {
    if (element.closest(definitions)) continue;
    const style = getComputedStyle(element);
    if (style.visibility !== 'visible' || element.closest('[display="none"],[opacity="0"]') ||
        (style.fill === 'none' && style.stroke === 'none' && !element.matches('use,text'))) continue;
    const screen = element.getScreenCTM();
    if (!screen) continue;
    const matrix = inverse.multiply(screen);
    let box;
    try { box = edges(element.getBBox()); } catch { continue; }
    if (box[0] === box[2] && box[1] === box[3] && !element.matches('line,polyline,path')) continue;
    const extra = (element.matches('use') ? 2 : 0) + strokeRadius(element, style, matrix, root) +
      markersOf(element, style, matrix, root);
    const painted = transformedBox(box, matrix, extra);
    if (!painted.every(Number.isFinite)) continue;
    bounds[0] = Math.min(bounds[0], painted[0]);
    bounds[1] = Math.min(bounds[1], painted[1]);
    bounds[2] = Math.max(bounds[2], painted[2]);
    bounds[3] = Math.max(bounds[3], painted[3]);
    if (!inspect) continue;
    if (element.matches('text') && labels.length < 150) labels.push(transformedBox(box, matrix));
    if (element.matches('rect,circle,ellipse,polygon') && shapes.length < 150) shapes.push(painted);
    if (element.matches('line,polyline,path') && connectors.length < 48) {
      const points = connectorPoints(element, matrix);
      if (points) connectors.push(points);
    }
  }
  if (!bounds.every(Number.isFinite)) return {};
  return { bounds, warnings: inspect ? diagramWarnings(labels, connectors, shapes, bounds) : [] };
}

export function measureBookSvg(source, inspect = false) {
  const root = prepareSafeBookSvg(source);
  if (!root) return null;
  const [x, y, width, height] = viewportOf(root);
  root.setAttribute('width', width);
  root.setAttribute('height', height);
  root.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none;font:16px serif;color:black';
  const measuring = host.attachShadow({ mode: 'closed' });
  measuring.append(root);
  document.body.append(host);
  let measured;
  try {
    measured = boundsOf(root, inspect);
  } catch {
    measured = { warnings: [{ code: 'SVG_BOUNDS_UNAVAILABLE', name: 'SVG bounds could not be measured' }] };
  } finally {
    host.remove();
  }
  const { bounds = [x, y, x + width, y + height], warnings = [] } = measured;
  const span = Math.max(1, bounds[2] - bounds[0], bounds[3] - bounds[1]);
  const padding = Math.max(2, span * 0.035);
  const viewBox = [bounds[0] - padding, bounds[1] - padding,
    bounds[2] - bounds[0] + 2 * padding, bounds[3] - bounds[1] + 2 * padding];
  const frame = document.createElementNS(svgNamespace, 'svg');
  frame.setAttribute('viewBox', viewBox.join(' '));
  frame.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  // Preserve the original viewport for percentage coordinates and expose its outer artwork to the new frame.
  root.setAttribute('x', x);
  root.setAttribute('y', y);
  root.setAttribute('overflow', 'visible');
  frame.append(root);
  return { src: bookSvgDataUrl(frame), viewBox, warnings };
}

export function inspectBookSvg(source) {
  return measureBookSvg(source, true)?.warnings ?? [{ code: 'SVG_UNRENDERABLE', name: 'SVG could not be rendered' }];
}
