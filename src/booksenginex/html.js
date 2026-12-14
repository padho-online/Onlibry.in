import DOMPurify from 'dompurify';
import { answerBlockTypes, linkTypes, listTypes, maxAnswerBlocks, questionTypes } from '../../booksenginex/content.mjs';

export function plainHtmlArticle(source) {
  if (source.length > 3 * 1024 * 1024) throw Error('HTML exceeds the 3 MiB source limit.');
  const template = document.createElement('template');
  template.innerHTML = source;
  const title = (template.content.querySelector('h1')?.textContent || template.content.querySelector('title')?.textContent || '').trim().slice(0, 180);
  template.content.querySelectorAll('title, script, style').forEach(node => node.remove());
  const clean = DOMPurify.sanitize(template.innerHTML, {
    ALLOWED_TAGS: ['h1', 'h2', 'h3', 'h4', 'h5', 'p', 'br', 'strong', 'em', 'b', 'i', 'u', 's', 'sup', 'sub', 'code', 'mark',
      'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'blockquote', 'pre', 'hr', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
      'svg', 'g', 'defs', 'marker', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'path', 'line', 'polyline', 'polygon', 'rect', 'circle', 'ellipse', 'text', 'tspan'],
    ALLOWED_ATTR: ['id', 'xmlns', 'viewBox', 'width', 'height', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'd', 'points',
      'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'opacity', 'transform', 'font-size', 'font-weight',
      'text-anchor', 'dominant-baseline', 'preserveAspectRatio', 'markerWidth', 'markerHeight', 'refX', 'refY', 'orient', 'marker-end', 'marker-start',
      'offset', 'stop-color', 'stop-opacity'],
    ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false,
  }).trim();
  if (!clean.replace(/<[^>]*>/g, '').trim() && !/<svg\b/i.test(clean)) throw Error('HTML has no readable content. Paste headings, paragraphs or lists.');
  return { title, html: clean.replace(/<h[1-3]>/g, '<h4>').replace(/<\/h[1-3]>/g, '</h4>') };
}

