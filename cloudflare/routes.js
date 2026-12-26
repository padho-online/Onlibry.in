const spaRoutes = [
  '/login', '/user-manual', '/subscriptionx', '/my-subscriptions', '/saved-files', '/saved-collections',
  '/mock-test-results', '/quiz-results', '/viewer', '/admin',
  '/admin/pdf-branding', '/admin/filecollectionsx', '/admin/upload', '/admin/files',
  '/admin/home', '/admin/users', '/admin/algorithmx', '/admin/user-activity', '/admin/seo',
  '/admin/currentaffairsx', '/admin/recruitfetchx', '/admin/bloggerx', '/admin/adsmanagerx', '/admin/instagram',
  '/admin/examenginex', '/admin/examenginex/bulk', '/admin/subscriptionx', '/admin/notice-feedback', '/admin/user-manual',
];

export const spaRewrites = [
  ...spaRoutes, '/books', '/books/:bookSlug', '/books/:bookSlug/read',
  '/books/:bookSlug/read/:unitId', '/books/:bookSlug/read/:unitId/:topicId',
  '/books/:bookSlug/read/:unitId/:topicId/:questionId',
  '/admin/books', '/admin/books/create', '/admin/books/bulk', '/admin/books/:bookId/edit', '/search', '/files/collections/:slug', '/files/search', '/files/search/*',
  '/mock-test/:examName', '/quiz/:quizName', '/notification/:id', '/info/:tab', '/viewer/:fileId',
  '/blog/dashboard', '/blog/create', '/blog/edit/:id',
];

const spaRouteMatchers = spaRewrites.map(route => new RegExp(`^${route.split('/').map(segment => {
  if (segment.startsWith(':')) return '[^/]+';
  if (segment === '*') return '.*';
  return segment.replace(/[.*+?^${}()|[\\]\\]/g, '\\$&');
}).join('/')}\\/?$`));

export function isSpaRoute(path) {
  return spaRouteMatchers.some(route => route.test(path));
}

export const noIndex = [
  '/admin', '/admin/*', '/blog/dashboard', '/blog/create', '/blog/edit/*', '/login',
  '/saved-files', '/viewer', '/viewer/*', '/mock-test/*', '/mock-test-results', '/quiz/*',
  '/quiz-results', '/search', '/books/offline/*', '/renderx-template.html', '/api', '/api/*',
];

export const engines = {
  '/api/examenginex': 'examenginex',
  '/api/exam-engine': 'examenginex-public',
  '/api/currentaffairsx': 'currentaffairsx',
  '/api/payments': 'payments',
  '/api/subscriptionx': 'subscriptionx',
  '/api/loggerx': 'loggerx',
  '/api/adsmanagerx': 'adsmanagerx',
  '/api/recruitfetchx': 'recruitfetchx',
};

export const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-XSS-Protection': '1; mode=block',
};

// Staging keeps browser API traffic off the production Onlibry hosts so a
// preview cannot read or write production data, but it must reach the Firebase
// project's own endpoints so authenticated staging verification can run.
// Advertising and analytics stay blocked on staging so previews never pollute
// production measurements.
export const stagingConnectSrc = [
  "'self'",
  'https://identitytoolkit.googleapis.com',
  'https://securetoken.googleapis.com',
  'https://www.googleapis.com',
  'https://firestore.googleapis.com',
  'https://firebasestorage.googleapis.com',
  'https://storage.googleapis.com',
  'https://edulibrary-9e42b.firebaseapp.com',
  'https://edulibrary-9e42b.web.app',
  // The browser calls the catalog and blog Workers directly, exactly as it did
  // on Vercel. They allow cross-origin reads, so staging only needs the CSP
  // entry to show the same content the production site will show.
  'https://onlibry-main-api.mdhabibul12212141.workers.dev',
  'https://onlibry-blog-api.mdhabibul12212141.workers.dev',
  'https://onlibry.mdhabibul12212141.workers.dev',
  'https://onlibry-subscriptionx.mdhabibul12212141.workers.dev',
  'https://onlibry-schedulerx.mdhabibul12212141.workers.dev',
  'https://examenginex.mdhabibul12212141.workers.dev',
  'https://res.cloudinary.com',
  'https://checkout.razorpay.com',
  'https://api.razorpay.com',
].join(' ');
