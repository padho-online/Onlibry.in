import { answerBlockTypes, linkTypes, listTypes, maxAnswerBlocks, questionTypes } from '../../booksenginex/content.mjs';

const escape = value => String(value).replace(/[&<>"'\r]/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '\r': '&#13;' })[character]);

function writeBlock(lines, block, indent) {
  const line = (html, depth = 1) => lines.push(indent + '  '.repeat(depth) + html);
  line('<div data-block="' + escape(block.id) + '" data-type="' + escape(block.type) + '">', 0);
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
  if (block.answerBlocks) {
    line('<div data-answer-blocks="">');
    for (const part of block.answerBlocks) writeBlock(lines, part, indent + '    ');
    line('</div>');
  }
  line('</div>', 0);
}

export function contentToHtml(content) {
  const lines = ['<article data-schema-version="1" data-book-type="' + escape(content.bookType) + '"' +
    (content.settings ? ' data-settings="' + escape(JSON.stringify(content.settings)) + '"' : '') + '>'];
  for (const unit of content.units) {
    lines.push('  <section data-unit="' + escape(unit.id) + '">', '    <h2>' + escape(unit.title) + '</h2>');
    for (const topic of unit.topics) {
      lines.push('    <section data-topic="' + escape(topic.id) + '">', '      <h3>' + escape(topic.title) + '</h3>');
      for (const block of topic.blocks) writeBlock(lines, block, '      ');
      lines.push('    </section>');
    }
    lines.push('  </section>');
  }
  return [...lines, '</article>'].join('\n');
}

export function htmlToContent(source) {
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
    expect(block, 'div', ['data-block', 'data-type']);
    const type = block.getAttribute('data-type');
    if (nested && !answerBlockTypes.includes(type)) throw new TypeError('Use content blocks inside an answer.');
    const [body, ...fields] = children(block);
    const value = { id: block.getAttribute('data-block'), type, text: text(body, 'p') };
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
      if (fields[0]?.hasAttribute('data-answer-blocks')) {
        const parts = children(expect(fields.shift(), 'div', ['data-answer-blocks']));
        if (parts.length > maxAnswerBlocks) throw new TypeError('Too many answer blocks.');
        value.answerBlocks = parts.map(part => parseBlock(part, true));
      }
    }
    if (fields.length) throw new TypeError('Unsupported markup in block ' + value.id + '.');
    return value;
  }
  const attributes = ['data-schema-version', 'data-book-type'];
  if (document.documentElement?.hasAttribute('data-settings')) attributes.push('data-settings');
  const root = expect(document.documentElement, 'article', attributes);
  return {
    schemaVersion: Number(root.getAttribute('data-schema-version')),
    bookType: root.getAttribute('data-book-type'),
    ...(root.hasAttribute('data-settings') ? { settings: JSON.parse(root.getAttribute('data-settings')) } : {}),
    units: children(root).map(unit => {
      expect(unit, 'section', ['data-unit']);
      const [title, ...topics] = children(unit);
      return {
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
