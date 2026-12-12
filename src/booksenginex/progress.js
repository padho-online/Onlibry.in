import { useEffect, useState } from 'react';

const initial = Object.freeze({ viewed: {}, completed: {}, bookmarks: {}, difficult: {}, notes: {}, last: null, saved: false });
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

export function useBookProgress(owner, bookId, unitId, topicId) {
  const [record, setRecord] = useState(null);
  const [error, setError] = useState('');
  const key = bookId && owner ? JSON.stringify([owner, bookId]) : null;
  useEffect(() => {
    if (!key) return;
    let active = true;
    setError('');
    storage(key, topicId ? current => {
      if (current.last?.topicId === topicId && current.last?.unitId === unitId && current.viewed[topicId] === true) return current;
      return { ...current, last: { unitId, topicId }, viewed: { ...current.viewed, [topicId]: true } };
    } : null).then(value => {
      if (active) setRecord({ key, value });
    }).catch(() => { if (active) setError('Reading progress is unavailable on this device.'); });
    return () => { active = false; };
  }, [key, unitId, topicId]);

  function write(update) {
    if (!key) return;
    storage(key, update).then(value => setRecord(current => current?.key === key ? { key, value } : current))
      .catch(() => setError('The change could not be saved on this device.'));
  }
  function toggle(field, itemId) {
    write(current => {
      if (!itemId) return { ...current, [field]: !current[field] };
      const items = { ...current[field] };
      if (items[itemId] === true) delete items[itemId];
      else items[itemId] = true;
      return { ...current, [field]: items };
    });
  }
  function saveNote(topic, text) {
    write(current => {
      const notes = { ...current.notes };
      if (text.trim()) notes[topic] = text;
      else delete notes[topic];
      return { ...current, notes };
    });
  }
  return { saveNote, progress: record?.key === key && record.value ? record.value : initial, toggle, progressReady: record?.key === key, progressError: error };
}
