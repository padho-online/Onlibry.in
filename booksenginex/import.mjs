import { newId, validateBook } from './content.mjs';

export const columns = ['unit','topic','type','text','answer','optionA','optionB','optionC','optionD','correct'];
const aliases = {
  unit: ['unit','chapter'], topic: ['topic','section'], type: ['type','blocktype'], text: ['text','question','prompt','body'],
  answer: ['answer','explanation'], optionA: ['optiona','option1'], optionB: ['optionb','option2'],
  optionC: ['optionc','option3'], optionD: ['optiond','option4'], correct: ['correct','correctoption','answerkey'],
};
const supported = ['paragraph', 'question', 'mcq', 'note', 'definition', 'formula', 'example', 'heading'];
const clean = value => String(value ?? '').trim();
const normalized = value => clean(value).replace(/[^a-z0-9]/gi, '').toLowerCase();
const key = value => clean(value).toLowerCase().replace(/\s+/g, ' ');

export function detectColumns(header) {
  return Object.fromEntries(columns.map(name => [name, header.findIndex(value => aliases[name].includes(normalized(value)))]));
}

export function parseDelimited(source, delimiter) {
  const rows = [];
  let row = [], value = '', state = 'start';
  function field() { row.push(value); value = ''; state = 'start'; }
  function line() {
    field();
    if (row.length > 50) throw new Error('The file exceeds 50 columns.');
    rows.push(row);
    if (rows.length > 501) throw new Error('Import at most 500 data rows.');
    row = [];
  }
  const input = source.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < input.length; i++) {
    const current = input[i];
    if (state === 'quoted') {
      if (current === '"' && input[i + 1] === '"') { value += '"'; i++; }
      else if (current === '"') state = 'closed';
      else value += current;
    } else if (current === delimiter) field();
    else if (current === '\n') line();
    else if (current === '"' && state === 'start') state = 'quoted';
    else {
      if (state === 'closed' || current === '"') throw new Error('Unexpected quote near record ' + (rows.length + 1));
      value += current;
      state = 'plain';
    }
  }
  if (state === 'quoted') throw new Error('Unterminated quoted field.');
  if (row.length || value || state === 'closed') line();
  return rows;
}

export function previewRows({ book, rows, mapping, replace }) {
  if (mapping.text < 0) throw new Error('Map a column for text or question.');
  const original = book.content.units;
  const content = structuredClone(book.content);
  if (replace) content.units = [];
  const issues = [];
  const added = [];
  for (const [i, row] of rows.entries()) {
    if (!row.some(value => clean(value))) continue;
    const get = field => clean(row[mapping[field]]);
    const text = get('text');
    const answer = get('answer');
    const type = (get('type') || (get('optionA') ? 'mcq' : answer ? 'question' : 'paragraph')).toLowerCase();
    const unitTitle = get('unit') || 'Imported content';
    const topicTitle = get('topic') || 'General';
    const group = content.units.find(value => key(value.title) === key(unitTitle));
    const topic = group?.topics.find(value => key(value.title) === key(topicTitle));
    const oldUnit = original.find(value => key(value.title) === key(unitTitle));
    const oldTopic = oldUnit?.topics.find(value => key(value.title) === key(topicTitle));
    const matches = block => block.type === type && key(block.text) === key(text);
    const block = { id: replace ? oldTopic?.blocks.find(matches)?.id || newId() : newId(), type, text };
    try {
      if (!supported.includes(type)) throw new Error('Unsupported tabular block type: ' + type);
      if (type === 'question' || type === 'mcq') block.answer = answer;
      if (type === 'mcq') {
        const options = ['optionA','optionB','optionC','optionD'].map(get);
        while (options.length && !options.at(-1)) options.pop();
        const correct = get('correct').toUpperCase();
        block.options = options;
        block.correct = /^[A-D]$/.test(correct) ? correct.charCodeAt(0) - 65 : /^[1-4]$/.test(correct) ? Number(correct) - 1 : -1;
      }
      if (topic?.blocks.some(matches)) throw new Error('Duplicate block in this topic.');
      const unitId = group?.id || oldUnit?.id || newId();
      const topicId = topic?.id || oldTopic?.id || newId();
      validateBook({ ...book, content: { schemaVersion: 1, bookType: content.bookType,
        units: [{ id: unitId, title: unitTitle, topics: [{ id: topicId, title: topicTitle, blocks: [block] }] }] } }, { publishing: true });
      const targetUnit = group || { id: unitId, title: unitTitle, topics: [] };
      const targetTopic = topic || { id: topicId, title: topicTitle, blocks: [] };
      if (!group) content.units.push(targetUnit);
      if (!topic) targetUnit.topics.push(targetTopic);
      targetTopic.blocks.push(block);
      try { validateBook({ ...book, content }); }
      catch (error) {
        targetTopic.blocks.pop();
        if (!topic) targetUnit.topics.pop();
        if (!group) content.units.pop();
        throw error;
      }
      added.push({ row: i + 2, unitTitle, topicTitle, text });
    } catch (error) { issues.push({ row: i + 2, message: error.message }); }
  }
  return { content, added, issues };
}
