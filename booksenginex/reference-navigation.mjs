// Use the existing SmartReaderX route and stable IDs, never PDF page numbers.
const readerQuestionPath = /^\/books\/([a-z0-9]+(?:-[a-z0-9]+)*)\/read\/([a-zA-Z0-9_-]{1,80})\/([a-zA-Z0-9_-]{1,80})\/([a-zA-Z0-9_-]{1,80})$/;

export function parseQuestionLink(url) {
  const match = typeof url === 'string' && readerQuestionPath.exec(url);
  return match ? { slug: match[1], unitId: match[2], topicId: match[3], questionId: match[4] } : null;
}

// A reference question keeps its original ID and metadata for bookmarks, notes,
// search and progress. Its answer consists solely of native question links.
export function questionReferenceLinks(block, slug) {
  if (block?.type !== 'question' || block.answer?.trim() || block.promptBlocks?.length || !block.answerBlocks?.length) return null;
  if (!block.answerBlocks.every(part => part.type === 'internal-link' && parseQuestionLink(part.url)?.slug === slug)) return null;
  return block.answerBlocks;
}

// Deliberately narrow: no academic references, "refer similar" exercises, or
// substantive answers with an optional study pointer are classified as reference-only.
const explicitAnswerPointer = /\b(?:for\s+(?:the\s+)?(?:answer|ans\.?)\s*[,.:]?\s*(?:please\s+)?(?:refer|see)|answer\s+(?:is\s+)?(?:given|available)\s+in\s+(?:another|unit|topic|question)|(?:see|refer\s+(?:to\s+)?)\s*(?:the\s+)?(?:above|previous)\s+answer)\b/i;
const standalonePointer = /^(?:(?:for\s+(?:the\s+)?(?:answer|ans\.?)\s*[,.:]?\s*)?(?:please\s+)?(?:refer(?:\s+to)?|see)\s+(?:the\s+)?(?:unit\b|page\b|topic\b|section\s+\d|esaq\s*[-. ]*\d|(?:the\s+)?short\s+(?:answer\s+)?q(?:uestion)?\s*\d|q(?:uestion)?[.\s]*\d|q\s*\.?\s*no\b|question\s+no\b|previous\s+question\b|above\s+answer\b|previous\s+answer\b|above\b)|same\s+as\s+(?:the\s+)?(?:question\b|q\.?\s*\d|above\b)|answer\s+(?:is\s+)?(?:given|available)\s+in\s+(?:another|unit|topic|question)\b)/i;
const referenceSection = /\b(?:faq[s]?|frequently\s+asked|important\s+questions|previous\s+year\s+questions|repeated\s+questions|(?:essay|short|long)\s+(?:answer\s+)?questions.*answer\s+(?:references|pointers))\b/i;
const plain = text => String(text ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/gi, ' ').replace(/\s+/g, ' ').trim();
const onlyPointer = text => {
  const value = plain(text).replace(/^\s*(?:(?:answer|ans)\s*[:.-]\s*)?(?:\[|\()?\s*/i, '');
  if (!standalonePointer.test(value)) return false;
  // A standalone answer pointer is brief; an exposition following one is not.
  // Multi-sentence academic text is not rejected merely for starting "see".
  return value.length <= 320 && !/[.!?]\s+(?!\s*(?:Q\.?\s*(?:No\.?|\d)|Page\b|Unit\b|Topic\b|\d|\(|[IVX]+\b))/i.test(value.replace(/\b(No|Q|Pg)\./gi, '$1'));
};

function listEntryPointer(text) {
  const value = plain(text);
  if (onlyPointer(value)) return true;
  const suffix = value.match(/(?:\s[—–→-]\s|\s{2,}|\)\s+)([^]*?)$/);
  // Explicit "for answer ..." is unambiguous in a question list.
  const explicit = explicitAnswerPointer.exec(value);
  return Boolean(explicit && onlyPointer(value.slice(explicit.index))) || Boolean(suffix && onlyPointer(suffix[1]));
}

function questionPointer(block) {
  const parts = block.answerBlocks ?? [];
  const answer = plain(block.answer);
  if (!parts.length) return onlyPointer(answer);
  if (parts.some(part => part.type === 'internal-link' || part.type === 'external-link' ||
      part.type === 'table' || part.type === 'svg' || part.type === 'image' || part.type === 'managed-image' ||
      part.type === 'code' || part.type === 'equation' || part.type === 'formula' || part.items?.length)) return false;
  const text = [answer, ...parts.filter(part => part.type !== 'separator').map(part => plain(part.text))].filter(value => value && !/^(?:answer|ans)\s*[:.-]?$/i.test(value));
  return text.length > 0 && text.every(onlyPointer);
}

export function validateReferenceNavigation(book, invalid) {
  const targets = new Map();
  const entries = [];
  book.content.units.forEach((unit, u) => unit.topics.forEach((topic, t) => topic.blocks.forEach((block, b) => {
    const path = `units[${u}].topics[${t}].blocks[${b}]`;
    if (block.type === 'question' || block.type === 'mcq') {
      targets.set(`${unit.id}/${topic.id}/${block.id}`, block);
    }
    entries.push({ topic, block, path });
  })));
  function inspect(block, path, inSection) {
    if (block.type === 'internal-link') {
      const destination = parseQuestionLink(block.url);
      if (!destination && typeof block.url === 'string' && block.url.startsWith('/books/' + book.slug + '/read/') && block.url.split('/').length >= 7) {
        invalid(path + '.url', 'must use a stable book/unit/topic/question route');
      }
      if (destination?.slug === book.slug) {
        const target = targets.get(`${destination.unitId}/${destination.topicId}/${destination.questionId}`);
        if (!target || questionPointer(target) || questionReferenceLinks(target, book.slug)) invalid(path + '.url', 'must point to an existing answered question in this book');
      }
    }
    if (block.type === 'question' && !block.answer?.trim() && !block.promptBlocks?.length && block.answerBlocks?.length && block.answerBlocks.every(part => part.type === 'internal-link') && !questionReferenceLinks(block, book.slug)) {
      invalid(path + '.answerBlocks', 'reference questions must link directly to answered questions in this book');
    }
    if (block.type === 'question' && questionPointer(block)) {
      invalid(path + '.answerBlocks', 'contains only an answer reference; link to the verified question or supply its actual answer');
    }
    if (block.items?.some(listEntryPointer)) {
      invalid(path + '.items', 'contains an unresolved answer reference; replace it with a verified internal question link');
    }
    if (inSection && !['question','mcq','internal-link','external-link','svg','code'].includes(block.type)) {
      const text = String(block.text ?? '');
      const listItems = [...text.matchAll(/<li(?:\s[^>]*)?>([^]*?)<\/li>/gi)].map(match => match[1]);
      if (listItems.some(listEntryPointer) || (!listItems.length && listEntryPointer(text))) {
        invalid(path + '.text', 'contains an unresolved answer reference; replace it with a verified internal question link');
      }
      if (block.rows?.some(row => row.some(onlyPointer))) {
        invalid(path + '.rows', 'contains an unresolved answer reference; replace it with a verified internal question link');
      }
    }
    // A question that already has a standalone answer is not rejected for a
    // supplemental academic reference. Still check rich question-list blocks.
    for (const [i, part] of (block.promptBlocks ?? []).entries()) {
      if (part.type === 'internal-link') inspect(part, path + '.promptBlocks[' + i + ']', inSection);
    }
    for (const [i, part] of (block.answerBlocks ?? []).entries()) {
      if (part.type === 'internal-link' || part.items?.length || /<li(?:\s|>)/i.test(part.text ?? '')) {
        inspect(part, path + '.answerBlocks[' + i + ']', inSection);
      }
    }
  }
  for (const { topic, block, path } of entries) inspect(block, path, referenceSection.test(topic.title));
}
