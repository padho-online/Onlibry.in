import { useEffect, useState } from 'react';

import { requestBooks } from './client';
import { canHighlight, matchingHighlights, passageBlocks, passageText } from '../../booksenginex/highlights.mjs';

const maps = ['viewed','completed','reading','bookmarks','difficult','questionBookmarks','notes','anchoredNotes','questions','highlights'];
const initial = Object.freeze({ viewed: {}, completed: {}, reading: {}, bookmarks: {}, difficult: {}, questionBookmarks: {}, notes: {}, anchoredNotes: {}, questions: {}, highlights: {}, last: null, saved: false });
let database;
function open() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('onlibry-books', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('progress');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}

function storage(key, update) {
  return open().then(db => new Promise((resolve, reject) => {
    const transaction = db.transaction('progress', update ? 'readwrite' : 'readonly');
    const store = transaction.objectStore('progress');
    const request = store.get(key);
    let value;
    request.onsuccess = () => {
      value = request.result ?? initial;
      if (!update) return;
      const next = update(value);
      if (next !== value) store.put(next, key);
      value = next;
    };
    transaction.oncomplete = () => resolve(value);
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  }));
}

function mergePatch(previous, next) {
  const patch = { ...previous, ...next };
  for (const field of maps) if (previous[field] || next[field]) patch[field] = { ...previous[field], ...next[field] };
  return patch;
}

function applyPatch(previous, patch) {
  const state = mergePatch(previous, patch);
  for (const field of maps) {
    if (state[field]) state[field] = Object.fromEntries(Object.entries(state[field]).filter(([, value]) => value !== null));
  }
  return state;
}

function pendingPatch(book, pending, bounded = true) {
  const topics = new Map();
  const questions = new Set();
  const passages = new Map();
  for (const unit of book.content.units) for (const topic of unit.topics) {
    topics.set(topic.id, unit.id);
    for (const question of topic.questions ?? topic.blocks?.filter(block => ['question','mcq'].includes(block.type)) ?? []) questions.add(question.id);
    if (topic.blocks) {
      for (const block of topic.blocks) for (const passage of passageBlocks(block)) {
        if (canHighlight(passage)) passages.set(passage.id, passageText(passage));
      }
    } else {
      for (const id of topic.highlightBlocks ?? []) passages.set(id, null);
    }
  }
  const patch = {};
  if ('saved' in pending) patch.saved = pending.saved;
  if (pending.last && topics.has(pending.last.topicId)) {
    patch.last = { unitId: topics.get(pending.last.topicId), topicId: pending.last.topicId };
  }
  let count = 0;
  for (const field of maps) {
    if (!pending[field]) continue;
    const ids = ['difficult','questionBookmarks','questions'].includes(field) ? questions : ['highlights','anchoredNotes'].includes(field) ? passages : topics;
    const selected = Object.entries(pending[field]).filter(([id, value]) => {
      if (value === null) return true;
      if (!ids.has(id)) return false;
      if (field === 'reading') return Number.isInteger(value) && value > 0 && value <= 100;
      const text = ['highlights','anchoredNotes'].includes(field) ? passages.get(id) : null;
      if (field === 'highlights') return typeof text !== 'string' || matchingHighlights(text, value).length === value.length;
      if (field === 'anchoredNotes') return typeof text !== 'string' || value.every(note =>
        Number.isInteger(note.start) && Number.isInteger(note.end) && note.start >= 0 && note.end > note.start &&
        note.end <= text.length && text.slice(note.start, note.end) === note.quote && typeof note.note === 'string' && note.note.trim());
      return typeof text !== 'string' || (field === 'questionBookmarks' && typeof value === 'boolean') || value === true;
    });
    const limit = field === 'notes' || field === 'highlights' ? 3 : 150;
    const batch = bounded ? selected.slice(0, Math.max(0, Math.min(150 - count, limit))) : selected;
    if (batch.length) patch[field] = Object.fromEntries(batch);
    count += batch.length;
  }
  return patch;
}

function undoSent(pending, sent) {
  const result = { ...pending };
  for (const field of Object.keys(sent)) {
    if (maps.includes(field)) {
      const current = { ...result[field] };
      for (const [id, value] of Object.entries(sent[field])) {
        if (current[id] === value || (Array.isArray(value) && JSON.stringify(current[id]) === JSON.stringify(value))) delete current[id];
      }
      if (Object.keys(current).length) result[field] = current;
      else delete result[field];
    } else if (field === 'last' ? result.last?.topicId === sent.last.topicId :
      JSON.stringify(result[field]) === JSON.stringify(sent[field])) delete result[field];
  }
  return result;
}

