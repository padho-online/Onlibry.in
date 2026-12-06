// api/create-order.js
// DEPRECATED: browser-supplied amounts are no longer accepted.
//
// Orders are created by POST /api/payments { action: 'create-order' }
// (lib/payment-core.js), which authenticates the Firebase user, resolves the
// price from Firestore/D1 on the server, verifies the Razorpay signature and
// amount after checkout and only then grants entitlements.

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  return res.status(410).json({
    success: false,
    error: 'This endpoint is retired. Use /api/payments.'
  });
}
