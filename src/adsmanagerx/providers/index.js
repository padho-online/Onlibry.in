import { registerProvider, getProvider, listProviders, providerFor } from '../core/providerRegistry.js';
import { googleAdapter } from './googleAdapter.js';
import { adsterraAdapter } from './adsterraAdapter.js';
import { personalAdAdapter } from './personalAdAdapter.js';

let registered = false;

export function ensureAdProviders() {
  if (registered) return;
  registered = true;
  registerProvider(googleAdapter);
  registerProvider(adsterraAdapter);
  registerProvider(personalAdAdapter);
}

export { getProvider, listProviders, providerFor };
