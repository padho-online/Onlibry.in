import { canHighlight } from './highlights.mjs';

const questionTypes = new Set(['question', 'mcq']);
const labelFromTopic = new Set(['html', 'rich-text', 'svg']);
const searchable = block => [block.text, block.answer, ...(block.options ?? []), ...(block.items ?? []), ...(block.rows?.flat() ?? [])];

export function normalizeBookSearch(value) {
  return value.normalize('NFKC').toLowerCase();
}

export function createReaderIndex(content) {
  const search = [];
  const units = content.units.map(unit => ({
    id: unit.id, title: unit.title, ...(unit.number ? { number: unit.number } : {}),
    ...(unit.description ? { description: unit.description } : {}), ...(unit.introduction ? { introduction: unit.introduction } : {}),
    topics: unit.topics.map(topic => {
      const questions = [];
      const highlightBlocks = [];
      for (const block of topic.blocks) {
        const question = questionTypes.has(block.type);
        if (question) questions.push({ id: block.id, text: block.text.slice(0, 180) });
        if (canHighlight(block)) highlightBlocks.push(block.id);
        const text = [...searchable(block), ...(block.promptBlocks ?? []).flatMap(searchable),
          ...(block.answerBlocks ?? []).flatMap(searchable)].filter(Boolean).join('\n');
        if (text) search.push({ unitId: unit.id, topicId: topic.id, blockId: block.id, question,
          label: labelFromTopic.has(block.type) ? topic.title : block.text?.slice(0, 105) || topic.title,
          terms: normalizeBookSearch(text) });
      }
      return { id: topic.id, title: topic.title, questions, highlightBlocks };
    }),
  }));
  return { manifest: { indexVersion: 2, schemaVersion: content.schemaVersion, bookType: content.bookType, settings: content.settings, units }, search };
}

export function searchBookIndex(index, input) {
  const term = normalizeBookSearch(input);
  const results = [];
  for (const item of index) {
    if (!item.terms.includes(term)) continue;
    const { terms, ...match } = item;
    results.push(match);
    if (results.length === 30) break;
  }
  return results;
}
