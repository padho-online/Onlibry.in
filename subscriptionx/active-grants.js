export function activeSubscription(alias, now) {
  return `${alias}.status IN ('active','trial','expiring_soon')
    AND ${alias}.starts_at<=${now}
    AND (${alias}.expires_at>${now} OR (${alias}.expires_at IS NULL AND ${alias}.is_lifetime=1))`;
}

// Bind user ID, commercial generation and the current time, in that order.
export function activeGrants(table) {
  // Explanations predate source_type and some have no order_id. Plan grants
  // still reference the subscription through source_id.
  const explanations = table === 'sub_explanation_permissions';
  return `SELECT g.*, CASE
      WHEN s.expires_at IS NULL THEN g.expires_at
      WHEN g.expires_at IS NULL THEN s.expires_at
      ELSE MIN(g.expires_at,s.expires_at)
    END AS access_expires_at
    FROM ${table} g
    JOIN (SELECT ? AS uid, ? AS generation, ? AS now) request
      ON g.user_id=request.uid AND g.generation=request.generation
    LEFT JOIN sub_subscriptions s ON s.id=g.source_id AND s.user_id=g.user_id AND s.generation=g.generation
      ${explanations ? '' : "AND g.source_type='subscription'"}
    WHERE g.status='active' AND g.starts_at<=request.now
      AND (g.expires_at IS NULL OR g.expires_at>request.now)
      AND ((${explanations ? 's.id IS NULL' : "g.source_type<>'subscription'"}) OR (${activeSubscription('s', 'request.now')}))`;
}
