# Onlibry.in DNS migration package

**Status: prepared, not applied.** Production DNS is not authorized to change. This package is the exact record set, zone-import file and cutover/rollback sequence for moving `onlibry.in` and `www.onlibry.in` from Vercel to the `onlibry-web` Worker. It contains no credentials.

Prepared 10 December 2026 against the live public resolver and the existing Name.com delegation. The Worker side is revision `83450689-bf70-4c8a-a9af-6083dd64f2ab`.

## 1. Authoritative record inventory

Live lookup on 10 December 2026 (all values public):

| Type | Host | Value | TTL | Notes |
| --- | --- | --- | --- | --- |
| A | `onlibry.in` | `216.198.79.1` | 300 | Vercel anycast. Replaced by the Worker Custom Domain. |
| TXT | `onlibry.in` | `google-site-verification=oUn3ZyQoI5cUHVdgp9ByR5O8EujGM4tK6kiSWAK_jIU` | 3600 | Search Console ownership. **Must survive the migration.** |
| CNAME | `www.onlibry.in` | `df532a69a8db0db4.vercel-dns-017.com` | 300 | Vercel. Replaced by the Worker Custom Domain. |

Delegation: `ns1crv.name.com`, `ns2nsw.name.com`, `ns3jnr.name.com`, `ns4dls.name.com` (Name.com).

Email and policy records: there is **no MX record**, and no SPF, DKIM or DMARC TXT record exists under `onlibry.in` or `_dmarc.onlibry.in`. Mail is not hosted on this domain today, so there is nothing to preserve beyond the verification TXT. If an email service is added before cutover, extend the staged zone with its MX/SPF/DKIM/DMARC records first and re-run the comparison in section 3.

DNSSEC: the public resolver returned no DS record for the delegation. Confirm this with the Name.com dashboard before changing nameservers, because DS records must be removed or replaced in step with the delegation.

## 2. Staged zone import (BIND format)

Create the zone in the Cloudflare account (`a0e2edd139e0eeab58b621aaf7d60c3b`). The apex and `www` records below are the pre-cutover snapshot; Cloudflare assigns its own nameserver pair when the zone is created, and that pair is what gets entered at Name.com.

```zone
; onlibry.in — staged import snapshot (2026-12-10)
$TTL 300
@       IN  A      216.198.79.1
@       IN  TXT    "google-site-verification=oUn3ZyQoI5cUHVdgp9ByR5O8EujGM4tK6kiSWAK_jIU"
www     IN  CNAME  df532a69a8db0db4.vercel-dns-017.com.
```

Do not import the two Vercel application records as the final state. Workers Custom Domains attach the hostname to the Worker and Cloudflare manages the corresponding DNS record itself; a pre-existing proxied A/CNAME for the same name conflicts. Import order:

1. Import the TXT record now; it is inert and keeps verification stable across the switch.
2. Keep the apex A and `www` CNAME only as the rollback values in section 6.
3. After the zone is active, add **Custom Domains** `onlibry.in` and `www.onlibry.in` to `onlibry-web`. Cloudflare creates the required records and certificates.

The apex A `216.198.79.1` and the `www` CNAME are not useful as a functionality rollback: the Vercel project is suspended and returns HTTP 402 `DEPLOYMENT_DISABLED`. See section 6.

## 3. Cutover sequence (needs explicit approval)

| # | Step | Who | Result |
| --- | --- | --- | --- |
| 1 | Add `onlibry.in` as a Cloudflare zone (Free plan is sufficient) and record the assigned nameserver pair | Owner (dashboard; the current API token has no zone scope) | Zone pending activation, nameservers issued |
| 2 | Import the TXT record; compare the staged zone against section 1 and confirm no record is dropped | Operator | Parity checked |
| 3 | `ONLIBRY_BUILD_TARGET=production npm run build:cloudflare`, then deploy `wrangler.jsonc` | Operator | Production `robots.txt` (`Allow: /`) and production assets |
| 4 | Add Custom Domains `onlibry.in` and `www.onlibry.in` to `onlibry-web`; wait for both certificates to show **Active** | Owner + operator | Hostnames bound, SSL issued |
| 5 | Change the Name.com nameservers to the Cloudflare pair and remove any stale DS record | Owner | Delegation switched, TTL 300 |
| 6 | Run the verification checklist (section 4) on the real hostnames | Operator | Evidence for sign-off |
| 7 | Leave the Vercel project and its records in place until the observation window closes | Owner | Rollback available |

