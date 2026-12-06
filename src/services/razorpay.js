// src/services/razorpay.js
// Razorpay checkout helpers.
//
// Order creation moved to the server: /api/payments (lib/payment-core.js).
// The browser must never send an amount and must never write purchase or
// subscription flags. Use createPaymentOrder()/verifyPayment() from
// src/services/paymentService.js instead of the removed helpers.

// The publishable key id is injected at build time from Vercel/`.env`. It is not
// a secret, but it is still kept out of source so test and live keys cannot be
// confused. The matching key secret never leaves the server.
const RAZORPAY_KEY_ID = import.meta.env.VITE_RAZORPAY_KEY_ID;

// Load Razorpay script
export const loadRazorpayScript = () => {
  return new Promise((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
};

export const getRazorpayScriptKey = () => RAZORPAY_KEY_ID;

// Log payment event to Google Sheets (backup only, never grants access)
export async function logPaymentEvent(eventData) {
  try {
    const SHEET_API_URL = import.meta.env.VITE_SHEET_API_URL;
    if (SHEET_API_URL) {
      await fetch(SHEET_API_URL, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'paymentLog', ...eventData })
      });
    }
    console.log('Payment event logged:', eventData.event);
  } catch (error) {
    console.error('Payment logging failed:', error);
  }
}
