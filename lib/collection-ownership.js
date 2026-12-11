import { individualFileOwnership } from './individual-settlement.js';

export async function resolveCollectionOwnership(
  store,
  uid,
  now = Date.now()
) {
  if (!uid) {
    return {
      owned: [],
      covered: [],
      unresolved: []
    };
  }

  const fresh = await individualFileOwnership(
    store,
    'commercialEntitlementGrants',
    uid,
    now
  );

  return {
    owned: fresh.owned,
    covered: fresh.covered,
    unresolved: []
  };
}