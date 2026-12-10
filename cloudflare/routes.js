const spaRoutes = [
  '/login', '/subscriptionx', '/my-subscriptions', '/saved-files', '/saved-collections',
  '/mock-test-results', '/quiz-results', '/viewer', '/admin',
  '/admin/pdf-branding', '/admin/filecollectionsx', '/admin/upload', '/admin/files',
  '/admin/home', '/admin/users', '/admin/algorithmx', '/admin/user-activity', '/admin/seo',
  '/admin/currentaffairsx', '/admin/recruitfetchx', '/admin/adsmanagerx', '/admin/instagram',
  '/admin/examenginex', '/admin/subscriptionx', '/admin/notice-feedback', '/admin/user-manual',
];

export const spaRewrites = [
  ...spaRoutes, '/files/collections/:slug', '/files/search', '/files/search/*',
  '/mock-test/:examName', '/quiz/:quizName', '/notification/:id', '/info/:tab', '/viewer/:fileId',
  '/blog/dashboard', '/blog/create', '/blog/edit/:id',
];

export const noIndex = [
  '/admin', '/admin/*', '/blog/dashboard', '/blog/create', '/blog/edit/*', '/login',
  '/saved-files', '/viewer', '/viewer/*', '/mock-test/*', '/mock-test-results', '/quiz/*',
  '/quiz-results', '/renderx-template.html', '/api', '/api/*',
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
