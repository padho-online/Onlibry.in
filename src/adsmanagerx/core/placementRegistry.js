import { PLACEMENTS, BOOK_PLACEMENTS } from '../config.js';

const labels = {
  homepage_top: 'Homepage · Top', homepage_middle: 'Homepage · Middle', homepage_bottom: 'Homepage · Bottom',
  homepage_sidebar: 'Homepage · Sidebar',
  blog_top: 'Blog article · Top', blog_inline: 'Blog article · Inline', blog_bottom: 'Blog article · Bottom',
  blog_sidebar: 'Blog article · Sidebar', blog_listing_sidebar: 'Blog listing · Sidebar',
  file_library: 'File library', pdf_reader_inline: 'PDF viewer · Inline',
  mock_test_start: 'Mock test · Start transition', mock_test_result: 'Mock test · Result transition',
  quiz_test_start: 'Quiz · Start transition', quiz_test_result: 'Quiz · Result transition',
  current_affairs_top: 'Current affairs · Top', current_affairs_inline: 'Current affairs · Inline',
  current_affairs_bottom: 'Current affairs · Bottom', current_affairs_sidebar: 'Current affairs · Sidebar',
  current_affairs_listing_sidebar: 'Current affairs listing · Sidebar',
  books_catalog: 'Books · Catalog', books_details: 'Books · Details', books_reader: 'Books · Reader'
};

export const PLACEMENT_REGISTRY = Object.freeze(Object.fromEntries(PLACEMENTS.map(placement => [placement, Object.freeze({
  id: placement,
  label: labels[placement] || placement.replaceAll('_', ' '),
  kind: placement.includes('test_') ? 'interstitial' : placement === 'pdf_reader_inline' ? 'pdf_inline' : 'display',
  builtInDefault: !placement.startsWith('current_affairs_') && !BOOK_PLACEMENTS.includes(placement)
})])));

export function isKnownPlacement(placement) {
  return Object.prototype.hasOwnProperty.call(PLACEMENT_REGISTRY, placement);
}

export function getPlacementMeta(placement) {
  return PLACEMENT_REGISTRY[placement] || null;
}

export function listPlacementMeta() {
  return PLACEMENTS.map(placement => PLACEMENT_REGISTRY[placement]);
}
