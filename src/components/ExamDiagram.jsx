import DOMPurify from 'dompurify';

const allowedTags = [
  'svg', 'g', 'path', 'line', 'polyline',
  'polygon', 'rect', 'circle', 'ellipse',
  'text', 'tspan', 'title', 'desc', '#text'
];

const allowedAttrs = [
  'xmlns', 'viewBox', 'width', 'height',
  'x', 'y', 'x1', 'y1', 'x2', 'y2',
  'cx', 'cy', 'r', 'rx', 'ry',
  'd', 'points', 'fill', 'stroke',
  'stroke-width', 'stroke-linecap',
  'stroke-linejoin', 'stroke-dasharray',
  'fill-opacity', 'stroke-opacity',
  'opacity', 'transform', 'font-size',
  'font-weight', 'text-anchor',
  'dominant-baseline', 'preserveAspectRatio'
];

export default function ExamDiagram({svg, alt = 'Exam diagram'}) {
  if (typeof svg !== 'string' || svg.length > 30000) {
    return null;
  }

  const clean = DOMPurify.sanitize(svg, {
    ALLOWED_TAGS: allowedTags,
    ALLOWED_ATTR: allowedAttrs,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    KEEP_CONTENT: false
  });

  const doc = new DOMParser().parseFromString(
    clean,
    'image/svg+xml'
  );

  const root = doc.documentElement;

  if (
    root.localName !== 'svg' ||
    doc.querySelector('parsererror')
  ) {
    return null;
  }

  root.setAttribute(
    'xmlns',
    'http://www.w3.org/2000/svg'
  );

  const viewBox = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
  if (viewBox) {
    if (viewBox.length !== 4 || !viewBox.every(Number.isFinite) || viewBox[2] <= 0 || viewBox[3] <= 0) return null;
  } else {
    const dimensions = ['width', 'height'].map(key => {
      const match = root.getAttribute(key)?.trim().match(/^(\d+(?:\.\d+)?|\.\d+)(?:px)?$/);
      return match ? Number(match[1]) : 0;
    });
    if (dimensions.some(value => !Number.isFinite(value) || value <= 0)) return null;
    root.setAttribute('viewBox', `0 0 ${dimensions[0]} ${dimensions[1]}`);
  }

  for (const node of [root, ...root.querySelectorAll('*')]) {
    for (const attr of [...node.attributes]) {
      if (
        /url\s*\(|javascript:|https?:|data:/i.test(attr.value) &&
        attr.name !== 'xmlns'
      ) {
        node.removeAttribute(attr.name);
      }
    }
  }

  const serialized = new XMLSerializer()
    .serializeToString(root);

  const src = 'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(serialized);

  return (
    <span className="my-3 block max-w-full overflow-hidden">
      <img
        src={src}
        alt={alt}
        className="mx-auto block h-auto max-h-[420px] max-w-full"
      />
    </span>
  );
}
