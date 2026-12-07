import { PDFDocument } from 'pdf-lib';

export async function createFileSample(source) {
  const original = await PDFDocument.load(source, {updateMetadata:false});
  const sample = await PDFDocument.create();
  const pages = await sample.embedPages(original.getPages().slice(0, 3));
  for (const page of pages) {
    const target = sample.addPage([page.width, page.height]);
    target.drawPage(page);
  }
  return { bytes: Buffer.from(await sample.save()), totalPages: original.getPageCount() };
}
