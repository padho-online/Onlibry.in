// The migration preview uses synthetic public feeds. None of these reads go to D1.
export const blogOrigin = 'https://blog.migration.test';
export const currentAffairsOrigin = 'https://current-affairs.migration.test';
const slug = 'migration-fixture';
const image = 'https://static.pib.gov.in/migration-fixture.jpg';
const blogPost = { slug, title: 'Migration fixture blog', excerpt: 'Synthetic blog excerpt.', images: [image] };
const currentAffair = {
  id: '1', slug, title: 'Migration fixture current affairs', description: 'Synthetic public article.',
  body: '## Public fixture\nSynthetic article body.', category: 'Economy', published: '2026-12-09 12:00:00', images: [image],
};

export async function fetchPublicFixture(input) {
  const url = new URL(input);
  if (url.origin === blogOrigin) {
    if (url.pathname === '/api/sitemap') return Response.json({ success: true, posts: [blogPost] });
    if (url.pathname === '/api/post/' + slug) return Response.json({ success: true, post: blogPost });
    return Response.json(null, { status: 404 });
  }
  if (url.origin === currentAffairsOrigin) {
    const article = url.searchParams.get('slug');
    if (!article) return Response.json([currentAffair]);
    return article === slug ? Response.json(currentAffair) : Response.json(null, { status: 404 });
  }
  switch (url.pathname) {
    case '/api/files':
      return Response.json({ success: true, pagination: { totalPages: 1 }, files: [
        { id: slug, name: 'Migration fixture file', category: 'Economy', status: 'active', show_on_website: 1, is_premium: 0 },
        { id: 'hidden-paid-fixture', name: 'Paid synthetic file', status: 'active', show_on_website: 1, is_premium: 1 },
      ] });
    case '/api/mock-tests':
      return Response.json({ success: true, tests: [{ id: slug, name: 'Migration fixture mock', category: 'Economy', is_active: 1, is_free: 1 }] });
    case '/api/quizzes':
      return Response.json({ success: true, quizzes: [{ id: slug, name: 'Migration fixture quiz', is_active: 1, is_free: 1 }] });
    case '/api/collections':
      return Response.json({ collections: [{ slug }] });
    default:
      return Response.json(null, { status: 404 });
  }
}
