import { individualFileOwnership } from './individual-settlement.js';
import { historicalFileCandidates } from './legacy-commercial-access.js';

export async function resolveCollectionOwnership(store, uid, now = Date.now()) {
  if (!uid) return {owned:[],covered:[],unresolved:[]};
  const [fresh,historical] = await Promise.all([
    individualFileOwnership(store,'commercialEntitlementGrants',uid,now),
    historicalFileCandidates(store,uid)
  ]);
  const owned = new Set(fresh.owned);
  return {
    owned:[...owned],
    covered:fresh.covered.filter(id => !owned.has(id)),
    unresolved:historical.filter(id => !owned.has(id))
  };
}
