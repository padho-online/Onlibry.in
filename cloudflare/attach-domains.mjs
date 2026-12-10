// Script to attach custom domains onlibry.in and www.onlibry.in to onlibry-web
import { accountToken } from './cloudflare/worker-secret.mjs';

const account = 'a0e2edd139e0eeab58b621aaf7d60c3b';
const zoneId = '7f2002152f280e230158b5d07fc95d31';
const token = accountToken();

export async function attachDomain(hostname) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/workers/domains/records`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      hostname,
      service: 'onlibry-web',
      zone_id: zoneId
    })
  });
  const data = await res.json();
  return { status: res.status, data };
}

for (const host of ['onlibry.in', 'www.onlibry.in']) {
  const result = await attachDomain(host);
  console.log(host, '-> status:', result.status, JSON.stringify(result.data));
}
