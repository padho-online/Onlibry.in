import { useEffect, useState } from 'react';
import {
  evaluateAccess,
  useCommercialAccessVersion
} from '../../services/subscriptionService';

export function useHomepageAdAccess({
  user,
  loading,
  enabled,
  resourceType = 'ad_free',
  resourceId = '*'
}) {
  const version = useCommercialAccessVersion();
  const uid = user?.uid ?? null;
  const [grant, setGrant] = useState(null);

  useEffect(() => {
    if (!enabled || loading || !uid) return;

    let live = true;
    let timer;

    const refresh = async () => {
      const refreshedAt = Date.now();
      setGrant(previous => previous && { ...previous, checkedAt: refreshedAt });
      const decision = await evaluateAccess({
        resourceType,
        resourceId,
        isFreeResource: true
      });

      if (!live) return;

      const checked =
        decision.reason !== 'service_unavailable' &&
        decision.reason !== 'error';

      const adFreeExpiresAt = decision.adFreeExpiresAt ?? null;
      const activePlanIds = checked && Array.isArray(decision.activePlanIds) ? decision.activePlanIds : [];
      const activePlanExpiries = decision.activePlanExpiries ?? {};
      const checkedAt = Date.now();

      setGrant({
        uid,
        resourceType,
        resourceId,
        version,
        checked,
        adFreeExpiresAt,
        activePlanExpiries,
        checkedAt,
        adFree: checked && decision.adFree === true,
        activePlanIds
      });

      const nextExpiry = Math.min(adFreeExpiresAt ?? Infinity,
        ...activePlanIds.map(id => activePlanExpiries[id] ?? Infinity));
      const delay = nextExpiry > checkedAt ? Math.min(300000, nextExpiry - checkedAt) : 1000;

      timer = setTimeout(refresh, checked ? delay : 30000);
    };

    refresh();

    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [uid, loading, enabled, resourceType, resourceId, version]);

  const current =
    grant?.uid === uid &&
    grant?.resourceType === resourceType &&
    grant?.resourceId === resourceId &&
    grant?.version === version;

  const adFree =
    !!uid && current && grant.adFree === true &&
    (grant.adFreeExpiresAt === null || grant.adFreeExpiresAt > grant.checkedAt);

  return {
    loading:
      loading ||
      !enabled ||
      (!!uid && (!current || !grant?.checked)),
    isSubscribed: adFree,
    activePlanIds: !!uid && current ? grant.activePlanIds.filter(id =>
      grant.activePlanExpiries[id] == null || grant.activePlanExpiries[id] > grant.checkedAt
    ) : []
  };
}
