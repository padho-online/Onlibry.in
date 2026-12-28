import katex from 'katex';
import DOMPurify from 'dompurify';

const HTML_ENTITY_DECODE = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&#x27;': "'",
  '&apos;': "'",
};

export function decodeBasicEntities(value) {
  return String(value ?? '').replace(/&(amp|lt|gt|quot|apos|#39|#x27);/gi, m => HTML_ENTITY_DECODE[m.toLowerCase()] ?? m);
}

/**
 * Normalize LaTeX input for KaTeX rendering:
 * - Decodes accidental HTML entities (&amp;, &lt;, &gt;)
 * - Strips surrounding $$, $, \[, \], \(, \) delimiters when used inside equation blocks
 * - Converts align, align-star, gather, and eqnarray environments to KaTeX-compatible aligned/gathered
 */
export function normalizeLatexInput(raw) {
  let tex = decodeBasicEntities(raw).trim();
  if (!tex) return '';

  if (tex.startsWith('$$') && tex.endsWith('$$') && tex.length > 4) {
    tex = tex.slice(2, -2).trim();
  } else if (tex.startsWith('\\[') && tex.endsWith('\\]') && tex.length > 4) {
    tex = tex.slice(2, -2).trim();
  } else if (tex.startsWith('\\(') && tex.endsWith('\\)') && tex.length > 4) {
    tex = tex.slice(2, -2).trim();
  } else if (tex.startsWith('$') && tex.endsWith('$') && tex.length > 2 && !tex.slice(1, -1).includes('$')) {
    tex = tex.slice(1, -1).trim();
  }

  tex = tex
    .replace(/\\begin\{align\*?\}/g, '\\begin{aligned}')
    .replace(/\\end\{align\*?\}/g, '\\end{aligned}')
    .replace(/\\begin\{eqnarray\*?\}/g, '\\begin{aligned}')
    .replace(/\\end\{eqnarray\*?\}/g, '\\end{aligned}')
    .replace(/\\begin\{gather\*?\}/g, '\\begin{gathered}')
    .replace(/\\end\{gather\*?\}/g, '\\end{gathered}');

  return tex;
}

export function renderKatexString(raw, displayMode = false) {
  const tex = normalizeLatexInput(raw);
  if (!tex) return null;
  try {
    return katex.renderToString(tex, {
      displayMode,
      trust: false,
      strict: false,
      throwOnError: false,
      maxExpand: 200,
      maxSize: 20,
    });
  } catch {
    return null;
  }
}

/**
 * Check if a string contains inline or display math delimiters ($...$, $$...$$, \(...\), \[...\]).
 */
export function hasMathDelimiters(text) {
  if (typeof text !== 'string' || !text) return false;
  return /\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\s)[^$\n]+?(?<!\s)\$/.test(text);
}

/**
 * Heuristic: does a formula block look like LaTeX rather than plain code?
 */
export function looksLikeLatexFormula(text) {
  if (typeof text !== 'string' || !text.trim()) return false;
  if (hasMathDelimiters(text)) return true;
  return /\\(?:frac|sqrt|sum|int|prod|lim|alpha|beta|gamma|delta|theta|pi|sigma|omega|lambda|mu|cdot|times|div|pm|leq|geq|neq|approx|infty|partial|nabla|vec|hat|bar|overline|underline|text|mathrm|mathbf|left|right|begin|end)\b|[a-zA-Z0-9)\]}]\s*\^\s*\{?[a-zA-Z0-9+-]|_[a-zA-Z0-9{]/.test(text);
}

/**
 * Split plain text into segments of plain text and KaTeX-rendered math.
 * Avoids false positives on currency like "$50" or "$10 and $20" unless valid math.
 */
export function tokenizeMathText(input) {
  const text = String(input ?? '');
  if (!text) return [];
  const pattern = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\s)(?:\\.|[^$\\\n])+?(?<!\s)\$)/g;
  const tokens = [];
  let last = 0;
  let match;
  while ((match = pattern.exec(text))) {
    const raw = match[0];
    // Skip currency like $50 or $10.50 (pure digits/commas/dots inside single $...$)
    if (raw.startsWith('$') && !raw.startsWith('$$')) {
      const inner = raw.slice(1, -1).trim();
      if (/^\d[\d,.]*(?:\s*(?:USD|INR|EUR|rs))?$/i.test(inner)) {
        continue;
      }
      // If followed immediately by a digit like $50$60, skip
      const after = text[match.index + raw.length];
      if (after && /\d/.test(after)) continue;
    }
    if (match.index > last) {
      tokens.push({ kind: 'text', value: text.slice(last, match.index) });
    }
    const display = raw.startsWith('$$') || raw.startsWith('\\[');
    tokens.push({ kind: 'math', value: raw, display });
    last = match.index + raw.length;
  }
  if (last < text.length) {
    tokens.push({ kind: 'text', value: text.slice(last) });
  }
  return tokens;
}

