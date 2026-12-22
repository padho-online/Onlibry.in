import { createFrequencyEngine } from './frequencyEngine.js';
import { createAdLifecycleManager } from './lifecycleManager.js';

const registry = new Map();

export function registerProvider(adapter) {
  if (!adapter || typeof adapter.id !== 'string' || !adapter.id) throw Error('Provider requires an id');
  registry.set(adapter.id, adapter);
  return adapter;
}

export function getProvider(id) {
  return registry.get(id) || null;
}

export function listProviders() {
  return [...registry.values()];
}

export function providerFor(id) {
  return registry.get(id) || {
    id,
    isConfigured: () => false,
    async render() { return { filled: false, reason: 'provider_missing' }; }
  };
}

let sharedFrequency = null;
export function getSharedFrequencyEngine() {
  if (!sharedFrequency) sharedFrequency = createFrequencyEngine();
  return sharedFrequency;
}

export function resetSharedFrequencyEngine() {
  sharedFrequency = null;
}

export function createSlotLifecycle(options) {
  return createAdLifecycleManager({ ...options, providerFor: options.providerFor || providerFor });
}
