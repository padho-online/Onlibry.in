export const PREVIEW_OPEN_PAGES = 3;
export const PREVIEW_BLOCK_SIZE = 5;

export function previewPageLocation(pageNumber) {
  const index = pageNumber - 1;
  const offset = index % PREVIEW_BLOCK_SIZE;
  return { block: Math.floor(index / PREVIEW_BLOCK_SIZE), offset, locked: offset >= PREVIEW_OPEN_PAGES };
}

export function isPreviewBlock(block) {
  return Number.isSafeInteger(block) && block >= 0 && block <= Math.floor(Number.MAX_SAFE_INTEGER / PREVIEW_BLOCK_SIZE);
}

export function previewPageRange(block, totalPages) {
  if (!isPreviewBlock(block)) throw new RangeError('Invalid preview block');
  const start = block * PREVIEW_BLOCK_SIZE;
  if (start >= totalPages) throw new RangeError('Preview pages not found');
  return { start, end: Math.min(start + PREVIEW_OPEN_PAGES, totalPages) };
}

export function isOpenPreviewPage(pageNumber) {
  return Number.isSafeInteger(pageNumber) && pageNumber > 0 && !previewPageLocation(pageNumber).locked;
}

export function previewPageDisplay(pageNumber, samplePages, repeating) {
  if (!repeating) return pageNumber <= Math.min(PREVIEW_OPEN_PAGES, samplePages) ? 'sample' : 'locked';
  if (!isOpenPreviewPage(pageNumber)) return 'locked';
  return pageNumber <= PREVIEW_OPEN_PAGES ? 'sample' : 'image';
}
