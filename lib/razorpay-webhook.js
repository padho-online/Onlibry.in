import { createHmac, timingSafeEqual } from 'node:crypto';

export const MAX_WEBHOOK_BYTES = 1024 * 1024;

export async function readWebhookBody(chunks) {
  const buffers = [];
  let length = 0;
  for await (const chunk of chunks || []) {
    const bytes = Buffer.from(chunk);
    length += bytes.length;
    if (length > MAX_WEBHOOK_BYTES) return null;
    buffers.push(bytes);
  }
  return Buffer.concat(buffers);
}

export async function processRazorpayWebhook({ body, signature, secret, settle }, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (body === null) return res.status(413).json({ error: 'Request too large' });
  if (!secret || typeof signature !== 'string' || !/^[a-f0-9]{64}$/.test(signature)) {
    return res.status(400).json({ error: 'Invalid signature' });
  }
  const expected = createHmac('sha256', secret).update(body).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) {
    return res.status(400).json({ error: 'Invalid signature' });
  }

  let payload;
  try {
    payload = JSON.parse(body.toString('utf8'));
  } catch {
    return res.status(400).json({ error: 'Invalid payload' });
  }
  if (!payload || typeof payload.event !== 'string') return res.status(400).json({ error: 'Invalid payload' });
  const payment = payload.payload?.payment?.entity;
  if (payload.event === 'payment.captured' && typeof payment?.order_id === 'string' && typeof payment?.id === 'string') {
    if (!settle) return res.status(503).json({ error: 'Settlement unavailable' });
    try {
      await settle({ orderId: payment.order_id, paymentId: payment.id });
    } catch {
      return res.status(500).json({ error: 'Internal server error' });
    }
  }
  return res.status(200).json({ status: 'success' });
}
