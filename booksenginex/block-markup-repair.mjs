import { linkTypes, listTypes, newId, questionTypes } from './content.mjs';

const UNSAFE_MARKUP_RE = /<\s*(script|iframe|object|embed|form|input|button|style|link|meta|base)\b|\bon[a-z]+\s*=|javascript\s*:|vbscript\s*:|data\s*:\s*text\/html/i;
const VOID_TAGS = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'area', 'base', 'col', 'embed', 'param', 'source', 'track', 'wbr']);

const escapeXml = value => String(value ?? '').replace(/[&<>"'\r]/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '\r': '&#13;',
})[ch]);

const unescapeXml = value => String(value ?? '')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'")
  .replace(/&#x27;/gi, "'")
  .replace(/&#13;/g, '\r')
  .replace(/&amp;/g, '&');

function offsetToLineCol(source, offset = 0) {
  let line = 1;
  let lastNl = -1;
  const max = Math.max(0, Math.min(offset, source.length));
  for (let i = 0; i < max; i++) {
    if (source.charCodeAt(i) === 10) { line++; lastNl = i; }
  }
  return { line, column: max - lastNl };
}

function parseAttributes(raw = '') {
  const attrs = {};
  const re = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(raw))) {
    attrs[m[1]] = m[2] !== undefined ? m[2] : m[3];
  }
  return attrs;
}

function findMatchingCloseTag(source, startAfterOpen, tagName) {
  const lower = tagName.toLowerCase();
  const tokenRe = new RegExp(`<(\\/)?${lower}(?=[\\s>/])([^>]*)>`, 'gi');
  tokenRe.lastIndex = startAfterOpen;
  let depth = 1;
  let m;
  while ((m = tokenRe.exec(source))) {
    const isClose = Boolean(m[1]);
    const isSelfClose = !isClose && /\/\s*$/.test(m[2]);
    if (isSelfClose) continue;
    if (isClose) depth--;
    else depth++;
    if (depth === 0) {
      return { innerEnd: m.index, closeEnd: m.index + m[0].length };
    }
  }
  return null;
}

function listDirectChildElements(source, innerStart, innerEnd) {
  const children = [];
  let pos = innerStart;
  while (pos < innerEnd) {
    const lt = source.indexOf('<', pos);
    if (lt === -1 || lt >= innerEnd) break;
    if (source.startsWith('<!--', lt)) {
      const endComment = source.indexOf('-->', lt + 4);
      pos = endComment === -1 ? innerEnd : endComment + 3;
      continue;
    }
    const openMatch = source.slice(lt, innerEnd).match(/^<([a-zA-Z][a-zA-Z0-9:-]*)([^>]*?)(\/?)>/);
    if (!openMatch) { pos = lt + 1; continue; }
    const tag = openMatch[1].toLowerCase();
    const rawAttrs = openMatch[2];
    const selfClose = Boolean(openMatch[3]) || VOID_TAGS.has(tag);
    const openEnd = lt + openMatch[0].length;
    let elemInnerEnd = openEnd;
    let closeEnd = openEnd;
    if (!selfClose) {
      const closed = findMatchingCloseTag(source, openEnd, tag);
      if (!closed || closed.closeEnd > innerEnd) {
        // Unclosed element; stop scanning conservatively
        children.push({
          tag,
          rawAttrs,
          attrs: parseAttributes(rawAttrs),
          openStart: lt,
          openEnd,
          innerStart: openEnd,
          innerEnd,
          closeEnd: innerEnd,
          outerHtml: source.slice(lt, innerEnd),
          innerHtml: source.slice(openEnd, innerEnd),
          ...offsetToLineCol(source, lt),
        });
        break;
      }
      elemInnerEnd = closed.innerEnd;
      closeEnd = closed.closeEnd;
    }
    children.push({
      tag,
      rawAttrs,
      attrs: parseAttributes(rawAttrs),
      openStart: lt,
      openEnd,
      innerStart: openEnd,
      innerEnd: elemInnerEnd,
      closeEnd,
      outerHtml: source.slice(lt, closeEnd),
      innerHtml: source.slice(openEnd, elemInnerEnd),
      ...offsetToLineCol(source, lt),
    });
    pos = closeEnd;
  }
  return children;
}

