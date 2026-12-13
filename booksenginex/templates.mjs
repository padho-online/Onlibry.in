import { newId, validateBook } from './content.mjs';

const presets = [
  ['textbook', 'Textbook', 'Chapter 1', 'Introduction', 'paragraph'],
  ['question-answer', 'Question and Answer', 'Unit 1', 'Questions and answers', 'question'],
  ['previous-year', 'Previous Year Questions', 'Exam year', 'Question paper', 'question'],
  ['study-notes', 'Study Notes', 'Unit 1', 'Study notes', 'note'],
  ['formula', 'Formula Book', 'Subject 1', 'Formulas', 'formula'],
  ['mcq-practice', 'MCQ Practice', 'Unit 1', 'Practice questions', 'mcq'],
  ['revision', 'Revision Book', 'Unit 1', 'Quick review', 'summary'],
  ['current-affairs', 'Current Affairs', 'Month 1', 'Current affairs', 'paragraph'],
  ['custom', 'Custom Book'],
];
export const builtins = presets.map(([id, name, unit, topic, type]) => ({
  id, name, builtin: true, content: { schemaVersion: 1, bookType: id,
    units: unit ? [{ id: 'unit', title: unit, topics: [{ id: 'topic', title: topic, blocks: [
      { id: 'block', type, text: '', ...(type === 'question' ? { answer: '' } : {}),
        ...(type === 'mcq' ? { options: ['', ''], correct: 0 } : {}) },
    ] }] }] : [] },
}));

export function duplicateBookNode(node) {
  const copy = structuredClone(node);
  function renew(item) {
    item.id = newId();
    for (const key of ['units', 'topics', 'blocks', 'promptBlocks', 'answerBlocks']) {
      for (const child of item[key] ?? []) renew(child);
    }
  }
  if (Array.isArray(copy.units)) copy.units.forEach(renew);
  else renew(copy);
  return copy;
}

export function instantiateTemplate(content) {
  return { ...structuredClone(content), units: content.units.map(duplicateBookNode) };
}

export async function templatesRoute({ action, query, url, body, admin, reject, reply }) {
  if (action === 'templates') {
    const after = url.searchParams.get('after') || '';
    const { results } = await query('SELECT id, name, revision FROM books_templates WHERE id>? ORDER BY id LIMIT 25', after).all();
    return reply({ templates: [...(!after ? builtins.map(({ content, ...item }) => item) : []), ...results.slice(0, 24)],
      next: results.length > 24 ? results[23].id : null });
  }
  const id = body?.id ?? url.searchParams.get('id');
  if (action === 'template') {
    const template = await findTemplate(id, query);
    if (!template) reject(404, 'Template not found');
    return reply({ template });
  }
  if (action === 'template-delete') {
    const deleted = await query('DELETE FROM books_templates WHERE id=? AND revision=?', id, body.revision).run();
    if (!deleted.meta.changes) reject(409, 'Template changed or is read-only');
    return reply({ id });
  }
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 120) reject(422, 'Enter a template name up to 120 characters');
  let content;
  try { content = validateBook({ title: name, slug: 'template', content: body.content }).content; }
  catch (error) { reject(422, error.message); }
  if (!id) {
    const created = newId();
    await query('INSERT INTO books_templates(id,name,content,updated_by) VALUES(?,?,?,?)',
      created, name, JSON.stringify(content), admin.uid).run();
    return reply({ id: created, revision: 1 }, 201);
  }
  const saved = await query('UPDATE books_templates SET name=?,content=?,revision=revision+1,updated_by=? WHERE id=? AND revision=?',
    name, JSON.stringify(content), admin.uid, id, body.revision).run();
  if (!saved.meta.changes) reject(409, 'Template changed or is read-only');
  return reply({ id, revision: body.revision + 1 });
}

export async function findTemplate(id, query) {
  const builtin = builtins.find(template => template.id === id);
  if (builtin) return builtin;
  if (typeof id !== 'string') return null;
  const row = await query('SELECT id,name,content,revision FROM books_templates WHERE id=?', id).first();
  return row && { ...row, content: JSON.parse(row.content) };
}
