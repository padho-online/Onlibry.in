// api/razorpay-webhook.js
// Razorpay webhook safety net. It never trusts the payload for pricing: the
// payment is re-read from the Razorpay API and matched against the stored
// payment intent before any entitlement is written.

import crypto from 'node:crypto';

export const config = {
  api: {
    bodyParser: false,
  },
};

function secureEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    let body = '';
    await new Promise((resolve) => {
      req.on('data', (chunk) => {
        body += chunk.toString();
      });
      req.on('end', () => resolve());
    });

    const signature = req.headers['x-razorpay-signature'];
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;

    if (!secret || !signature) {
      res.status(400).json({ error: 'Invalid signature' });
      return;
    }

    const expectedSignature = crypto
      .createHmac('sha256', secret)
      .update(body)
      .digest('hex');

    if (!secureEqual(expectedSignature, signature)) {
      console.error('Invalid webhook signature');
      res.status(400).json({ error: 'Invalid signature' });
      return;
    }

    const payload = JSON.parse(body);
    const event = payload.event;

    if (event === 'payment.captured') {
      const payment = payload.payload?.payment?.entity || {};
      if (payment.order_id && payment.id) {
        const { settleOrderPayment } = await import('../lib/payment-core.js');
        const settlement = await settleOrderPayment({
          orderId: payment.order_id,
          paymentId: payment.id
        });
        console.log('Webhook settlement:', payment.order_id, settlement);
      }
    } else if (event === 'payment.failed') {
      console.log('Payment failed:', payload.payload?.payment?.entity?.id || 'unknown');
    }

    res.status(200).json({ status: 'success' });
  } catch (error) {
    console.error('Webhook error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
}
