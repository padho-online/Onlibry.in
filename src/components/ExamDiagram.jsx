import DOMPurify from 'dompurify';

const allowedTags = [
  'svg', 'g', 'path', 'line', 'polyline',
  'polygon', 'rect', 'circle', 'ellipse',
  'text', 'tspan', 'title', 'desc'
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

export default function ExamDiagram({svg}) {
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

  if (!root.hasAttribute('viewBox')) {
    return null;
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
        alt="Exam diagram"
        className="mx-auto block h-auto max-h-[420px] max-w-full"
      />
    </span>
  );
}