/**
 * Render inline/display KaTeX inside sanitized HTML (skipping <code> and <pre> blocks).
 */
export function renderMathInHtml(sanitizedHtml) {
  if (typeof sanitizedHtml !== 'string' || !hasMathDelimiters(sanitizedHtml)) {
    return sanitizedHtml;
  }
  const renderText = text => text.replace(
    /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\s)(?:\\.|[^$\\\n<])+?(?<!\s)\$)/g,
    (full) => {
      if (full.startsWith('$') && !full.startsWith('$$')) {
        const inner = full.slice(1, -1).trim();
        if (/^\d[\d,.]*$/i.test(inner)) return full;
      }
      const display = full.startsWith('$$') || full.startsWith('\\[');
      const html = renderKatexString(full, display);
      if (!html) return full;
      return display
        ? `<span class="books-equation books-equation-display">${html}</span>`
        : `<span class="books-equation">${html}</span>`;
    },
  );

  // Leave tags and their attributes intact, as well as preformatted code and SVG.
  const markup = /<(pre|code|svg)\b[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->|<(?:[^<>"']|"[^"]*"|'[^']*')+>/gi;
  let rendered = '';
  let offset = 0;
  for (const match of sanitizedHtml.matchAll(markup)) {
    rendered += renderText(sanitizedHtml.slice(offset, match.index)) + match[0];
    offset = match.index + match[0].length;
  }
  return rendered + renderText(sanitizedHtml.slice(offset));
}

const BOOK_SVG_ALLOWED_TAGS = [
  'svg', 'g', 'defs', 'symbol', 'use', 'marker', 'clipPath', 'mask', 'pattern',
  'linearGradient', 'radialGradient', 'stop',
  'path', 'line', 'polyline', 'polygon', 'rect', 'circle', 'ellipse',
  'text', 'tspan', 'title', 'desc', '#text',
];

const BOOK_SVG_ALLOWED_ATTRS = [
  'id', 'class', 'xmlns', 'xmlns:xlink', 'viewBox', 'width', 'height', 'preserveAspectRatio',
  'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'dx', 'dy',
  'd', 'points', 'fill', 'fill-opacity', 'fill-rule', 'clip-rule', 'clip-path', 'mask',
  'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray',
  'stroke-dashoffset', 'stroke-miterlimit', 'stroke-opacity', 'opacity', 'vector-effect',
  'transform', 'font-family', 'font-size', 'font-weight', 'font-style', 'letter-spacing',
  'text-anchor', 'dominant-baseline', 'alignment-baseline', 'textLength', 'lengthAdjust',
  'markerWidth', 'markerHeight', 'refX', 'refY', 'orient', 'markerUnits',
  'marker-end', 'marker-start', 'marker-mid',
  'gradientUnits', 'gradientTransform', 'spreadMethod', 'offset', 'stop-color', 'stop-opacity',
  'patternUnits', 'patternTransform', 'href', 'xlink:href',
  'display', 'visibility', 'color', 'paint-order', 'xml:space', 'style',
];

/**
 * Sanitize and normalize an SVG string into a safe data URL for BookBlock rendering.
 * Handles HTML-escaped SVGs, bare ampersands, missing xmlns, and missing/percentage viewBox.
 */
export function prepareSafeBookSvg(rawSvg) {
  if (typeof rawSvg !== 'string' || !rawSvg.trim() || rawSvg.length > 35000) return null;

  let svgText = rawSvg.trim();
  // Decode HTML-escaped SVG if someone pasted &lt;svg ...&gt; into JSON
  if (/^&lt;svg\b/i.test(svgText)) {
    svgText = decodeBasicEntities(svgText);
  }
  const svgStart = svgText.search(/<svg\b/i);
  const svgEnd = svgText.toLowerCase().lastIndexOf('</svg>');
  if (svgStart === -1 || svgEnd === -1) return null;
  svgText = svgText.slice(svgStart, svgEnd + 6);

  // Escape bare ampersands that break XML SVG parsing
  svgText = svgText.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g, '&amp;');

  const clean = DOMPurify.sanitize(svgText, {
    ALLOWED_TAGS: BOOK_SVG_ALLOWED_TAGS,
    ALLOWED_ATTR: BOOK_SVG_ALLOWED_ATTRS,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    KEEP_CONTENT: false,
  });

  if (!clean || !/<svg\b/i.test(clean)) return null;

  let doc = new DOMParser().parseFromString(clean, 'image/svg+xml');
  let root = doc.documentElement;
  if (!root || root.namespaceURI !== 'http://www.w3.org/2000/svg' || root.localName !== 'svg' || doc.querySelector('parsererror')) {
    // Fallback: parse as text/html to recover from minor XML attribute/case issues
    const htmlDoc = new DOMParser().parseFromString(clean, 'text/html');
    const htmlSvg = htmlDoc.querySelector('svg');
    if (!htmlSvg) return null;
    root = htmlSvg;
  }

  root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');

  const rawViewBox = root.getAttribute('viewBox')?.trim();
  const parsedVb = rawViewBox ? rawViewBox.split(/[\s,]+/).map(Number) : null;
  if (!parsedVb || parsedVb.length !== 4 || !parsedVb.every(Number.isFinite) || parsedVb[2] <= 0 || parsedVb[3] <= 0) {
    const parseDim = key => {
      const match = root.getAttribute(key)?.trim().match(/^(\d+(?:\.\d+)?|\.\d+)(?:px)?$/i);
      return match ? Number(match[1]) : 0;
    };
    const w = parseDim('width') || 600;
    const h = parseDim('height') || 400;
    root.setAttribute('viewBox', `0 0 ${w} ${h}`);
  }

  // Strip external URLs / javascript: while allowing safe local fragment references like url(#arrow) or href="#id"
  for (const node of [root, ...root.querySelectorAll('*')]) {
    // Keep SVG presentation styles as attributes. Never mount a stylesheet or CSS URLs.
    const style = node.style;
    if (style) for (const name of BOOK_SVG_ALLOWED_ATTRS) {
      if (!/^(?:fill|stroke|font|text-anchor|opacity|display|visibility|color|paint-order|marker-|dominant-baseline|letter-spacing)/.test(name)) continue;
      const value = style.getPropertyValue(name);
      if (value) node.setAttribute(name, value);
    }
    node.removeAttribute('style');
    node.removeAttribute('vector-effect');
    for (const attr of [...node.attributes]) {
      const val = attr.value.trim();
      if (attr.name === 'xmlns' || attr.name === 'xmlns:xlink') continue;
      if (/javascript:|vbscript:|data:|https?:|\/\//i.test(val)) {
        node.removeAttribute(attr.name);
        continue;
      }
      if (/url\s*\(/i.test(val) && !/^url\(\s*#[a-zA-Z0-9_-]+\s*\)$/i.test(val)) {
        node.removeAttribute(attr.name);
        continue;
      }
      if ((attr.name === 'href' || attr.name === 'xlink:href') && !val.startsWith('#')) {
        node.removeAttribute(attr.name);
      }
    }
  }

  return root;
}

export function bookSvgDataUrl(root) {
  const serialized = new XMLSerializer().serializeToString(root);
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(serialized);
}
