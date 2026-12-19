import DOMPurify from 'dompurify';
import { answerBlockTypes, linkTypes, listTypes, maxAnswerBlocks, questionTypes } from '../../booksenginex/content.mjs';

export function plainHtmlArticle(source) {
  if (new TextEncoder().encode(source).byteLength > 3 * 1024 * 1024) throw Error('HTML exceeds the 3 MiB source limit.');
  const template = document.createElement('template');
  template.innerHTML = source;
  const title = (template.content.querySelector('h1')?.textContent || template.content.querySelector('title')?.textContent || '').trim().slice(0, 180);
  template.content.querySelectorAll('title, script, style').forEach(node => node.remove());
  const clean = DOMPurify.sanitize(template.innerHTML, {
    ALLOWED_TAGS: ['h1', 'h2', 'h3', 'h4', 'h5', 'p', 'br', 'strong', 'em', 'b', 'i', 'u', 's', 'sup', 'sub', 'code', 'mark',
      'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'blockquote', 'pre', 'hr', 'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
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
  writeQuestionFields(lines, block, indent);
  line('</div>', 0);
}

function writeQuestionFields(lines, value, indent) {
  const line = html => lines.push(indent + '  ' + html);
  if ('answer' in value) line('<p data-answer="">' + escape(value.answer) + '</p>');
  for (const [field, attribute] of [['promptBlocks', 'data-prompt-blocks'], ['answerBlocks', 'data-answer-blocks']]) {
    if (value[field]) {
      line('<div ' + attribute + '="">');
      for (const part of value[field]) writeBlock(lines, part, indent + '    ');
      line('</div>');
    }
  }
}

function writeTopic(lines, topic, indent) {
  lines.push(indent + '<section data-topic="' + escape(topic.id) + '">', indent + '  <h3>' + escape(topic.title) + '</h3>');
  for (const block of topic.blocks) writeBlock(lines, block, indent + '  ');
  lines.push(indent + '</section>');
}

function writeChapter(lines, { id, title, topics, ...properties }, indent) {
  lines.push(indent + '<section data-unit="' + escape(id) + '"' +
    (Object.keys(properties).length ? ' data-chapter="' + escape(JSON.stringify(properties)) + '"' : '') + '>',
  indent + '  <h2>' + escape(title) + '</h2>');
  for (const topic of topics) writeTopic(lines, topic, indent + '  ');
  lines.push(indent + '</section>');
}

export function scopedContentToHtml(value, scope) {
  const lines = [];
  switch (scope) {
    case 'chapter': writeChapter(lines, value, ''); break;
    case 'topic': writeTopic(lines, value, ''); break;
    case 'question': writeBlock(lines, value, ''); break;
    case 'blocks':
      for (const block of value) writeBlock(lines, block, '');
      break;
    case 'answer':
      lines.push('<div data-answer-scope="">');
      writeQuestionFields(lines, value, '');
      lines.push('</div>');
      break;
  }
  return lines.join('\n');
}

export function contentToHtml(content, metadata) {
  const lines = ['<article data-schema-version="1" data-book-type="' + escape(content.bookType) + '"' +
    (content.settings ? ' data-settings="' + escape(JSON.stringify(content.settings)) + '"' : '') +
    (metadata ? ' data-book="' + escape(JSON.stringify(metadata)) + '"' : '') + '>'];
  for (const unit of content.units) writeChapter(lines, unit, '  ');
  return [...lines, '</article>'].join('\n');
}

const scopes = {
  book: 'a complete book (<article>)',
  chapter: 'a chapter (<section data-unit>)',
  topic: 'a topic (<section data-topic>)',
  question: 'one block or question (<div data-block>)',
  blocks: 'one or more blocks (<div data-block>)',
  answer: 'an answer (<div data-answer-scope>)',
};
const startTag = /<([a-zA-Z][\w:.-]*)(?:[^"'<>]|"[^"]*"|'[^']*')*>/g;
const attribute = /([^\s=<>/"']+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/g;
const structuredAttributes = {
  article: ['data-schema-version', 'data-book-type', 'data-book', 'data-settings'],
  section: ['data-unit', 'data-topic'],
  div: ['data-block', 'data-type', 'data-answer-scope'],
};

export function isStructuredBookHtml(source) {
  const leading = source.trimStart().replace(/^(?:(?:<\?xml[^>]*\?>|<!--[\s\S]*?-->|<!doctype[^>]*>)\s*)+/i, '');
  const root = leading.matchAll(startTag).next().value;
  if (root?.index !== 0) return false;
  const tag = root[1].toLowerCase();
  const attributes = [...root[0].slice(tag.length + 1).matchAll(attribute)].map(match => match[1].toLowerCase());
  return structuredAttributes[tag]?.some(name => attributes.includes(name)) ||
    (tag === 'article' && /<section\s+[^>]*\bdata-unit\s*=/i.test(leading));
}

function actualScope(node) {
  if (node.tagName === 'article') return 'book';
  if (node.tagName === 'section' && node.hasAttribute('data-unit')) return 'chapter';
  if (node.tagName === 'section' && node.hasAttribute('data-topic')) return 'topic';
  if (node.tagName === 'div' && node.hasAttribute('data-answer-scope')) return 'answer';
  if (node.tagName === 'div' && (node.hasAttribute('data-block') || node.hasAttribute('data-type'))) return 'question';
  return null;
}

const textFormatting = new Set(['b', 'i', 'strong', 'em', 'u', 's', 'sup', 'sub', 'code', 'mark', 'span', 'br']);

// Decode a named HTML character reference once without treating its value as XML markup.
function compatibleXml(source) {
  const decoder = document.createElement('textarea');
  const entities = new Map();
  return source.replace(/&[a-z][a-z0-9]+;|<(?:br|hr)\s*>/gi, token => {
    if (token.startsWith('<')) return token.slice(0, -1) + '/>';
    if (['&amp;', '&lt;', '&gt;', '&quot;', '&apos;'].includes(token)) return token;
    if (!entities.has(token)) {
      decoder.innerHTML = token;
      const value = decoder.value;
      entities.set(token, value === token || value.includes(';') ? token :
        Array.from(value, char => '&#' + char.codePointAt(0) + ';').join(''));
    }
    return entities.get(token);
  });
}

const unsafeElement = /^(?:script|foreignObject|iframe|object|embed|form|input|button|style|link|meta|base)$/i;
const unsafeUrl = /^(?:(?:javascript|vbscript):|data:text\/html)/i;

function hasUnsafeMarkup(value) {
  if (!/<[a-z]/i.test(value)) return false;
  const template = document.createElement('template');
  template.innerHTML = value;
  return [...template.content.querySelectorAll('*')].some(element => unsafeElement.test(element.localName) ||
    [...element.attributes].some(({ name, value }) => /^on/i.test(name) ||
      (['xlink:href', 'href', 'src'].includes(name) && unsafeUrl.test(value.replace(/[\u0000-\u0020]/g, '')))));
}

function parseHtml(source, scope, readBook) {
  if (new TextEncoder().encode(source).byteLength > 3 * 1024 * 1024) throw new TypeError('HTML exceeds the 3 MiB source limit.');
  const declaration = /<!|<\?/.exec(source);
  if (declaration) {
    throw Object.assign(new TypeError('Use HTML without declarations or comments.'), { offset: declaration.index });
  }
  // A fragment wrapper supports sibling blocks without changing their whitespace or line numbers.
  const document = new DOMParser().parseFromString('<book-source>\n' + compatibleXml(source) + '\n</book-source>', 'application/xml');
  const parseError = document.querySelector('parsererror');
  if (parseError) {
    const position = /line (\d+) at column (\d+)/i.exec(parseError.textContent);
    throw Object.assign(new TypeError('Malformed BooksEngineX HTML. Check matching tags, quoted attributes and escaped characters.'), {
      line: position ? Math.max(1, Number(position[1]) - 1) : 1,
      column: position ? Number(position[2]) : 1,
    });
  }
  const root = document.documentElement;

  function fail(node, message) {
    const elements = [...root.querySelectorAll('*')];
    const tags = [...source.matchAll(startTag)];
    const token = tags[elements.indexOf(node)];
    const block = node?.closest('[data-block]');
    const topic = node?.closest('[data-topic]');
    const chapter = node?.closest('[data-unit]');
    const question = node?.closest('div[data-type="question"], div[data-type="mcq"]');
    const questionMeta = question?.getAttribute('data-question');
    let questionNumber = '';
    try { questionNumber = questionMeta ? JSON.parse(questionMeta)?.number ?? '' : ''; } catch { /* reported by metadata parsing */ }
    throw Object.assign(new TypeError(message), {
      offset: token?.index ?? 0, length: token?.[0].length ?? 1,
      tag: node?.tagName, blockId: block?.getAttribute('data-block'),
      unitName: chapter?.firstElementChild?.textContent, topicName: topic?.firstElementChild?.textContent,
      questionNumber, questionId: question?.getAttribute('data-block'),
    });
  }

  function expect(node, tag, attributes = [], optional = [], parent = root) {
    if (node?.tagName !== tag || node.namespaceURI ||
        !attributes.every(name => node.hasAttribute(name)) ||
        [...node.attributes].some(({ name }) => !attributes.includes(name) && !optional.includes(name))) {
      fail(node ?? parent, 'Expected <' + tag + '> with its BooksEngineX attributes.');
    }
    return node;
  }

  function children(node) {
    if ([...node.childNodes].some(child => child.nodeType !== 1 && (child.nodeType !== 3 || child.textContent.trim()))) {
      fail(node, 'Place all text inside the supported text elements.');
    }
    return [...node.children];
  }

  function text(node, tag, attributes = [], parent = root) {
    expect(node, tag, attributes, [], parent);
    if ([...node.childNodes].some(child => child.nodeType !== 3)) fail(node, 'Use plain text inside <' + tag + '>.');
    return node.textContent;
  }

  function formattedText(node) {
    return [...node.childNodes].map(child => {
      if (child.nodeType === 3) return child.data;
      if (!textFormatting.has(child.tagName) || child.attributes.length || child.namespaceURI) {
        fail(child, 'Use text or simple inline formatting inside the table cell or caption.');
      }
      return child.tagName === 'br' ? '\n' : formattedText(child);
    }).join('');
  }

  function metadata(node, attribute) {
    try { return JSON.parse(node.getAttribute(attribute)); }
    catch { fail(node, 'Invalid JSON in the ' + attribute + ' attribute.'); }
  }

  function readTable(node, value, parent) {
    const table = expect(node, 'table', [], [], parent);
    const rows = [];
    let caption;
    for (const part of children(table)) {
      if (part.tagName === 'caption' && caption === undefined) {
        caption = formattedText(expect(part, 'caption'));
      } else {
        const group = ['thead', 'tbody', 'tfoot'].includes(part.tagName)
          ? children(expect(part, part.tagName)) : [part];
        for (const row of group) {
          rows.push(children(expect(row, 'tr')).map(cell =>
            formattedText(expect(cell, cell.tagName === 'th' ? 'th' : 'td', [], cell.tagName === 'th' ? ['scope'] : []))));
        }
      }
    }
    if (caption && caption !== value.text) value.text = value.text ? value.text + '\n' + caption : caption;
    return rows;
  }

  function readQuestionFields(fields, value, parent, hasPrompt = true) {
    if (fields[0]?.hasAttribute('data-answer')) value.answer = text(fields.shift(), 'p', ['data-answer'], parent);
    for (const [field, attribute] of [['promptBlocks', 'data-prompt-blocks'], ['answerBlocks', 'data-answer-blocks']]) {
      if ((field !== 'promptBlocks' || hasPrompt) && fields[0]?.hasAttribute(attribute)) {
        const container = expect(fields.shift(), 'div', [attribute]);
        const parts = children(container);
        if (parts.length > maxAnswerBlocks) fail(container, 'Too many ' + field + '.');
        value[field] = parts.map(part => parseBlock(part, true));
      }
    }
  }

  function parseBlock(block, nested = false) {
    expect(block, 'div', ['data-type'], ['data-block', 'data-question']);
    const type = block.getAttribute('data-type');
    if (nested && !answerBlockTypes.includes(type)) fail(block, 'Use content blocks inside an answer or prompt.');
    const [body, ...fields] = children(block);
    const value = { id: block.getAttribute('data-block'), type, text: text(body, 'p', [], block) };
    if (['svg', 'rich-text', 'html'].includes(type) && hasUnsafeMarkup(value.text)) {
      fail(body, 'Remove executable or unsafe markup from this block.');
    }
    if (block.hasAttribute('data-question')) value.questionMeta = metadata(block, 'data-question');
    if (type === 'managed-image') {
      for (const field of ['assetId', 'caption', 'alignment', 'size']) {
        if (fields[0]?.getAttribute('data-media') === field) value[field] = text(fields.shift(), 'p', ['data-media'], block);
      }
    }
    if (linkTypes.includes(type)) value.url = text(fields.shift(), 'p', ['data-url'], block);
    if (listTypes.includes(type)) {
      const list = expect(fields.shift(), type === 'ordered-list' ? 'ol' : 'ul', [], [], block);
      value.items = children(list).map(item => text(item, 'li'));
    }
    if (type === 'table') value.rows = readTable(fields.shift(), value, block);
    if (type === 'mcq') {
      const choices = expect(fields.shift(), 'ol', ['data-correct'], [], block);
      const correct = choices.getAttribute('data-correct');
      if (!/^\d+$/.test(correct)) fail(choices, 'The correct choice must be a zero-based index.');
      value.correct = Number(correct);
      value.options = children(choices).map(choice => text(choice, 'li'));
    }
    if (questionTypes.includes(type)) readQuestionFields(fields, value, block);
    if (fields.length) fail(fields[0], 'Unsupported markup in block ' + value.id + '.');
    return value;
  }

  function parseTopic(topic) {
    expect(topic, 'section', [], ['data-topic']);
    const [heading, ...blocks] = children(topic);
    return { id: topic.getAttribute('data-topic'), title: text(heading, 'h3', [], topic), blocks: blocks.map(block => parseBlock(block)) };
  }

  function parseChapter(unit) {
    expect(unit, 'section', [], ['data-unit', 'data-chapter']);
    const [title, ...topics] = children(unit);
    return {
      ...(unit.hasAttribute('data-chapter') ? metadata(unit, 'data-chapter') : {}),
      id: unit.getAttribute('data-unit'),
      title: text(title, 'h2', [], unit),
      topics: topics.map(parseTopic),
    };
  }

  const [first, ...remaining] = children(root);
  const actual = first && actualScope(first);
  if (actual !== (scope === 'blocks' ? 'question' : scope) || (scope !== 'blocks' && remaining.length)) {
    fail(first, 'This editor expects ' + scopes[scope] + '. ' +
      (actual ? 'The source contains ' + (remaining.length ? 'multiple elements' : scopes[actual]) + '.' :
        'Use the exported structure for this scope.'));
  }
  switch (scope) {
    case 'chapter': return parseChapter(first);
    case 'topic': return parseTopic(first);
    case 'question': return parseBlock(first);
    case 'blocks': return [first, ...remaining].map(block => parseBlock(block));
    case 'answer': {
      const fields = children(expect(first, 'div', ['data-answer-scope']));
      const value = {};
      readQuestionFields(fields, value, first, false);
      if (fields.length) fail(fields[0], 'Use answer text or answer blocks inside the answer wrapper.');
      return value;
    }
    case 'book': {
      expect(first, 'article', [], ['data-schema-version', 'data-book-type', 'data-settings', 'data-book']);
      if (first.hasAttribute('data-book')) readBook?.(metadata(first, 'data-book'));
      return {
        schemaVersion: Number(first.getAttribute('data-schema-version') ?? 1),
        bookType: first.getAttribute('data-book-type') ?? 'textbook',
        ...(first.hasAttribute('data-settings') ? { settings: metadata(first, 'data-settings') } : {}),
        units: children(first).map(parseChapter),
      };
    }
  }
}

export function htmlToContent(source, readBook) {
  return parseHtml(source, 'book', readBook);
}

export function scopedContentFromHtml(source, scope) {
  return parseHtml(source, scope);
}