export function useBookProgress(owner, book, user, unitId, topicId, offline = false) {
  const [record, setRecord] = useState(null);
  const [error, setError] = useState('');
  const [syncIssue, setSyncIssue] = useState('');
  const [revision, refresh] = useState(0);
  const key = book?.id && owner ? JSON.stringify([owner, book.id]) : null;
  useEffect(() => {
    if (!key) return;
    let active = true;
    setError('');
    storage(key, topicId ? current => {
      if (current.last?.topicId === topicId && current.last?.unitId === unitId && current.viewed[topicId] === true) return current;
      const patch = { last: { unitId, topicId }, viewed: { [topicId]: true } };
      return { ...applyPatch(current, patch), ...(user ? { pending: mergePatch(current.pending ?? {}, patch) } : {}) };
    } : null).then(value => {
      if (active) { setRecord({ key, value }); if (user) refresh(n => n + 1); }
    }).catch(() => { if (active) setError('Reading progress is unavailable on this device.'); });
    return () => { active = false; };
  }, [key, user, unitId, topicId]);

  useEffect(() => {
    if (!key || !user || !revision) return;
    let active = true;
    const controller = new AbortController();
    const options = { user, signal: controller.signal };
    const params = { id: book.id, ...(offline ? { mode: 'offline' } : {}) };
    async function sync() {
      try {
        const local = await storage(key);
        let remote = await requestBooks('progress-get', { ...options, params });
        if (!local.synced) {
          const seed = {};
          if (local.saved && !('saved' in remote.progress)) seed.saved = true;
          if (local.last && !remote.progress.last) seed.last = local.last;
          for (const field of maps) {
            const missing = Object.entries(local[field] ?? {}).filter(([id]) => !Object.hasOwn(remote.progress[field] ?? {}, id));
            if (missing.length) seed[field] = Object.fromEntries(missing);
          }
          if (Object.keys(seed).length) {
            await storage(key, current => ({ ...current, pending: mergePatch(seed, current.pending ?? {}) }));
          }
        }
        for (let attempt = 0; attempt < 3; attempt++) {
          const current = await storage(key);
          const patch = pendingPatch(book, current.pending ?? {});
          if (!Object.keys(patch).length) break;
          try {
            remote = await requestBooks('progress-save', { ...options, body: { ...params, revision: remote.revision, patch } });
          } catch (error) {
            if (error.status === 422 && patch.highlights && error.message === 'Highlights do not match the current passage') {
              await storage(key, currentState => ({ ...currentState, pending: undoSent(currentState.pending ?? {}, { highlights: patch.highlights }) }));
              continue;
            }
            if (error.status !== 409 || attempt === 2) throw error;
            remote = await requestBooks('progress-get', { ...options, params });
            continue;
          }
          await storage(key, currentState => ({ ...currentState, synced: true, pending: undoSent(currentState.pending ?? {}, patch) }));
        }
        const updated = await storage(key, current => {
          const queued = current.pending ?? {};
          const valid = pendingPatch(book, queued, false);
          return { ...applyPatch({ ...initial, ...remote.progress }, valid), pending: valid, synced: true };
        });
        if (active) {
          setRecord({ key, value: updated });
          setSyncIssue('');
          if (Object.keys(pendingPatch(book, updated.pending)).length) refresh(n => n + 1);
        }
      } catch {
        if (active) setSyncIssue('Progress is saved on this device. Sync will retry when you reconnect or choose Retry sync.');
      }
    }
    const timer = setTimeout(sync, book.content.settings?.syncDelayMs ?? 650);
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [key, user, book, revision, offline]);

  useEffect(() => { setSyncIssue(''); }, [key]);

  useEffect(() => {
    const online = () => refresh(n => n + 1);
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, []);

  function write(change) {
    if (!key) return;
    storage(key, current => {
      const patch = change(current);
      if (!patch) return current;
      return { ...applyPatch(current, patch), ...(user ? { pending: mergePatch(current.pending ?? {}, patch) } : {}) };
    }).then(value => {
      setRecord(current => current?.key === key && current.value !== value ? { key, value } : current);
      if (user) refresh(n => n + 1);
    }).catch(() => setError('The change could not be saved on this device.'));
  }
  function toggle(field, itemId) {
    write(current => itemId ? { [field]: { [itemId]: current[field]?.[itemId] === true ? null : true } } :
      { [field]: !current[field] });
  }
  function saveNote(topic, text) {
    write(() => ({ notes: { [topic]: text.trim() ? text : null } }));
  }
  function saveHighlights(block, ranges) {
    write(() => ({ highlights: { [block]: ranges.length ? ranges : null } }));
  }
  function setQuestionBookmark(question, bookmarked) {
    write(() => ({ questionBookmarks: { [question]: Boolean(bookmarked) } }));
  }
  function saveAnchoredNote(block, anchor, note) {
    write(current => {
      const notes = [...(current.anchoredNotes?.[block] ?? [])];
      const index = notes.findIndex(item => item.start === anchor.start && item.end === anchor.end && item.quote === anchor.quote);
      if (note.trim()) {
        if (index < 0 && notes.length >= 24) {
          setError('This passage already has the maximum number of personal notes.');
          return null;
        }
        const next = { start: anchor.start, end: anchor.end, quote: anchor.quote, note };
        if (index >= 0) notes[index] = next; else notes.push(next);
      } else if (index >= 0) notes.splice(index, 1);
      return { anchoredNotes: { [block]: notes.length ? notes : null } };
    });
  }
  function visit(unit, topic) {
    write(current => current.last?.unitId === unit && current.last?.topicId === topic && current.viewed[topic] === true ? null :
      { last: { unitId: unit, topicId: topic }, viewed: { [topic]: true } });
  }
  function readTopic(topic, percent) {
    write(current => percent > (current.reading?.[topic] ?? 0) ?
      { reading: { [topic]: percent } } : null);
  }
  return { saveNote, saveHighlights, saveAnchoredNote, setQuestionBookmark, visit, readTopic, progress: record?.key === key && record.value ? record.value : initial, toggle,
    progressReady: record?.key === key, progressError: error || syncIssue, retrySync: syncIssue ? () => refresh(n => n + 1) : null };
}
