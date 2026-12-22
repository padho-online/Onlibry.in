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
      const decision = await evaluateAccess({
        resourceType,
        resourceId,
        isFreeResource: true
      });

      if (!live) return;

      const checked =
        decision.reason !== 'service_unavailable' &&
        decision.reason !== 'error';

      const expiresAt = decision.expiresAt ?? null;

      setGrant({
        uid,
        resourceType,
        resourceId,
        version,
        checked,
        expiresAt,
        checkedAt: Date.now(),
        adFree: checked && decision.adFree === true,
        activePlanIds: checked && Array.isArray(decision.activePlanIds) ? decision.activePlanIds : []
      });

      const remaining = expiresAt == null
        ? 300000
        : expiresAt - Date.now();

      timer = setTimeout(
        refresh,
        checked
          ? Math.max(1000, Math.min(300000, remaining))
          : 30000
      );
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

  const valid =
    grant?.expiresAt == null ||
    grant.expiresAt > (grant.checkedAt ?? 0);

  const adFree =
    !!uid && current && valid && grant.adFree === true;

  return {
    loading:
      loading ||
      !enabled ||
      (!!uid && (!current || !grant?.checked)),
    isSubscribed: adFree,
    activePlanIds: !!uid && current && valid ? (grant.activePlanIds || []) : []
  };
}
