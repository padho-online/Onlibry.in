import { PDFDocument } from 'pdf-lib';

export const FILE_SAMPLE_MAX_BYTES = 3 * 1024 * 1024;

export async function createFileSample(source) {
  const original = await PDFDocument.load(source, {updateMetadata:false});
  const sample = await PDFDocument.create();
  const pages = await sample.embedPages(original.getPages().slice(0, 3));
  for (const page of pages) {
    const target = sample.addPage([page.width, page.height]);
    target.drawPage(page);
  }
  const bytes = Buffer.from(await sample.save());
  const totalPages = original.getPageCount();
  if (bytes.length <= FILE_SAMPLE_MAX_BYTES) return { bytes, totalPages };

  const { renderCompactSample } = await import('./file-sample-raster.js');
  return { bytes: await renderCompactSample(source, FILE_SAMPLE_MAX_BYTES), totalPages };
}