const escape = value => String(value).replace(/[&<>"'\r]/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '\r': '&#13;' })[character]);

function writeBlock(lines, block, indent) {
  const line = (html, depth = 1) => lines.push(indent + '  '.repeat(depth) + html);
  line('<div data-block="' + escape(block.id) + '" data-type="' + escape(block.type) + '"' +
    (block.questionMeta ? ' data-question="' + escape(JSON.stringify(block.questionMeta)) + '"' : '') + '>', 0);
  line('<p>' + escape(block.text) + '</p>');
  if (block.type === 'managed-image') {
    for (const field of ['assetId', 'caption', 'alignment', 'size']) {
      if (field in block) line('<p data-media="' + field + '">' + escape(block[field]) + '</p>');
    }
  }
  if (linkTypes.includes(block.type)) line('<p data-url="">' + escape(block.url) + '</p>');
  if (listTypes.includes(block.type)) {
    const tag = block.type === 'ordered-list' ? 'ol' : 'ul';
    line('<' + tag + '>');
    block.items.forEach(item => line('<li>' + escape(item) + '</li>', 2));
    line('</' + tag + '>');
  }
  if (block.type === 'table') {
    line('<table>');
    block.rows.forEach(row => line('<tr>' + row.map(cell => '<td>' + escape(cell) + '</td>').join('') + '</tr>', 2));
    line('</table>');
  }
  if (block.options) {
    line('<ol data-correct="' + block.correct + '">');
    block.options.forEach(option => line('<li>' + escape(option) + '</li>', 2));
    line('</ol>');
  }
  if ('answer' in block) line('<p data-answer="">' + escape(block.answer) + '</p>');
  for (const [field, attribute] of [['promptBlocks', 'data-prompt-blocks'], ['answerBlocks', 'data-answer-blocks']]) {
    if (block[field]) {
      line('<div ' + attribute + '="">');
      for (const part of block[field]) writeBlock(lines, part, indent + '    ');
      line('</div>');
    }
  }
  line('</div>', 0);
}

export function contentToHtml(content, metadata) {
  const lines = ['<article data-schema-version="1" data-book-type="' + escape(content.bookType) + '"' +
    (content.settings ? ' data-settings="' + escape(JSON.stringify(content.settings)) + '"' : '') +
    (metadata ? ' data-book="' + escape(JSON.stringify(metadata)) + '"' : '') + '>'];
  for (const unit of content.units) {
    const { id, title, topics, ...properties } = unit;
    lines.push('  <section data-unit="' + escape(id) + '"' +
      (Object.keys(properties).length ? ' data-chapter="' + escape(JSON.stringify(properties)) + '"' : '') + '>',
    '    <h2>' + escape(title) + '</h2>');
    for (const topic of topics) {
      lines.push('    <section data-topic="' + escape(topic.id) + '">', '      <h3>' + escape(topic.title) + '</h3>');
      for (const block of topic.blocks) writeBlock(lines, block, '      ');
      lines.push('    </section>');
    }
    lines.push('  </section>');
  }
  return [...lines, '</article>'].join('\n');
}

export function htmlToContent(source, readBook) {
  if (source.length > 3 * 1024 * 1024 || /<!|<\?/.test(source)) throw new TypeError('Use the exported HTML structure without declarations or comments.');
  const document = new DOMParser().parseFromString(source, 'application/xml');
  function expect(node, tag, attributes = []) {
    if (node?.tagName !== tag || node.namespaceURI || node.attributes.length !== attributes.length ||
        !attributes.every(name => node.hasAttribute(name))) throw new TypeError('Expected <' + tag + '> with the exported attributes.');
    return node;
  }
  function children(node) {
    if ([...node.childNodes].some(child => child.nodeType !== 1 && (child.nodeType !== 3 || child.textContent.trim()))) {
      throw new TypeError('Place all text inside the supported text elements.');
    }
    return [...node.children];
  }
  function text(node, tag, attributes) {
    expect(node, tag, attributes);
    if ([...node.childNodes].some(child => child.nodeType !== 3)) throw new TypeError('Use plain text inside <' + tag + '>.');
    return node.textContent;
  }
  function parseBlock(block, nested = false) {
    const meta = block.hasAttribute('data-question');
    expect(block, 'div', meta ? ['data-block', 'data-type', 'data-question'] : ['data-block', 'data-type']);
    const type = block.getAttribute('data-type');
    if (nested && !answerBlockTypes.includes(type)) throw new TypeError('Use content blocks inside an answer.');
    const [body, ...fields] = children(block);
    const value = { id: block.getAttribute('data-block'), type, text: text(body, 'p') };
    if (meta) value.questionMeta = JSON.parse(block.getAttribute('data-question'));
    if (type === 'managed-image') {
      for (const field of ['assetId', 'caption', 'alignment', 'size']) {
        if (fields[0]?.getAttribute('data-media') === field) value[field] = text(fields.shift(), 'p', ['data-media']);
      }
    }
    if (linkTypes.includes(type)) value.url = text(fields.shift(), 'p', ['data-url']);
    if (listTypes.includes(type)) {
      const list = expect(fields.shift(), type === 'ordered-list' ? 'ol' : 'ul');
      value.items = children(list).map(item => text(item, 'li'));
    }
    if (type === 'table') {
      const table = expect(fields.shift(), 'table');
      value.rows = children(table).map(row => children(expect(row, 'tr')).map(cell => text(cell, 'td')));
    }
    if (type === 'mcq') {
      const choices = expect(fields.shift(), 'ol', ['data-correct']);
      const correct = choices.getAttribute('data-correct');
      if (!/^\d+$/.test(correct)) throw new TypeError('The correct choice must be a zero-based index.');
      value.correct = Number(correct);
      value.options = children(choices).map(choice => text(choice, 'li'));
    }
    if (questionTypes.includes(type)) {
      if (fields[0]?.hasAttribute('data-answer')) value.answer = text(fields.shift(), 'p', ['data-answer']);
      for (const [field, attribute] of [['promptBlocks', 'data-prompt-blocks'], ['answerBlocks', 'data-answer-blocks']]) {
        if (fields[0]?.hasAttribute(attribute)) {
          const parts = children(expect(fields.shift(), 'div', [attribute]));
          if (parts.length > maxAnswerBlocks) throw new TypeError('Too many ' + field + '.');
          value[field] = parts.map(part => parseBlock(part, true));
        }
      }
    }
    if (fields.length) throw new TypeError('Unsupported markup in block ' + value.id + '.');
    return value;
  }
  const attributes = ['data-schema-version', 'data-book-type'].filter(attribute => document.documentElement?.hasAttribute(attribute));
  if (document.documentElement?.hasAttribute('data-settings')) attributes.push('data-settings');
  if (document.documentElement?.hasAttribute('data-book')) attributes.push('data-book');
  const root = expect(document.documentElement, 'article', attributes);
  if (root.hasAttribute('data-book')) readBook?.(JSON.parse(root.getAttribute('data-book')));
  return {
    schemaVersion: Number(root.getAttribute('data-schema-version') ?? 1),
    bookType: root.getAttribute('data-book-type') ?? 'textbook',
    ...(root.hasAttribute('data-settings') ? { settings: JSON.parse(root.getAttribute('data-settings')) } : {}),
    units: children(root).map(unit => {
      const properties = unit.hasAttribute('data-chapter');
      expect(unit, 'section', properties ? ['data-unit', 'data-chapter'] : ['data-unit']);
      const [title, ...topics] = children(unit);
      return {
        ...(properties ? JSON.parse(unit.getAttribute('data-chapter')) : {}),
        id: unit.getAttribute('data-unit'), title: text(title, 'h2'),
        topics: topics.map(topic => {
          expect(topic, 'section', ['data-topic']);
          const [heading, ...blocks] = children(topic);
          return {
            id: topic.getAttribute('data-topic'), title: text(heading, 'h3'),
            blocks: blocks.map(block => parseBlock(block)),
          };
        }),
      };
    }),
  };
}
