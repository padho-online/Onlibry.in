import { canHighlight, passageBlocks } from './highlights.mjs';

const questionTypes = new Set(['question', 'mcq']);
const labelFromTopic = new Set(['html', 'rich-text', 'svg']);
const searchable = block => [block.text, block.answer, ...(block.options ?? []), ...(block.items ?? []), ...(block.rows?.flat() ?? [])];

export function normalizeBookSearch(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase();
}
const words = value => normalizeBookSearch(value).match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
const plain = value => String(value ?? '').replace(/<[^>]*>/g, ' ').replace(/&(?:nbsp|amp|lt|gt|quot|apos);/g, ' ').replace(/\s+/g, ' ').trim();
const blockText = block => [...searchable(block), ...(block.promptBlocks ?? []).flatMap(searchable), ...(block.answerBlocks ?? []).flatMap(searchable)].filter(Boolean).map(plain).join(' ');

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
        for (const passage of passageBlocks(block)) if (canHighlight(passage)) highlightBlocks.push(passage.id);
        const prompt = question ? [block.text, ...(block.promptBlocks ?? []).map(blockText)].map(plain).join(' ') : '';
        const answer = question ? [block.answer, ...(block.options ?? []), ...(block.answerBlocks ?? []).map(blockText)].filter(Boolean).map(plain).join(' ') : blockText(block);
        if (prompt || answer) search.push({ unitId: unit.id, topicId: topic.id, blockId: block.id, question,
          label: labelFromTopic.has(block.type) ? topic.title : block.text?.slice(0, 105) || topic.title,
          prompt, answer });
      }
      return { id: topic.id, title: topic.title, questions, highlightBlocks };
    }),
  }));
  return { manifest: { indexVersion: 2, schemaVersion: content.schemaVersion, bookType: content.bookType, settings: content.settings, units }, search };
}

// Keep the combined published row below D1's 2,000,000-byte hard limit.
// Both derived indexes are optional and can be rebuilt from canonical content.
export function storedReaderIndex(content, canonicalJson = JSON.stringify(content)) {
  const encoder = new TextEncoder();
  const bytes = text => encoder.encode(text).byteLength;
  const reader = createReaderIndex(content);
  const candidateManifest = JSON.stringify(reader.manifest);
  const searchJson = JSON.stringify(reader.search);
  const indexBudget = Math.max(0, 1800 * 1024 - bytes(canonicalJson));
  const manifestJson = bytes(candidateManifest) <= indexBudget ? candidateManifest : null;
  const searchBudget = Math.max(0, Math.min(512 * 1024, indexBudget - (manifestJson ? bytes(manifestJson) : 0)));
  return { manifestJson, searchIndex: bytes(searchJson) <= searchBudget ? searchJson : null };
}

export function searchBookIndex(index, input) {
  const query = [...new Set(words(input))];
  if (!query.length) return [];
  const phrase = words(input).join(' ');
  const ranked = [];
  for (const [order, item] of index.entries()) {
    const { prompt, answer, terms, ...match } = item;
    const q = words(prompt ?? (item.question ? item.label : ''));
    const a = words(answer ?? terms);
    const qs = new Set(q), as = new Set(a);
    const qCount = query.filter(word => qs.has(word)).length;
    const aCount = query.filter(word => as.has(word)).length;
    const total = query.filter(word => qs.has(word) || as.has(word)).length;
    if (!total) continue;
    const tier = qCount === query.length ? 5 : qCount && total === query.length ? 4 : qCount ? 3 : total === query.length ? 2 : 1;
    const boost = Number(q.join(' ').includes(phrase)) * 2 + Number(a.join(' ').includes(phrase));
    const source = answer ?? terms ?? '';
    const tokens = String(source).split(/\s+/);
    const hit = tokens.findIndex(token => words(token).some(word => query.includes(word)));
    const start = Math.max(0, hit - 5);
    const snippet = aCount ? (start ? '…' : '') + tokens.slice(start, start + 24).join(' ') + (tokens.length > start + 24 ? '…' : '') : '';
    ranked.push({ match: { ...match, snippet }, tier, qCount, total, aCount, boost, order });
  }
  ranked.sort((a,b) => b.tier-a.tier || b.qCount-a.qCount || b.total-a.total || b.boost-a.boost || b.aCount-a.aCount || a.order-b.order);
  const seen = new Set();
  return ranked.filter(({match}) => { const key = JSON.stringify([match.unitId,match.topicId,match.blockId]); if (seen.has(key)) return false; seen.add(key); return true; }).slice(0,30).map(({match}) => match);
}
