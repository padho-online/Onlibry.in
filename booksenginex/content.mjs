import { pdfTemplates, validPdfTemplateText } from './pdf-templates.mjs';
import { validateReferenceNavigation } from './reference-navigation.mjs';

export const blockTypes = ['heading', 'paragraph', 'question', 'mcq', 'definition', 'formula',
  'example', 'note', 'tip', 'warning', 'summary', 'quote', 'code', 'separator',
  'subheading', 'instruction', 'key-concept', 'explanation', 'answer', 'reference',
  'rich-text', 'html', 'image', 'managed-image', 'svg', 'inline-equation', 'equation', 'table',
  'ordered-list', 'unordered-list', 'checklist', 'internal-link', 'external-link'];

export const questionTypes = ['question', 'mcq'];
export const questionKinds = {
  short: 'Short answer', long: 'Long answer', essay: 'Essay', definition: 'Definition',
  numerical: 'Numerical problem', worked: 'Worked example', mcq: 'Multiple choice', boolean: 'True or false',
  blanks: 'Fill in the blanks', other: 'Other',
};
export const answerBlockTypes = blockTypes.filter(type => !questionTypes.includes(type));
// Block counts are unrestricted; the encoded book size remains bounded.
export const maxAnswerBlocks = Infinity;
export const maxTopicBlocks = Infinity;
export const maxBookContentKiB = 1700;
export const maxBookDraftKiB = 1850;
export const maxBookRequestKiB = 1980;

export const listTypes = ['ordered-list', 'unordered-list', 'checklist'];
export const linkTypes = ['internal-link', 'external-link', 'image'];

export function supportedBookUrl(value, internal = false) {
  if (typeof value !== 'string' || /[\s\\]/u.test(value)) return false;
  if (internal) return /^\/[^/]/.test(value);
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
  } catch { return false; }
}


export const bookTypes = ['textbook', 'question-answer', 'previous-year', 'study-notes',
  'formula', 'mcq-practice', 'revision', 'current-affairs', 'custom'];