export function expectedStructureForType(type) {
  const parts = ['<p>...</p>'];
  if (type === 'managed-image') parts.push('optional <p data-media="assetId|caption|alignment|size">...</p>');
  if (linkTypes.includes(type)) parts.push('<p data-url="">...</p>');
  if (listTypes.includes(type)) parts.push(type === 'ordered-list' ? '<ol><li>...</li></ol>' : '<ul><li>...</li></ul>');
  if (type === 'table') parts.push('<table><tr><td>...</td></tr></table>');
  if (type === 'mcq') parts.push('<ol data-correct="0"><li>...</li></ol>');
  if (questionTypes.includes(type)) {
    parts.push('optional <p data-answer="">...</p>');
    parts.push('optional <div data-prompt-blocks="">...</div>');
    parts.push('optional <div data-answer-blocks="">...</div>');
  }
  return parts.join(' → ');
}

function stripTagsToPlain(html) {
  return unescapeXml(String(html ?? '').replace(/<[^>]*>/g, '')).trim();
}

function canonicalBlockFromExtraElement(child, indent = '      ') {
  const id = newId();
  const tag = child.tag;
  const inner = child.innerHtml.trim();

  if (tag === 'table') {
    const caption = inner.match(/<caption\b[^>]*>([\s\S]*?)<\/caption>/i)?.[1] ?? '';
    const rows = [];
    const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let trMatch;
    while ((trMatch = trRe.exec(inner))) {
      const cells = [];
      const cellRe = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi;
      let cMatch;
      while ((cMatch = cellRe.exec(trMatch[1]))) {
        cells.push(stripTagsToPlain(cMatch[1]));
      }
      if (cells.length) rows.push(cells);
    }
    const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
    const padded = rows.map(r => [...r, ...Array(maxCols - r.length).fill('')]);
    const tableLines = padded.map(r => `${indent}    <tr>${r.map(c => `<td>${escapeXml(c)}</td>`).join('')}</tr>`).join('\n');
    return {
      blockType: 'table',
      html: `${indent}<div data-block="${id}" data-type="table">\n${indent}  <p>${escapeXml(stripTagsToPlain(caption))}</p>\n${indent}  <table>\n${tableLines}\n${indent}  </table>\n${indent}</div>`,
    };
  }

  if (tag === 'ul' || tag === 'ol') {
    const blockType = tag === 'ol' ? 'ordered-list' : 'unordered-list';
    const items = [];
    const liRe = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
    let liMatch;
    while ((liMatch = liRe.exec(inner))) {
      items.push(stripTagsToPlain(liMatch[1]));
    }
    if (!items.length && inner) items.push(stripTagsToPlain(inner));
    const liLines = items.map(item => `${indent}    <li>${escapeXml(item)}</li>`).join('\n');
    return {
      blockType,
      html: `${indent}<div data-block="${id}" data-type="${blockType}">\n${indent}  <p></p>\n${indent}  <${tag}>\n${liLines}\n${indent}  </${tag}>\n${indent}</div>`,
    };
  }

  if (tag === 'svg') {
    return {
      blockType: 'svg',
      html: `${indent}<div data-block="${id}" data-type="svg">\n${indent}  <p>${escapeXml(child.outerHtml.trim())}</p>\n${indent}</div>`,
    };
  }

  if (tag === 'hr') {
    return {
      blockType: 'separator',
      html: `${indent}<div data-block="${id}" data-type="separator">\n${indent}  <p></p>\n${indent}</div>`,
    };
  }

  if (tag === 'blockquote') {
    return {
      blockType: 'quote',
      html: `${indent}<div data-block="${id}" data-type="quote">\n${indent}  <p>${escapeXml(stripTagsToPlain(inner))}</p>\n${indent}</div>`,
    };
  }

  if (tag === 'pre') {
    return {
      blockType: 'code',
      html: `${indent}<div data-block="${id}" data-type="code">\n${indent}  <p>${escapeXml(unescapeXml(child.innerHtml.replace(/<\/?code>/gi, '')))}</p>\n${indent}</div>`,
    };
  }

  if (['h1', 'h2', 'h3'].includes(tag)) {
    return {
      blockType: 'heading',
      html: `${indent}<div data-block="${id}" data-type="heading">\n${indent}  <p>${escapeXml(stripTagsToPlain(inner))}</p>\n${indent}</div>`,
    };
  }

  if (['h4', 'h5', 'h6'].includes(tag)) {
    return {
      blockType: 'subheading',
      html: `${indent}<div data-block="${id}" data-type="subheading">\n${indent}  <p>${escapeXml(stripTagsToPlain(inner))}</p>\n${indent}</div>`,
    };
  }

  const hasTags = /<[a-zA-Z][^>]*>/.test(inner);
  if (hasTags) {
    const isBlockHtml = /<\s*(?:ul|ol|li|table|tr|td|th|dl|dt|dd|blockquote|pre|h[1-5]|hr|p|div)\b/i.test(inner);
    const blockType = isBlockHtml ? 'html' : 'rich-text';
    const content = isBlockHtml ? child.outerHtml.trim() : inner;
    return {
      blockType,
      html: `${indent}<div data-block="${id}" data-type="${blockType}">\n${indent}  <p>${escapeXml(content)}</p>\n${indent}</div>`,
    };
  }

  return {
    blockType: 'paragraph',
    html: `${indent}<div data-block="${id}" data-type="paragraph">\n${indent}  <p>${escapeXml(unescapeXml(inner))}</p>\n${indent}</div>`,
  };
}

