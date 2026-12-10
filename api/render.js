import renderPage from '../lib/renderx-pages.js';

export default async function handler(req, res) {
  if (req.query?.engine === 'currentaffairsx') {
    const { default: renderCurrentAffairs } = await import('../lib/currentaffairs-public.js');
    return renderCurrentAffairs(req, res);
  }
  return renderPage(req, res, async () => {
    const { renderBlogOg } = await import('../lib/blog-og-image.js');
    return renderBlogOg(req, res);
  });
}
