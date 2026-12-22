// Single centralized Adsterra delivery-script lease manager. Concurrent
// mounts of the same unit are blocked unless the unit is explicitly verified
// as safe to reuse, preventing duplicate script injection and container-ID
// collisions across placements/SPA transitions.

const activeLeases = new Map();

export function claimAdsterraUnit(unitId, { allowMultiple = false } = {}) {
  const id = typeof unitId === 'string' ? unitId.trim() : '';
  if (!id) return false;
  const existing = activeLeases.get(id);
  if (existing) {
    if (allowMultiple !== true) return false;
    existing.count += 1;
    return true;
  }
  activeLeases.set(id, { count: 1, allowMultiple: allowMultiple === true });
  return true;
}

export function releaseAdsterraUnit(unitId) {
  const id = typeof unitId === 'string' ? unitId.trim() : '';
  if (!id) return;
  const existing = activeLeases.get(id);
  if (!existing) return;
  existing.count -= 1;
  if (existing.count <= 0) activeLeases.delete(id);
}

export function isAdsterraUnitClaimed(unitId) {
  return activeLeases.has(String(unitId || '').trim());
}

export function resetAdsterraLoaderForTests() {
  activeLeases.clear();
}

/** Creates the delivery script element with only normalized registry fields. */
export function createAdsterraScriptElement(unit, unitId, documentRef = document) {
  const script = documentRef.createElement('script');
  const attributes = unit?.scriptConfig?.attributes || {};
  for (const [name, value] of Object.entries(attributes)) {
    if (name === 'async') {
      script.async = value === true;
    } else if (value !== undefined && value !== null) {
      script.setAttribute(name, String(value));
    }
  }
  script.setAttribute('data-amx-adsterra-unit', String(unitId || unit?.id || ''));
  script.src = unit.scriptUrl;
  return script;
}
