import { notifyCommercialAccessChanged } from './subscriptionService';
// src/services/paymentService.js
// Server-authoritative payment flow. The browser never decides the price and never
// writes premium flags: /api/payments creates the Razorpay order and, after the
// gateway signature + amount are verified server-side, grants entitlements in Firestore.

import { auth } from '../config/firebase';

async function callPaymentApi(payload) {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error('Please sign in to continue');

  const token = await currentUser.getIdToken();
  const response = await fetch('/api/payments', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(payload)
  });

  let data;
  try {
    data = await response.json();
  } catch {
    data = {};
  }

  if (!response.ok || data.success === false) {
    throw new Error(data.error || `Payment request failed (${response.status})`);
  }
  if (payload.action === 'verify' || payload.action === 'reconcile') notifyCommercialAccessChanged();
  return data;
}

/**
 * Create a server-priced Razorpay order.
 * @param {{kind: 'subscription', planId: string} | {kind: 'items', items: Array<{id: string, type: string}>}} options
 */
export function createPaymentOrder(options) {
  return callPaymentApi({ action: 'create-order', ...options });
}

/**
 * Verify the checkout response and grant entitlements.
 * @param {{orderId: string, paymentId: string, signature: string}} options
 */
export function verifyPayment(options) {
  return callPaymentApi({ action: 'verify', ...options });
}

/**
 * Recover a paid order when the browser lost the checkout response (no signature needed:
 * the server re-reads the payment from Razorpay and re-checks order, amount and currency).
 * @param {{orderId: string, paymentId: string}} options
 */
export function reconcilePayment(options) {
  return callPaymentApi({ action: 'reconcile', ...options });
}
