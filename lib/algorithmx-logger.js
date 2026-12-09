import { createHash } from 'node:crypto';

// Server-only LoggerX signals emitted after durable purchase or exam submission.
export async function logVerifiedLearning({uid,receipt,type,ids,score,title}) {
  const gateway=process.env.SUBSCRIPTION_GATEWAY_SECRET || process.env.EXAM_GATEWAY_SECRET;
  if (!gateway || !uid || !ids?.length || !receipt) return;
  try {
    const url=new URL(process.env.SUBSCRIPTION_WORKER_URL || 'https://onlibry-subscriptionx.mdhabibul12212141.workers.dev');
    url.searchParams.set('action','internal_algorithm_verified_activity');
    const key=createHash('sha256').update(String(receipt)).digest('hex');
    await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+gateway,'Content-Type':'application/json','X-User-Id':uid},
      body:JSON.stringify({receipt:key,ids,type,score,title}),signal:AbortSignal.timeout(1200),redirect:'error'});
  } catch { /* Transaction and submission success are independent of analytics. */ }
}
