import { PDFDocument } from 'pdf-lib';
import { previewPageRange } from './file-preview-pattern.js';

export const FILE_SAMPLE_MAX_BYTES = 3 * 1024 * 1024;

export async function createFileSample(source, block = 0) {
  const original = await PDFDocument.load(source, {updateMetadata:false});
  const totalPages = original.getPageCount();
  const {start,end} = previewPageRange(block, totalPages);
  const sample = await PDFDocument.create();
  const pages = await sample.embedPages(original.getPages().slice(start, end));
  for (const page of pages) {
    const target = sample.addPage([page.width, page.height]);
    target.drawPage(page);
  }
  const bytes = Buffer.from(await sample.save());
  if (bytes.length <= FILE_SAMPLE_MAX_BYTES) return { bytes, totalPages };

  const { renderCompactSample } = await import('./file-sample-raster.js');
  return { bytes: await renderCompactSample(source, FILE_SAMPLE_MAX_BYTES, block), totalPages };
}