function classifyCanonicalChildren(children, type) {
  let idx = 0;
  // 1. Mandatory <p>
  if (children[idx]?.tag === 'p' && !Object.keys(children[idx].attrs).length) {
    idx++;
  }
  // 2. managed-image fields
  if (type === 'managed-image') {
    for (const field of ['assetId', 'caption', 'alignment', 'size']) {
      if (children[idx]?.tag === 'p' && children[idx].attrs['data-media'] === field) idx++;
    }
  }
  // 3. link URL
  if (linkTypes.includes(type) && children[idx]?.tag === 'p' && 'data-url' in children[idx].attrs) {
    idx++;
  }
  // 4. list items
  if (listTypes.includes(type)) {
    const expectedTag = type === 'ordered-list' ? 'ol' : 'ul';
    if (children[idx]?.tag === expectedTag && !Object.keys(children[idx].attrs).length) idx++;
  }
  // 5. table
  if (type === 'table' && children[idx]?.tag === 'table' && !Object.keys(children[idx].attrs).length) {
    idx++;
  }
  // 6. mcq options
  if (type === 'mcq' && children[idx]?.tag === 'ol' && 'data-correct' in children[idx].attrs) {
    idx++;
  }
  // 7. question fields
  let answerBlocksNode = null;
  if (questionTypes.includes(type)) {
    if (children[idx]?.tag === 'p' && 'data-answer' in children[idx].attrs) idx++;
    if (children[idx]?.tag === 'div' && 'data-prompt-blocks' in children[idx].attrs) idx++;
    if (children[idx]?.tag === 'div' && 'data-answer-blocks' in children[idx].attrs) {
      answerBlocksNode = children[idx];
      idx++;
    }
  }
  return { validUntil: idx, extras: children.slice(idx), answerBlocksNode };
}

/**
 * Detect and safely repair `Unsupported markup in block {blockId}.` in canonical HTML.
 * Never silently discards any element or content.
 */
