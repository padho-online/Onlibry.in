// Shared file-delivery credential helpers.
//
// The caller credential is rotated in place. Both the existing binding and the
// overlap binding are accepted for metadata requests and PDF grants until the
// previous value is retired by a separate approval. See
// docs/CLOUDFLARE_MIGRATION.md#gateway-credential-recovery-and-rotation-plan.
export function deliverySecrets(env) {
  const primary = env.FILE_DELIVERY_SECRET;
  const overlap = env.FILE_DELIVERY_SECRET_NEXT;
  return [
    ...(typeof primary === 'string' && primary ? [primary] : []),
    ...(typeof overlap === 'string' && overlap.length >= 32 ? [overlap] : []),
  ];
}

export function authorized(authHeader, secrets) {
  const value = String(authHeader || '');
  let matched = false;
  for (const secret of secrets) {
    const expected = 'Bearer ' + secret;
    if (value.length !== expected.length) continue;
    let diff = 0;
    for (let i = 0; i < expected.length; i += 1) diff |= value.charCodeAt(i) ^ expected.charCodeAt(i);
    if (diff === 0) matched = true;
  }
  return matched;
}
