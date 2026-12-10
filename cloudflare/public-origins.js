// Public read origins for server-rendered pages, sitemaps and OG metadata.
//
// The migration preview originally pointed these at synthetic fixtures so a
// preview could never read production content. That made every previewed blog
// and Current Affairs page look empty, and it would have shipped the literal
// "Migration fixture" records to the production site. The real origins are the
// public sibling Workers: `upstreams.js` routes those `workers.dev` hosts
// through service bindings inside the Worker, so no request leaves Cloudflare.
//
// Fixtures stay available for tests and isolated previews by setting
// ONLIBRY_SEO_FIXTURES=true.
import {
  blogOrigin as fixtureBlogOrigin,
  currentAffairsOrigin as fixtureCurrentAffairsOrigin,
  fetchPublicFixture,
} from './seo-fixtures.js';

export const realBlogOrigin = 'https://onlibry-blog-api.mdhabibul12212141.workers.dev';
export const realCatalogOrigin = 'https://onlibry-main-api.mdhabibul12212141.workers.dev';

export function publicOrigins(env = {}) {
  if (env.ONLIBRY_SEO_FIXTURES === 'true') {
    return {
      blogOrigin: fixtureBlogOrigin,
      currentAffairsOrigin: fixtureCurrentAffairsOrigin,
      catalogOrigin: realCatalogOrigin,
      fetchPublic: fetchPublicFixture,
      fixtures: true,
    };
  }
  const blogOrigin = env.VITE_BLOG_API_URL || realBlogOrigin;
  return {
    // Current Affairs is served by the same blog Worker (`/public`), so the
    // explicit CAX origin wins only when it is configured separately.
    blogOrigin,
    currentAffairsOrigin: env.CAX_WORKER_URL || blogOrigin,
    catalogOrigin: env.VITE_D1_API_URL || realCatalogOrigin,
    fetchPublic: fetch,
    fixtures: false,
  };
}
