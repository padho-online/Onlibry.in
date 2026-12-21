import { MAX_BYTES, validateBanner } from './model.js';

// Leave room for JSON indentation and for canonical HTML's escaped attributes.
const MAX_JSON_SOURCE_BYTES = MAX_BYTES * 2;
const MAX_HTML_BYTES = MAX_BYTES * 4;
export function checkSourceSize(bytes, mode) {
  const limit = mode === 'HTML' ? MAX_HTML_BYTES : MAX_JSON_SOURCE_BYTES;
  if (bytes > limit) throw new Error(mode + ' source exceeds ' + limit / 1024 + ' KiB.');
}

const escape = value => String(value).replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const attr = (key, value) => ' data-' + key + '="' + escape(JSON.stringify(value)) + '"';
const tags = { heading: 'h2', paragraph: 'p', rich: 'p', link: 'a', button: 'a', image: 'img', svg: 'img', qr: 'img', video: 'video' };
const displayTag = element => tags[element.type] || 'div';

export function exportHtml(value) {
  const banner = validateBanner(value);
  const { layouts, ...header } = banner;
  const sections = Object.entries(layouts).map(([device, layout]) => {
    const { elements, ...position } = layout;
    const lines = elements.map(element => {
      const { text, runs, ...properties } = element;
      const tag = displayTag(element);
      const head = '<' + tag + attr('element', runs?.length ? { ...properties, text } : properties);
      if (tag === 'img') return head + ' alt="' + escape(element.alt) + '" />';
      const inner = runs?.length ? runs.map(({ text: segment, ...style }) =>
        '<span' + attr('run', style) + '>' + escape(segment) + '</span>').join('') : escape(text);
      return head + '>' + inner + '</' + tag + '>';
    });
    return '  <section data-layout="' + device + '"' + attr('layout-config', position) + '>\n' + lines.map(line => '    ' + line).join('\n') + '\n  </section>';
  });
  return '<article' + attr('homesliderx', header) + '>\n' + sections.join('\n') + '\n</article>';
}

function checkNode(node, tag, accepted) {
  if (node.localName !== tag || [...node.attributes].some(item => !accepted.includes(item.name))) {
    throw new Error('Unsupported HTML or attribute on <' + node.localName + '>. Use the canonical exported structure.');
  }
}
function childrenOnly(node) {
  if ([...node.childNodes].some(child => child.nodeType !== 1 && child.textContent.trim()))
    throw new Error('Unexpected text or markup outside an element.');
}
function payload(node, key) {
  try { return JSON.parse(node.getAttribute('data-' + key) || ''); }
  catch { throw new Error('Invalid JSON in data-' + key); }
}

export function importHtml(text) {
  checkSourceSize(new TextEncoder().encode(text).length, 'HTML');
  const template = document.createElement('template');
  template.innerHTML = text;
  const root = template.content;
  childrenOnly(root);
  if (root.children.length !== 1) throw new Error('Export a canonical banner article to start.');
  const article = root.firstElementChild;
  checkNode(article, 'article', ['data-homesliderx']);
  childrenOnly(article);
  const layouts = Object.create(null);
  for (const section of article.children) {
    checkNode(section, 'section', ['data-layout', 'data-layout-config']);
    childrenOnly(section);
    const device = section.dataset.layout;
    if (Object.hasOwn(layouts, device)) throw new Error('Duplicate device layout.');
    const elements = [...section.children].map(node => {
      const item = payload(node, 'element');
      const tag = displayTag(item);
      checkNode(node, tag, tag === 'img' ? ['data-element', 'alt'] : ['data-element']);
      if (node.children.length) {
        if (item.type !== 'rich') throw new Error('Only rich text supports nested runs.');
        childrenOnly(node);
        return { ...item, text: item.text || '', runs: [...node.children].map(run => {
          checkNode(run, 'span', ['data-run']);
          if (run.children.length) throw new Error('Nested formatting is unsupported. Use adjacent formatted runs.');
          return { ...payload(run, 'run'), text: run.textContent };
        }) };
      }
      return { ...item, text: node.textContent, ...(tag === 'img' ? { alt: node.getAttribute('alt') || '' } : {}) };
    });
    layouts[device] = { ...payload(section, 'layout-config'), elements };
  }
  return validateBanner({ ...payload(article, 'homesliderx'), layouts });
}

export function download(name, data, type) {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
