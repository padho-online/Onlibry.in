import { processRazorpayWebhook, readWebhookBody } from '../lib/razorpay-webhook.js';

export const config = { api: { bodyParser: false } };

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    return await processRazorpayWebhook({
      body: await readWebhookBody(req),
      signature: req.headers['x-razorpay-signature'],
      secret: process.env.RAZORPAY_WEBHOOK_SECRET,
      async settle(payment) {
        const { settleOrderPayment } = await import('../lib/payment-core.js');
        return settleOrderPayment(payment);
      },
    }, res);
  } catch {
    return res.status(500).json({ error: 'Internal server error' });
  }
}
