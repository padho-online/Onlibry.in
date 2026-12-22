import { PLACEMENTS, BOOK_PLACEMENTS } from '../config.js';

export const PAGE_GROUPS = Object.freeze([
  Object.freeze({
    id: 'home',
    label: 'Home Page',
    route: '/',
    description: 'Main landing page banners and desktop sidebar.',
    placements: Object.freeze(['homepage_top', 'homepage_middle', 'homepage_sidebar', 'homepage_bottom'])
  }),
  Object.freeze({
    id: 'blog_article',
    label: 'Blog Articles',
    route: '/blog/:slug',
    description: 'Article reading view with safe paragraph-boundary inline ads.',
    placements: Object.freeze(['blog_top', 'blog_inline', 'blog_sidebar', 'blog_bottom'])
  }),
  Object.freeze({
    id: 'blog_listing',
    label: 'Blog Listing',
    route: '/blog',
    description: 'Blog index and category listing sidebar.',
    placements: Object.freeze(['blog_listing_sidebar'])
  }),
  Object.freeze({
    id: 'current_affairs_article',
    label: 'Current Affairs Articles',
    route: '/current-affairs/:slug',
    description: 'Daily current affairs article view.',
    placements: Object.freeze(['current_affairs_top', 'current_affairs_inline', 'current_affairs_sidebar', 'current_affairs_bottom'])
  }),
  Object.freeze({
    id: 'current_affairs_listing',
    label: 'Current Affairs Listing',
    route: '/current-affairs',
    description: 'Current affairs feed sidebar.',
    placements: Object.freeze(['current_affairs_listing_sidebar'])
  }),
  Object.freeze({
    id: 'file_library',
    label: 'File Library',
    route: '/files',
    description: 'Public study materials and PDF library listing.',
    placements: Object.freeze(['file_library'])
  }),
  Object.freeze({
    id: 'pdf_reader',
    label: 'PDF Reader',
    route: '/viewer/:id',
    description: 'Interval-based interstitial rows between PDF page groups (never over pages).',
    placements: Object.freeze(['pdf_reader_inline'])
  }),
  Object.freeze({
    id: 'books',
    label: 'Books & SmartReaderX',
    route: '/books',
    description: 'Books catalog, details, and topic reader (respects per-book allowAds & paid access).',
    placements: Object.freeze(['books_catalog', 'books_details', 'books_reader'])
  }),
  Object.freeze({
    id: 'mock_tests',
    label: 'Mock Tests',
    route: '/mock-tests',
    description: 'Pre-start and completed result transitions (active exam pages stay 100% ad-free).',
    placements: Object.freeze(['mock_test_start', 'mock_test_result'])
  }),
  Object.freeze({
    id: 'quizzes',
    label: 'Quizzes',
    route: '/quizzes',
    description: 'Pre-start and completed result transitions (active quiz pages stay 100% ad-free).',
    placements: Object.freeze(['quiz_test_start', 'quiz_test_result'])
  })
]);

const labels = {
  homepage_top: 'Top Banner', homepage_middle: 'Middle Banner', homepage_bottom: 'Bottom Banner',
  homepage_sidebar: 'Desktop Sidebar',
  blog_top: 'Article Top', blog_inline: 'In-Article Inline', blog_bottom: 'Article Bottom',
  blog_sidebar: 'Article Sidebar', blog_listing_sidebar: 'Listing Sidebar',
  file_library: 'Library Grid Banner', pdf_reader_inline: 'PDF Page-Interval Banner',
  mock_test_start: 'Pre-Start Transition', mock_test_result: 'Result Transition',
  quiz_test_start: 'Pre-Start Transition', quiz_test_result: 'Result Transition',
  current_affairs_top: 'Article Top', current_affairs_inline: 'In-Article Inline',
  current_affairs_bottom: 'Article Bottom', current_affairs_sidebar: 'Article Sidebar',
  current_affairs_listing_sidebar: 'Listing Sidebar',
  books_catalog: 'Books Catalog', books_details: 'Book Details', books_reader: 'Book Reader'
};

const pageByPlacement = new Map();
for (const group of PAGE_GROUPS) {
  group.placements.forEach((placement, index) => {
    pageByPlacement.set(placement, { pageId: group.id, pageLabel: group.label, route: group.route, order: index + 1 });
  });
}

export const PLACEMENT_REGISTRY = Object.freeze(Object.fromEntries(PLACEMENTS.map(placement => {
  const page = pageByPlacement.get(placement) || { pageId: 'other', pageLabel: 'Other', route: '/', order: 99 };
  return [placement, Object.freeze({
    id: placement,
    label: `${page.pageLabel} · ${labels[placement] || placement.replaceAll('_', ' ')}`,
    shortLabel: labels[placement] || placement.replaceAll('_', ' '),
    pageId: page.pageId,
    pageLabel: page.pageLabel,
    route: page.route,
    order: page.order,
    kind: placement.includes('test_') ? 'interstitial' : placement === 'pdf_reader_inline' ? 'pdf_inline' : 'display',
    builtInDefault: !placement.startsWith('current_affairs_') && !BOOK_PLACEMENTS.includes(placement)
  })];
})));

export function isKnownPlacement(placement) {
  return Object.prototype.hasOwnProperty.call(PLACEMENT_REGISTRY, placement);
}

export function getPlacementMeta(placement) {
  return PLACEMENT_REGISTRY[placement] || null;
}

export function listPlacementMeta() {
  return PLACEMENTS.map(placement => PLACEMENT_REGISTRY[placement]);
}

export function listPageGroups() {
  return PAGE_GROUPS;
}
