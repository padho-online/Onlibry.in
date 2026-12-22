const STORAGE_KEY = 'amx:v2:frequency';
const ROTATION_KEY = 'amx:v2:rotation';

function resolveStorage(storage) {
  if (storage) return storage;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) return window.sessionStorage;
  } catch {
    // Storage can be blocked by privacy settings; fall back to memory.
  }
  return memoryStorage();
}

const memory = new Map();
function memoryStorage() {
  return {
    getItem(key) { return memory.has(key) ? memory.get(key) : null; },
    setItem(key, value) { memory.set(key, String(value)); },
    removeItem(key) { memory.delete(key); }
  };
}

function readMap(storage, key) {
  try {
    const parsed = JSON.parse(storage.getItem(key) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Combines device-profile and placement/campaign caps by enforcing the strictest
 * value. For maxPerPage a lower non-zero cap is stricter; for minimum interval
 * and cooldown a higher value is stricter. Zero means unlimited.
 */
export function mergeFrequency(...frequencies) {
  const merged = { maxPerPage: 0, minIntervalSeconds: 0, cooldownMinutes: 0 };
  for (const frequency of frequencies) {
    if (!frequency || typeof frequency !== 'object') continue;
    for (const key of Object.keys(merged)) {
      if (!Number.isInteger(frequency[key]) || frequency[key] <= 0) continue;
      const value = frequency[key];
      if (merged[key] === 0) merged[key] = value;
      else if (key === 'maxPerPage') merged[key] = Math.min(merged[key], value);
      else merged[key] = Math.max(merged[key], value);
    }
  }
  return merged;
}

function writeMap(storage, key, value) {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota/security errors: frequency limiting must never break pages.
  }
}

/**
 * Session-scoped frequency capping. A `0` value means "unlimited" so legacy
 * behavior remains unchanged until an admin configures caps.
 */
export function createFrequencyEngine({ storage, now = () => Date.now(), pathname } = {}) {
  const store = resolveStorage(storage);
  const currentPath = () => pathname || (typeof window !== 'undefined' ? window.location.pathname : '/');

  function canServe(placement, frequency = {}) {
    const cap = {
      maxPerPage: Number.isInteger(frequency?.maxPerPage) ? frequency.maxPerPage : 0,
      minIntervalSeconds: Number.isInteger(frequency?.minIntervalSeconds) ? frequency.minIntervalSeconds : 0,
      cooldownMinutes: Number.isInteger(frequency?.cooldownMinutes) ? frequency.cooldownMinutes : 0
    };
    if (!cap.maxPerPage && !cap.minIntervalSeconds && !cap.cooldownMinutes) return true;
    const state = readMap(store, STORAGE_KEY);
    const record = state[placement];
    if (!record || typeof record !== 'object') return true;
    const current = now();
    const page = currentPath();
    if (cap.maxPerPage > 0 && record.path === page && Number(record.pageCount || 0) >= cap.maxPerPage) {
      return false;
    }
    const lastAt = Number(record.lastAt) || 0;
    if (cap.minIntervalSeconds > 0 && lastAt > 0 && record.path === page) {
      if (current - lastAt < cap.minIntervalSeconds * 1000) return false;
    }
    if (cap.cooldownMinutes > 0 && lastAt > 0 && current - lastAt < cap.cooldownMinutes * 60000) {
      return false;
    }
    return true;
  }

  function recordImpression(placement) {
    const state = readMap(store, STORAGE_KEY);
    const page = currentPath();
    const current = now();
    const previous = state[placement];
    const samePage = previous && previous.path === page;
    state[placement] = {
      lastAt: current,
      path: page,
      pageCount: samePage ? Number(previous.pageCount || 0) + 1 : 1
    };
    writeMap(store, STORAGE_KEY, state);
  }

  function nextRotation(key, length) {
    const count = Number.isInteger(length) && length > 0 ? length : 0;
    if (!count) return 0;
    const rotations = readMap(store, ROTATION_KEY);
    const current = Number.isInteger(rotations[key]) ? rotations[key] : 0;
    rotations[key] = (current + 1) % count;
    writeMap(store, ROTATION_KEY, rotations);
    return current % count;
  }

  function reset() {
    try { store.removeItem(STORAGE_KEY); store.removeItem(ROTATION_KEY); } catch { /* ignore */ }
  }

  return { canServe, recordImpression, nextRotation, reset };
}

export function resetMemoryFrequencyStorage() {
  memory.clear();
}