export const newBookContent = () => ({ schemaVersion: 1, bookType: 'textbook', units: [] });
export const presentationChoices = {
  theme: ['system','light','dark','sepia'], font: ['standard','large','larger'],
  width: ['standard','narrow','wide'], spacing: ['standard','compact','loose'],
  paper: ['A4','Letter'], pdfTemplate: Object.keys(pdfTemplates),
};
export const newId = () => crypto.randomUUID();
export const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const bookMetadataFields = {
  subtitle: ['Subtitle',180], shortDescription: ['Short description',400], author: ['Author',180], publisher: ['Publisher',160],
  language: ['Language',80], edition: ['Edition',100], isbn: ['ISBN',32], subject: ['Subject',120],
  subcategory: ['Subcategory',120], course: ['Course',120], university: ['University',160], examination: ['Examination',140],
  academicYear: ['Academic year',40], semester: ['Semester',40], difficulty: ['Difficulty',60],
};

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
      invalid(path, Number.isFinite(limit) ? 'must contain ' + (required ? '1 to ' : 'at most ') + limit + ' items' : required ? 'must contain at least one item' : 'must be an array');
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
  object(input, 'book', ['title', 'slug', 'description', 'category', 'content', 'sample_text', 'metadata']);
  const title = string(input.title, 'title', 180, true);
  const slug = string(input.slug, 'slug', 100, true);
  if (!slugPattern.test(slug)) invalid('slug', 'must use lowercase letters, numbers and single hyphens');
  const description = string(input.description ?? '', 'description', 3000);
  const category = string(input.category ?? '', 'category', 120);
  const sampleText = string(input.sample_text ?? '', 'sample_text', 1800);
  const metadata = {};
  if (input.metadata !== undefined) {
    const source = input.metadata;
    object(source, 'metadata', [
      ...Object.keys(bookMetadataFields),
      'year', 'tags', 'keywords', 'publicationDate', 'coverAssetId',
      'visibility', 'featured', 'discountPrice', 'lastPricePaise',
      'seoTitle', 'seoDescription', 'seoKeywords',
    ]);
    for (const [field, [,limit]] of Object.entries(bookMetadataFields)) {
      if (field in source) {
        const value = string(source[field], 'metadata.' + field, limit);
        if (value) metadata[field] = value;
      }
    }
    if ('year' in source) {
      if (!Number.isInteger(source.year) || source.year < 1000 || source.year > 9999) invalid('metadata.year', 'must be a four-digit year');
      metadata.year = source.year;
    }
    for (const field of ['tags','keywords']) {
      if (field in source) {
        const values = array(source[field], 'metadata.' + field, 20).map(item => string(item, 'metadata.' + field, 80, true));
        if (values.length) metadata[field] = [...new Map(values.map(item => [item.toLowerCase(), item])).values()];
      }
    }
    if (source.publicationDate !== undefined) {
      const date = string(source.publicationDate, 'metadata.publicationDate', 10, true);
      const instant = new Date(date + 'T00:00:00Z');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(instant.getTime()) || instant.toISOString().slice(0,10) !== date) {
        invalid('metadata.publicationDate', 'must be a valid date');
      }
      metadata.publicationDate = date;
    }
    if (source.coverAssetId !== undefined) {
      if (typeof source.coverAssetId !== 'string' || !/^[a-f0-9]{64}$/.test(source.coverAssetId)) invalid('metadata.coverAssetId', 'must identify an uploaded image');
      metadata.coverAssetId = source.coverAssetId;
    }
    if (source.visibility !== undefined) {
      if (!['visible', 'hidden'].includes(source.visibility)) invalid('metadata.visibility', 'must be visible or hidden');
      metadata.visibility = source.visibility;
    }
    if (source.featured !== undefined) {
      if (typeof source.featured !== 'boolean') invalid('metadata.featured', 'must be a boolean');
      metadata.featured = source.featured;
    }
    if (source.discountPrice !== undefined) {
      if (typeof source.discountPrice !== 'number' || !Number.isFinite(source.discountPrice) || source.discountPrice < 0 || source.discountPrice > 100000) {
        invalid('metadata.discountPrice', 'must be a non-negative number up to 100000');
      }
      metadata.discountPrice = source.discountPrice;
    }
    if (source.lastPricePaise !== undefined) {
      if (!Number.isInteger(source.lastPricePaise) || source.lastPricePaise < 0 || source.lastPricePaise > 10000000) {
        invalid('metadata.lastPricePaise', 'must be a valid integer price in paise');
      }
      metadata.lastPricePaise = source.lastPricePaise;
    }
    for (const [seoField, limit] of [['seoTitle', 180], ['seoDescription', 400]]) {
      if (seoField in source) {
        const value = string(source[seoField], 'metadata.' + seoField, limit);
        if (value) metadata[seoField] = value;
      }
    }
    if ('seoKeywords' in source) {
      const values = array(source.seoKeywords, 'metadata.seoKeywords', 25).map(item => string(item, 'metadata.seoKeywords', 80, true));
      if (values.length) metadata.seoKeywords = [...new Map(values.map(item => [item.toLowerCase(), item])).values()];
    }
  }
  const { content } = input;
  object(content, 'content', ['schemaVersion', 'bookType', 'units', 'settings']);
  if (content.schemaVersion !== 1) invalid('schemaVersion', 'must be 1');
  if (!bookTypes.includes(content.bookType)) invalid('bookType', 'is unsupported');
  if ('settings' in content) {
    const settings = content.settings;
    object(settings, 'settings', ['contentsLabel', 'theme', 'font', 'width', 'spacing', 'paper', 'orientation', 'pageNumbers',
      'pdfTemplate', 'pdfHeader', 'pdfFooter', 'relatedExams', 'relatedCollections', 'allowAds', 'publicPreview', 'syncDelayMs']);
    const choices = { ...presentationChoices, orientation: ['portrait','landscape'] };
    for (const [key, options] of Object.entries(choices)) {
      if (key in settings && !options.includes(settings[key])) invalid('settings.' + key, 'is unsupported');
    }
    if ('contentsLabel' in settings) string(settings.contentsLabel, 'settings.contentsLabel', 80, true);
    for (const field of ['pageNumbers', 'allowAds', 'publicPreview']) {
      if (field in settings && typeof settings[field] !== 'boolean') invalid('settings.' + field, 'must be boolean');
    }
    if ('syncDelayMs' in settings && (!Number.isInteger(settings.syncDelayMs) || settings.syncDelayMs < 500 || settings.syncDelayMs > 10000)) {
      invalid('settings.syncDelayMs', 'must be an integer from 500 to 10000');
    }
    for (const field of ['pdfHeader','pdfFooter']) {
      if (field in settings && !validPdfTemplateText(string(settings[field], 'settings.' + field, 240))) {
        invalid('settings.' + field, 'contains an unknown PDF variable');
      }
    }
    if ('relatedCollections' in settings) array(settings.relatedCollections, 'relatedCollections', 12).forEach(slug => {
      if (typeof slug !== 'string' || slug.length > 120 || !slugPattern.test(slug)) invalid('relatedCollections', 'needs valid collection URL slugs');
    });
    if ('relatedExams' in settings) array(settings.relatedExams, 'relatedExams', 12).forEach((exam, index) => {
      const path = 'relatedExams[' + index + ']';
      object(exam, path, ['kind','slug','title']);
      if (!['mock','quiz'].includes(exam.kind) || /[/\\?#\x00-\x1f]/.test(string(exam.slug, path + '.slug', 180, true))) {
        invalid(path, 'needs a published mock or quiz reference');
      }
      string(exam.title, path + '.title', 180, true);
    });
  }
  const counts = { units: 0, topics: 0, blocks: 0, questions: 0 };
  function validateBlock(block, bp, nested = false) {
    object(block, bp, ['id', 'type', 'text', 'promptBlocks', 'answer', 'answerBlocks', 'questionMeta',
      'options', 'correct', 'items', 'rows', 'url', 'assetId', 'caption', 'alignment', 'size']);
    id(block.id, bp + '.id');
    if (!(nested ? answerBlockTypes : blockTypes).includes(block.type)) invalid(bp + '.type', 'is unsupported');
    const { type } = block;
    const list = listTypes.includes(type);
    string(block.text, bp + '.text', type === 'svg' ? 30000 : 12000,
      publishing && !list && !['separator', 'table'].includes(type));
    if (linkTypes.includes(type)) {
      const url = string(block.url, bp + '.url', 2048, publishing);
      if (url && !supportedBookUrl(url, type === 'internal-link')) invalid(bp + '.url', 'must be an approved URL form');
    } else if ('url' in block) invalid(bp + '.url', 'requires an image or link');
    if (type === 'managed-image') {
      if (typeof block.assetId !== 'string' || !/^[a-f0-9]{64}$/.test(block.assetId)) invalid(bp + '.assetId', 'must identify an uploaded image');
      if ('caption' in block) string(block.caption, bp + '.caption', 2000);
      if ('alignment' in block && !['left','center','right'].includes(block.alignment)) invalid(bp + '.alignment', 'is unsupported');
      if ('size' in block && !['small','medium','full'].includes(block.size)) invalid(bp + '.size', 'is unsupported');
    } else if (['assetId','caption','alignment','size'].some(field => field in block)) invalid(bp, 'media fields require an uploaded image');
    if (list) {
      array(block.items, bp + '.items', 100, publishing)
        .forEach((item, i) => string(item, bp + '.items[' + i + ']', 2000, publishing));
    } else if ('items' in block) invalid(bp + '.items', 'requires a list');
    if (type === 'table') {
      array(block.rows, bp + '.rows', 100, publishing).forEach((row, i) => {
        array(row, bp + '.rows[' + i + ']', 20, true);
        if (row.length !== block.rows[0].length) invalid(bp + '.rows[' + i + ']', 'must have the same width as the header');
        row.forEach((cell, j) => string(cell, bp + '.rows[' + i + '][' + j + ']', 2000, publishing && i === 0));
      });
    } else if ('rows' in block) invalid(bp + '.rows', 'requires a table');
    if (questionTypes.includes(type)) {
      counts.questions++;
      const parts = 'answerBlocks' in block ? array(block.answerBlocks, bp + '.answerBlocks', maxAnswerBlocks) : [];
      string(block.answer ?? '', bp + '.answer', 12000, publishing && type === 'question' && !parts.some(part => part && part.type !== 'separator'));
      parts.forEach((part, index) => validateBlock(part, bp + '.answerBlocks[' + index + ']', true));
      if ('promptBlocks' in block) array(block.promptBlocks, bp + '.promptBlocks', maxAnswerBlocks)
        .forEach((part, index) => validateBlock(part, bp + '.promptBlocks[' + index + ']', true));
      if ('questionMeta' in block) {
        const meta = block.questionMeta;
        const path = bp + '.questionMeta';
        object(meta, path, ['kind', 'number', 'marks', 'difficulty', 'keywords', 'source', 'year', 'tags']);
        if ('kind' in meta && (!Object.hasOwn(questionKinds, meta.kind) || (['mcq', 'boolean'].includes(meta.kind) !== (type === 'mcq')))) {
          invalid(path + '.kind', 'does not match the question type');
        }
        for (const field of ['number', 'difficulty', 'source']) if (field in meta) string(meta[field], path + '.' + field, 180);
        for (const field of ['keywords', 'tags']) if (field in meta) array(meta[field], path + '.' + field, 20)
          .forEach(value => string(value, path + '.' + field, 80, true));
        if ('marks' in meta && (!Number.isFinite(meta.marks) || meta.marks < 0 || meta.marks > 1000)) invalid(path + '.marks', 'must be 0 to 1000');
        if ('year' in meta && (!Number.isInteger(meta.year) || meta.year < 1000 || meta.year > 9999)) invalid(path + '.year', 'must be a four-digit year');
      }
    } else if (['answer', 'answerBlocks', 'promptBlocks', 'questionMeta'].some(field => field in block)) invalid(bp, 'question fields require a question');
    if (block.type === 'mcq') {
      array(block.options, bp + '.options', 8, true);
      if (block.options.length < 2) invalid(bp + '.options', 'requires at least two choices');
      block.options.forEach((option, i) => string(option, bp + '.options[' + i + ']', 1000, publishing));
      if (!Number.isInteger(block.correct) || block.correct < 0 || block.correct >= block.options.length) invalid(bp + '.correct', 'must identify a choice');
    } else if ('options' in block || 'correct' in block) invalid(bp, 'choices require an MCQ');
    counts.blocks++;
  }
  array(content.units, 'units', 100, publishing).forEach((unit, u) => {
    const up = 'units[' + u + ']';
    object(unit, up, ['id', 'title', 'topics', 'number', 'description', 'introduction']);
    id(unit.id, up + '.id');
    string(unit.title, up + '.title', 180, true);
    for (const [field, limit] of [['number', 40], ['description', 1600], ['introduction', 5000]]) {
      if (field in unit) string(unit[field], up + '.' + field, limit);
    }
    counts.units++;
    array(unit.topics, up + '.topics', 100, publishing).forEach((topic, t) => {
      const tp = up + '.topics[' + t + ']';
      object(topic, tp, ['id', 'title', 'blocks']);
      id(topic.id, tp + '.id');
      string(topic.title, tp + '.title', 180, true);
      counts.topics++;
      array(topic.blocks, tp + '.blocks', maxTopicBlocks, publishing).forEach((block, b) =>
        validateBlock(block, tp + '.blocks[' + b + ']'));
    });
  });
  if (publishing) validateReferenceNavigation({ slug, content }, invalid);
  if (new TextEncoder().encode(JSON.stringify(content)).byteLength > maxBookContentKiB * 1024) invalid('content', 'exceeds the current ' + maxBookContentKiB + ' KiB limit');
  return { title, slug, description, category, content, counts,
    ...(input.sample_text !== undefined ? { sample_text: sampleText } : {}),
    ...(input.metadata !== undefined ? { metadata } : {}) };
}
