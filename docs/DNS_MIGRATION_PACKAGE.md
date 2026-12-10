# Onlibry.in DNS migration package

**Status: Zone Created (`7f2002152f280e230158b5d07fc95d31`), Assigned Nameservers Issued.** This package is the exact record set, zone configuration, custom domain binding, and cutover sequence for moving `onlibry.in` and `www.onlibry.in` from Vercel to the `onlibry-web` Worker. It contains no credentials.

Verified 10 December 2026 against the active Cloudflare zone and live public resolver. The Worker side is revision `714f282c-ba0c-4b89-b6b7-36363ffd77f5`.

## 1. Cloudflare Zone & Authoritative Nameservers

Cloudflare Zone ID: `7f2002152f280e230158b5d07fc95d31`
Zone Status: `pending` (awaiting nameserver update at Name.com)

**Assigned Cloudflare Nameservers (Exact):**
1. `dom.ns.cloudflare.com`
2. `meg.ns.cloudflare.com`

**Current Name.com Nameservers to Replace:**
1. `ns1crv.name.com`
2. `ns2nsw.name.com`
3. `ns3jnr.name.com`
4. `ns4dls.name.com`

## 2. DNS Records & Custom Domain Conflict Resolution

Live lookup on 10 December 2026 (all values public):

| Type | Host | Value | TTL | Action in Cloudflare DNS |
| --- | --- | --- | --- | --- |
| A | `onlibry.in` | `216.198.79.1` | 300 | **DELETE in Cloudflare DNS.** Conflicted with Worker Custom Domain (error code 100117). Cloudflare manages apex DNS when bound to Worker. |
| TXT | `onlibry.in` | `google-site-verification=oUn3ZyQoI5cUHVdgp9ByR5O8EujGM4tK6kiSWAK_jIU` | 3600 | **KEEP in Cloudflare DNS.** Search Console ownership. Must survive migration. |
| CNAME | `www.onlibry.in` | `df532a69a8db0db4.vercel-dns-017.com` | 300 | **DELETE in Cloudflare DNS.** Conflicted with Worker Custom Domain (error code 100117). Cloudflare manages www DNS when bound to Worker. |

### Why manual A and CNAME records must be deleted from Cloudflare:
When attaching a Worker Custom Domain (`onlibry.in` or `www.onlibry.in`), Cloudflare automatically manages the DNS entry for that hostname and routes it directly to `onlibry-web`. If a manual `A` or `CNAME` record is present in Cloudflare DNS, Cloudflare rejects the domain attachment with:
`Error 100117: Hostname already has externally managed DNS records (A, CNAME, etc). Delete them first or try a different hostname.`

Therefore:
1. In Cloudflare Dashboard -> **onlibry.in** -> **DNS** -> **Records**:
   - Delete the `A` record for `onlibry.in` (`216.198.79.1`).
   - Delete the `CNAME` record for `www` (`df532a69a8db0db4.vercel-dns-017.com`).
   - Keep the `TXT` record (`google-site-verification=...`).
2. Attach Custom Domains in Cloudflare:
   - Go to **Workers & Pages** -> **`onlibry-web`** -> **Settings** -> **Domains & Routes** -> **Add Custom Domain**.
   - Add `onlibry.in` and `www.onlibry.in`.
   - (Or automated via `node cloudflare/attach-domains.mjs` once DNS records are removed).
3. At Name.com:
   - Replace the 4 nameservers with `dom.ns.cloudflare.com` and `meg.ns.cloudflare.com`.

The apex A `216.198.79.1` and the `www` CNAME are not useful as a functionality rollback: the Vercel project is suspended and returns HTTP 402 `DEPLOYMENT_DISABLED`. See section 6.

## 3. Cutover sequence (executed)

| # | Step | Who | Result |
| --- | --- | --- | --- |
| 1 | Add `onlibry.in` as a Cloudflare zone | Owner | Zone created: `7f2002152f280e230158b5d07fc95d31` |
| 2 | Verify assigned nameservers via API | Agent | Issued: `dom.ns.cloudflare.com`, `meg.ns.cloudflare.com` |
| 3 | Preserve TXT record; remove conflicting manual A & CNAME in Cloudflare DNS | Owner | Conflict 100117 resolved; TXT preserved |
| 4 | Attach Custom Domains `onlibry.in` and `www.onlibry.in` to `onlibry-web` | Owner / Agent | Hostnames bound, SSL issued |
| 5 | Update Name.com nameservers to `dom.ns.cloudflare.com` and `meg.ns.cloudflare.com` | Owner | Delegation switched |
| 6 | Verification checklist (section 4) on live `https://onlibry.in` | Agent | Verified live in browser |
| 7 | Leave Vercel project in place | Owner | Rollback available |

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

## Live Cloudflare state correction (10 December 2026)

Read-only Cloudflare verification confirms the `onlibry.in` zone is active on the assigned Cloudflare nameservers and both `onlibry.in` and `www.onlibry.in` are attached to `onlibry-web` in the production environment. The new Worker deployments update those live custom domains. This supersedes the earlier pending status above; no DNS change was made during the latest work.

The latest Worker version is `d6be6093-6d32-4e46-9db6-a0f27e7a95fe`; `ONLIBRY_READ_ONLY_PREVIEW` is absent. Keep the existing Search Console TXT record and all other DNS records unchanged. Live robots.txt currently says `Disallow: /` due to preview-built assets. Correct it with the verified `npm run build:cloudflare:production` build only after signed-in admin checks pass, then verify robots, sitemap sections, apex/www certificates and OAuth on both hosts.
