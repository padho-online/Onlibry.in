export const PREVIEW_OPEN_PAGES = 3;
export const PREVIEW_BLOCK_SIZE = 5;
// Bump this string when the locked-preview policy changes. Cache keys include
// it, so old preview PDFs are never reused after a policy change.
export const PREVIEW_POLICY = `3-open-2-locked-${PREVIEW_OPEN_PAGES}x${PREVIEW_BLOCK_SIZE}-v1`;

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

// Position of an open original page inside the extracted preview PDF.
// Returns 0 for locked pages, which must never be rendered from the preview PDF.
export function previewPageIndex(pageNumber) {
  if (!isOpenPreviewPage(pageNumber)) return 0;
  const index = pageNumber - 1;
  const block = Math.floor(index / PREVIEW_BLOCK_SIZE);
  const offset = index % PREVIEW_BLOCK_SIZE;
  return block * PREVIEW_OPEN_PAGES + offset + 1;
}

export function previewOpenPageCount(totalPages) {
  if (!Number.isSafeInteger(totalPages) || totalPages < 1) return 0;
  let count = 0;
  for (let page = 1; page <= totalPages; page += 1) {
    if (isOpenPreviewPage(page)) count += 1;
  }
  return count;
}

export function previewCacheKey({ id, version, policy = PREVIEW_POLICY }) {
  return `file-previews/${encodeURIComponent(String(id))}/${encodeURIComponent(String(version))}/${encodeURIComponent(String(policy))}.pdf`;
}

export function previewPageDisplay(pageNumber, samplePages, repeating) {
  if (!repeating) return pageNumber <= Math.min(PREVIEW_OPEN_PAGES, samplePages) ? 'sample' : 'locked';
  if (!isOpenPreviewPage(pageNumber)) return 'locked';
  return pageNumber <= PREVIEW_OPEN_PAGES ? 'sample' : 'image';
}