export function inspectAndRepairHtmlBlockMarkup(rawSource, selectedBlockId) {
  const issues = [];
  const changes = [];
  const edits = []; // { start, end, replacement }

  const blockOpenRe = /<div\b([^>]*\bdata-block=["']([^"']+)["'][^>]*)>/gi;
  let m;
  while ((m = blockOpenRe.exec(rawSource))) {
    const attrs = parseAttributes(m[1]);
    const blockId = attrs['data-block'] || m[2];
    const type = attrs['data-type'] || '';
    if (!type || (selectedBlockId && blockId !== selectedBlockId)) continue;

    const openStart = m.index;
    const openEnd = m.index + m[0].length;
    const closed = findMatchingCloseTag(rawSource, openEnd, 'div');
    if (!closed) continue;

    const children = listDirectChildElements(rawSource, openEnd, closed.innerEnd);
    const { extras, answerBlocksNode } = classifyCanonicalChildren(children, type);
    if (!extras.length) continue;

    const expected = expectedStructureForType(type);
    const lineStart = rawSource.lastIndexOf('\n', openStart) + 1;
    const indent = rawSource.slice(lineStart, openStart).match(/^\s*/)?.[0] || '      ';
    const isQuestion = questionTypes.includes(type);

    const siblingBlocks = [];
    const nestedAnswerBlocks = [];
    let blockModified = false;
    const removals = [];

    for (const extra of extras) {
      const childDesc = `<${extra.tag}${extra.rawAttrs}>`.slice(0, 80);
      const isUnsafe = UNSAFE_MARKUP_RE.test(extra.outerHtml);
      const isQuestionOnlyAttr = ('data-answer' in extra.attrs) || ('data-answer-blocks' in extra.attrs) || ('data-prompt-blocks' in extra.attrs);

      if (isUnsafe) {
        issues.push({
          id: `unsupported-markup-unsafe-${blockId}-${extra.line}`,
          code: 'UNSAFE_HTML',
          name: `Unsupported markup in block ${blockId}.`,
          severity: 'error',
          category: 'security',
          line: extra.line,
          column: extra.column,
          start: extra.openStart,
          end: extra.closeEnd,
          path: `div[data-block="${blockId}"] > ${extra.tag}`,
          location: `Block ${blockId} (${type}) → <${extra.tag}> → Line ${extra.line}`,
          unitName: '',
          topicName: '',
          questionNumber: '',
          blockId,
          current: childDesc,
          expected,
          explanation: `Unsafe element <${extra.tag}> inside block "${blockId}" (type "${type}") is blocked and cannot be auto-converted.`,
          suggestion: `Manually remove the unsafe <${extra.tag}> element or event handler before importing.`,
          autoFixable: false,
          fixKind: null,
          meta: { parentType: type, childTag: extra.tag },
        });
        continue;
      }

      if (isQuestionOnlyAttr && !isQuestion) {
        issues.push({
          id: `unsupported-markup-qattr-${blockId}-${extra.line}`,
          code: 'UNSUPPORTED_MARKUP_IN_BLOCK',
          name: `Unsupported markup in block ${blockId}.`,
          severity: 'error',
          category: 'structure',
          line: extra.line,
          column: extra.column,
          start: extra.openStart,
          end: extra.closeEnd,
          path: `div[data-block="${blockId}"] > ${extra.tag}`,
          location: `Block ${blockId} (${type}) → ${childDesc} → Line ${extra.line}`,
          unitName: '',
          topicName: '',
          questionNumber: '',
          blockId,
          current: childDesc,
          expected,
          explanation: `Question-only element ${childDesc} is not allowed inside a "${type}" block. The validator will not delete its content.`,
          suggestion: `Change block "${blockId}" data-type to "question" (or move this content into a question's answerBlocks manually).`,
          autoFixable: false,
          fixKind: null,
          meta: { parentType: type, childTag: extra.tag },
        });
        continue;
      }

      // Recoverable unsupported child element
      const converted = canonicalBlockFromExtraElement(extra, isQuestion ? indent + '    ' : indent);
      const targetDesc = isQuestion
        ? `Move <${extra.tag}> into <div data-answer-blocks=""> as a canonical "${converted.blockType}" block.`
        : `Extract <${extra.tag}> as a canonical sibling "${converted.blockType}" block immediately after "${blockId}".`;

      issues.push({
        id: `unsupported-markup-${blockId}-${extra.line}-${extra.column}`,
        code: 'UNSUPPORTED_MARKUP_IN_BLOCK',
        name: `Unsupported markup in block ${blockId}.`,
        severity: 'error',
        category: 'structure',
        line: extra.line,
        column: extra.column,
        start: extra.openStart,
        end: extra.closeEnd,
        path: `div[data-block="${blockId}"] > ${extra.tag}`,
        location: `Block ${blockId} (${type}) → <${extra.tag}> → Line ${extra.line}`,
        unitName: '',
        topicName: '',
        questionNumber: '',
        blockId,
        current: childDesc,
        expected,
        explanation: `Unsupported markup in block ${blockId}. Direct child <${extra.tag}> is not permitted at this position inside a "${type}" block.`,
        suggestion: `${targetDesc} All text, formatting, lists, tables, SVGs and existing IDs are preserved.`,
        autoFixable: true,
        fixKind: 'repair-unsupported-markup',
        meta: { parentType: type, childTag: extra.tag, targetBlockType: converted.blockType },
      });

      removals.push({ start: extra.openStart, end: extra.closeEnd });
      if (isQuestion) nestedAnswerBlocks.push(converted.html);
      else siblingBlocks.push(converted.html);
      blockModified = true;
      changes.push({
        kind: 'unsupported-markup',
        path: `block:${blockId}`,
        from: `<${extra.tag}>`,
        to: converted.blockType,
        description: isQuestion
          ? `Moved <${extra.tag}> from block "${blockId}" into answerBlocks as "${converted.blockType}".`
          : `Converted <${extra.tag}> inside block "${blockId}" into canonical sibling "${converted.blockType}" block.`,
      });
    }

    if (blockModified) {
      // Rebuild this block's inner range cleanly (without touching earlier valid children)
      let nextBlock = rawSource.slice(openStart, closed.closeEnd);
      // Apply removals from back to front relative to openStart
      const relRemovals = removals
        .map(r => ({ start: r.start - openStart, end: r.end - openStart }))
        .sort((a, b) => b.start - a.start);
      for (const r of relRemovals) {
        let s = r.start;
        while (s > 0 && (nextBlock[s - 1] === ' ' || nextBlock[s - 1] === '\t')) s--;
        if (s > 0 && nextBlock[s - 1] === '\n') s--;
        nextBlock = nextBlock.slice(0, s) + nextBlock.slice(r.end);
      }

      if (isQuestion && nestedAnswerBlocks.length) {
        const joined = nestedAnswerBlocks.join('\n');
        if (answerBlocksNode) {
          const abInsertAt = answerBlocksNode.innerEnd - openStart;
          nextBlock = nextBlock.slice(0, abInsertAt) + '\n' + joined + '\n' + indent + '  ' + nextBlock.slice(abInsertAt);
        } else {
          const closeDivIdx = nextBlock.lastIndexOf('</div>');
          nextBlock = nextBlock.slice(0, closeDivIdx) +
            `  <div data-answer-blocks="">\n${joined}\n${indent}  </div>\n${indent}` +
            nextBlock.slice(closeDivIdx);
        }
      }

      if (siblingBlocks.length) {
        nextBlock = nextBlock + '\n' + siblingBlocks.join('\n');
      }

      edits.push({ start: openStart, end: closed.closeEnd, replacement: nextBlock });
    }

    // Advance regex past this outer block so nested blocks inside answerBlocks are scanned separately
    blockOpenRe.lastIndex = closed.closeEnd;
  }

  // Apply non-overlapping edits from back to front
  let fixedSource = rawSource;
  edits.sort((a, b) => b.start - a.start);
  for (const edit of edits) {
    fixedSource = fixedSource.slice(0, edit.start) + edit.replacement + fixedSource.slice(edit.end);
  }

  return { source: fixedSource, issues, changes };
}

/**
 * Inspect unexpected child/markup properties on JSON blocks (analogue of HTML unsupported markup).
 */
export const JSON_CHILD_CONTAINER_KEYS = ['children', 'subBlocks', 'extraBlocks', 'blocks'];
export const JSON_RAW_MARKUP_KEYS = ['markup', 'html'];

export function isNonEmptyValue(value) {
  if (value === undefined || value === null || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value).length > 0;
  return true;
}