Nothing in step 5 is reversible instantly at the resolver level: the TTL is 300 seconds, but delegation propagation and certificate issuance still take minutes to hours.

## 4. Verification checklist

Production responses must stop being staging responses. The Worker treats any hostname other than `onlibry.in` / `www.onlibry.in` as staging, so on the real hostnames it must not send `X-Robots-Tag: noindex` and must serve the production `robots.txt`.

| Check | Expected |
| --- | --- |
| `https://onlibry.in/` and `https://www.onlibry.in/` | 200, valid certificate, canonical `https://onlibry.in` |
| `GET /robots.txt` | `Allow: /`, `Disallow: /api/`, `Disallow: /files/search/`, sitemap line |
| Response headers | No `X-Robots-Tag: noindex` on either hostname |
| `GET /sitemap.xml` and the seven section sitemaps | 200 XML |
| `GET /api/exam-updates` and `?feed=recruit` | 200 with real records |
| `GET /api/subscriptionx?action=plans` | 200 (production reads are no longer refused) |
| Anonymous admin APIs | 401/403, never data |
| Firebase Auth sign-in | Google popup completes on `onlibry.in` (the project must list both hostnames as authorized domains) |
| `POST /api/razorpay-webhook` with a bad signature | rejected, no settlement |
| Signed scheduler callback | 401 without the secret, 200 with it, and no unintended publish |
| Existing email/verification TXT | unchanged |
| `www` vs apex | one canonical host; add a redirect only after comparing the baseline behaviour |

## 5. SSL notes

- Both Custom Domains need their own certificate. Universal SSL covers `onlibry.in` and `*.onlibry.in`; the `www` hostname is covered by the wildcard or an explicit certificate.
- Do not enable **Always Use HTTPS**, HSTS or a `www` redirect until the certificate for both hostnames is Active and the verification checklist passes on plain HTTPS.
- The Worker redirects nothing itself today; `www` behaviour must be decided explicitly rather than left to the registrar.
- Vercel's certificate and `vercel-dns-017.com` records become irrelevant once delegation moves; keep them documented only as rollback history.

## 6. Rollback

There are two independent things to roll back:

1. **Application code.** `wrangler deployments list` for `onlibry-web` keeps every revision; redeploy the last known-good version (`83450689-bf70-4c8a-a9af-6083dd64f2ab` is the current verified preview) if a production-only defect appears.
2. **DNS.** Restore the Name.com delegation and the three original records from section 1 (`A 216.198.79.1`, the verification TXT, `CNAME www → df532a69a8db0db4.vercel-dns-017.com`). This returns traffic to Vercel's edge.

DNS rollback alone is **not** a functional rollback right now: the Vercel project is suspended and its domain and deployment URLs return HTTP 402 `DEPLOYMENT_DISABLED`. A DNS revert would restore DNS but not service. Realistic options are therefore:

- keep the Worker revision rollback as the primary recovery path, and
- treat "Vercel restored by the provider" as the prerequisite for any DNS-level rollback.

Do not delete the Vercel project or its DNS records before the observation window closes.

## 7. Open items before approval

- Cloudflare zone creation and nameserver assignment (owner dashboard action; no zone-scoped API token exists).
- Confirmation that no DS/DNSSEC record is present at Name.com.
- Authorized-domain entries for `onlibry.in` and `www.onlibry.in` in Firebase Auth (the staging hostname is already authorized).
- The remaining release gates in the [migration report](CLOUDFLARE_MIGRATION.md#remaining-gates): Workers Builds authorization, signed-in admin/payment verification and the measured mixed render day.
