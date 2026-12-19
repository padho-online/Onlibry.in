import { newId, questionTypes } from './content.mjs';

const object = value => value && typeof value === 'object' && !Array.isArray(value);
const textKey = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').normalize('NFC').toLowerCase() : '';
const children = {
  units: ['topics'], topics: ['blocks'], blocks: ['promptBlocks', 'answerBlocks'],
  promptBlocks: [], answerBlocks: [],
};

// The catalog key is transport metadata. The selected row also owns the public slug.
export function bookWriteFields(input, existing) {
  if (!object(input)) return input;
  const { id, ...book } = input;
  return existing ? { ...book, slug: existing.slug } : book;
}

function matchKey(node, field) {
  if (field === 'units' || field === 'topics') return textKey(node.title);
  const question = questionTypes.includes(node.type);
  const text = textKey(node.text) || (question && Array.isArray(node.promptBlocks) ?
    node.promptBlocks.map(part => textKey(part?.text)).filter(Boolean).join(' ') : '');
  return text ? (question ? 'question' : node.type) + ':' + text : '';
}

function walk(nodes, field, visit) {
  if (!Array.isArray(nodes)) return;
  for (const node of nodes) {
    if (!object(node)) continue;
    visit(node, field);
    for (const child of children[field]) walk(node[child], child, visit);
  }
}

// Explicit IDs win, including when nodes are reordered. Match regenerated IDs only
// on unique titles or text within a matched parent. Never attach progress by position.
export function normalizeImportedNodes(nodes, field, previous, destinationId) {
  const oldById = new Map();
  const incomingIds = new Map();
  walk(previous, field, (node, kind) => oldById.set(node.id, { node, kind }));
  walk(nodes, field, ({ id }) => {
    if (id) incomingIds.set(id, (incomingIds.get(id) ?? 0) + 1);
  });
  const remapped = new Map();

  function reconcile(incoming, kind, siblings, selectedId) {
    if (!Array.isArray(incoming)) return incoming;
    const byKey = new Map();
    for (const node of siblings ?? []) {
      const key = matchKey(node, kind);
      if (key) byKey.set(key, byKey.has(key) ? null : node);
    }
    const counts = new Map();
    for (const node of incoming) {
      if (!object(node)) continue;
      const key = matchKey(node, kind);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return incoming.map(node => {
      if (!object(node)) return node;
      const exact = oldById.get(node.id);
      const key = matchKey(node, kind);
      const match = byKey.get(key);
      const missingId = node.id == null || node.id === '';
      const replaceableId = missingId || (typeof node.id === 'string' &&
        /^[a-zA-Z0-9_-]{1,80}$/.test(node.id) && incomingIds.get(node.id) === 1);
      const old = selectedId ? oldById.get(selectedId)?.node : exact?.kind === kind ? exact.node :
        (!exact && replaceableId && counts.get(key) === 1 && match && !incomingIds.has(match.id) ? match : null);
      const id = selectedId ?? old?.id ?? (missingId ? newId() : node.id);
      if (id !== node.id && incomingIds.get(node.id) === 1) remapped.set(node.id, id);
      const normalized = { ...node, id };
      for (const child of children[kind]) {
        if (child in node) normalized[child] = reconcile(node[child], child, old?.[child]);
      }
      return normalized;
    });
  }

  const normalized = reconcile(nodes, field, previous, destinationId);
  if (remapped.size) walk(normalized, field, node => {
    if (node.type === 'internal-link' && typeof node.url === 'string' && node.url.startsWith('#')) {
      const id = remapped.get(node.url.slice(1));
      if (id) node.url = '#' + id;
    }
  });
  return normalized;
}
