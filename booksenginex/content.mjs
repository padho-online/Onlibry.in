export const blockTypes = ['heading', 'paragraph', 'question', 'mcq', 'definition', 'formula',
  'example', 'note', 'tip', 'warning', 'summary', 'quote', 'code', 'separator'];

export const bookTypes = ['textbook', 'question-answer', 'previous-year', 'study-notes',
  'formula', 'mcq-practice', 'revision', 'current-affairs', 'custom'];

export const newBookContent = () => ({ schemaVersion: 1, bookType: 'textbook', units: [] });
export const newId = () => crypto.randomUUID();
export const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function validateBook(input, { publishing = false } = {}) {
  function invalid(path, message) { throw new TypeError(path + ' ' + message); }
  function object(value, path, keys) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(path, 'must be an object');
    for (const key of Object.keys(value)) if (!keys.includes(key)) invalid(path + '.' + key, 'is unsupported');
  }
  function string(value, path, limit, required = false) {
    if (typeof value !== 'string' || value.length > limit || (required && !value.trim())) {
      invalid(path, 'must be ' + (required ? 'nonempty ' : '') + 'text of at most ' + limit + ' characters');
    }
    if (!value.isWellFormed() || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(value)) {
      invalid(path, 'contains characters unsupported by the book editors');
    }
    return value.trim();
  }
  function array(value, path, limit, required = false) {
    if (!Array.isArray(value) || value.length > limit || (required && !value.length)) {
      invalid(path, 'must contain ' + (required ? '1–' : 'at most ') + limit + ' items');
    }
    return value;
  }
  const ids = new Set();
  function id(value, path) {
    if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(value) || ids.has(value)) {
      invalid(path, 'must be a unique stable identifier');
    }
    ids.add(value);
  }
  object(input, 'book', ['title', 'slug', 'description', 'category', 'content']);
  const title = string(input.title, 'title', 180, true);
  const slug = string(input.slug, 'slug', 100, true);
  if (!slugPattern.test(slug)) invalid('slug', 'must use lowercase letters, numbers and single hyphens');
  const description = string(input.description ?? '', 'description', 3000);
  const category = string(input.category ?? '', 'category', 120);
  const { content } = input;
  object(content, 'content', ['schemaVersion', 'bookType', 'units']);
  if (content.schemaVersion !== 1) invalid('schemaVersion', 'must be 1');
  if (!bookTypes.includes(content.bookType)) invalid('bookType', 'is unsupported');
  let counts = { units: 0, topics: 0, blocks: 0, questions: 0 };
  array(content.units, 'units', 100, publishing).forEach((unit, u) => {
    const up = 'units[' + u + ']';
    object(unit, up, ['id', 'title', 'topics']);
    id(unit.id, up + '.id');
    string(unit.title, up + '.title', 180, true);
    counts.units++;
    array(unit.topics, up + '.topics', 100, publishing).forEach((topic, t) => {
      const tp = up + '.topics[' + t + ']';
      object(topic, tp, ['id', 'title', 'blocks']);
      id(topic.id, tp + '.id');
      string(topic.title, tp + '.title', 180, true);
      counts.topics++;
      array(topic.blocks, tp + '.blocks', 150, publishing).forEach((block, b) => {
        const bp = tp + '.blocks[' + b + ']';
        object(block, bp, ['id', 'type', 'text', 'answer', 'options', 'correct']);
        id(block.id, bp + '.id');
        if (!blockTypes.includes(block.type)) invalid(bp + '.type', 'is unsupported');
        string(block.text, bp + '.text', 12000, publishing && block.type !== 'separator');
        if (['question', 'mcq'].includes(block.type)) {
          counts.questions++;
          string(block.answer ?? '', bp + '.answer', 12000, publishing && block.type === 'question');
        } else if ('answer' in block) invalid(bp + '.answer', 'requires a question');
        if (block.type === 'mcq') {
          array(block.options, bp + '.options', 8, true);
          if (block.options.length < 2) invalid(bp + '.options', 'requires at least two choices');
          block.options.forEach((option, i) => string(option, bp + '.options[' + i + ']', 1000, publishing));
          if (!Number.isInteger(block.correct) || block.correct < 0 || block.correct >= block.options.length) invalid(bp + '.correct', 'must identify a choice');
        } else if ('options' in block || 'correct' in block) invalid(bp, 'choices require an MCQ');
        counts.blocks++;
      });
    });
  });
  if (new TextEncoder().encode(JSON.stringify(content)).byteLength > 384 * 1024) invalid('content', 'exceeds the current 384 KiB limit');
  return { title, slug, description, category, content, counts };
}
