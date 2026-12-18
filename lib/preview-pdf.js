import { PDFDocument, PDFDict, PDFName, PDFRef, PDFArray, PDFStream } from 'pdf-lib';
import { isOpenPreviewPage, PREVIEW_POLICY } from './file-preview-pattern.js';

// Preview generation runs inside the file Worker. Keep a wide margin under the
// 128 MB Worker memory limit: pdf-lib keeps the source document and the copied
// preview pages in memory at the same time.
export const PREVIEW_SOURCE_MAX_BYTES = 20 * 1024 * 1024;
export const PREVIEW_MAX_PAGES = 500;

// Keys removed from every copied page.
const PAGE_KEYS_TO_STRIP = [
  'Annots', 'AA', 'AF', 'Metadata', 'PieceInfo', 'LastModified',
  'StructParents', 'Thumb', 'B', 'OpenAction', 'PresSteps', 'VP',
  'SeparationInfo', 'Dur', 'Trans', 'Tabs',
];
// Keys removed from the new catalog.
const CATALOG_KEYS_TO_STRIP = [
  'Metadata', 'Outlines', 'Names', 'OpenAction', 'AA', 'AcroForm',
  'StructTreeRoot', 'MarkInfo', 'Lang', 'PageLabels', 'Threads', 'Perms',
  'OCProperties', 'Collection', 'AF', 'ViewerPreferences', 'PageMode',
  'PageLayout', 'NeedsRendering', 'Requirements', 'OutputIntents', 'PieceInfo',
  'Extensions', 'DSS', 'JavaScript',
];
// Keys removed from every object reachable from copied pages. This catches
// metadata, actions, attachments and structure data on referenced resources.
const OBJECT_KEYS_TO_STRIP = [
  'Metadata', 'PieceInfo', 'LastModified', 'AF', 'EF', 'RF', 'EmbeddedFiles',
  'JavaScript', 'JS', 'OpenAction', 'AA', 'AcroForm', 'Outlines',
  'OCProperties', 'StructTreeRoot', 'MarkInfo', 'StructParents', 'Thumb',
  'Collection', 'Names', 'Perms',
];

export class PreviewUnsupportedError extends Error {
  constructor(message, code = 'PREVIEW_UNSUPPORTED', status = 422) {
    super(message);
    this.name = 'PreviewUnsupportedError';
    this.code = code;
    this.status = status;
  }
}

function previewDocument(source, maxBytes) {
  if (!(source instanceof Uint8Array) && !(source instanceof ArrayBuffer)) {
    throw new PreviewUnsupportedError('Preview source must be PDF bytes', 'PREVIEW_UNREADABLE');
  }
  const size = source.byteLength;
  if (size <= 0) throw new PreviewUnsupportedError('This PDF is empty and cannot be previewed', 'PREVIEW_UNREADABLE');
  if (size > maxBytes) {
    throw new PreviewUnsupportedError(
      'This PDF is too large to preview safely. It is not rendered in the browser on demand.',
      'PREVIEW_TOO_LARGE',
      413,
    );
  }
  return size;
}

function nameValue(name) {
  const value = name?.asString?.() || '';
  return value.startsWith('/') ? value.slice(1) : value;
}

function hasOptionalContent(document) {
  if (document.catalog.has(PDFName.of('OCProperties'))) return true;
  for (const page of document.getPages()) {
    const resources = page.node.Resources?.();
    if (!(resources instanceof PDFDict)) continue;
    const properties = resources.lookup(PDFName.of('Properties'));
    if (!(properties instanceof PDFDict)) continue;
    for (const key of properties.keys()) {
      const value = properties.lookup(key);
      if (!(value instanceof PDFDict)) continue;
      const type = nameValue(value.get(PDFName.of('Type')));
      if (type === 'OCG' || type === 'OCMD') return true;
    }
  }
  return false;
}

function stripSensitiveObjects(document) {
  for (const [, object] of document.context.enumerateIndirectObjects()) {
    const dict = object instanceof PDFDict ? object
      : object?.dict instanceof PDFDict ? object.dict : null;
    if (!dict) continue;
    for (const key of OBJECT_KEYS_TO_STRIP) dict.delete(PDFName.of(key));
  }
}

// pdf-lib writes every indirect object in its context, including objects that
// are no longer referenced after page copying or key stripping. Remove all
// objects not reachable from the new catalog or Info dictionary so old
// attachments, embedded files, outlines and hidden resources are not saved.
function pruneUnreachableObjects(document) {
  const reachable = new Set();
  const visitedRefs = new Set();
  const visitedObjects = new Set();
  const trailer = document.context.trailerInfo || {};
  const stack = [trailer.Root, trailer.Info].filter(Boolean);
  if (!stack.length) stack.push(document.catalog);
  while (stack.length) {
    const object = stack.pop();
    if (!object) continue;
    if (object instanceof PDFRef) {
      const key = String(object);
      if (visitedRefs.has(key)) continue;
      visitedRefs.add(key);
      reachable.add(key);
      stack.push(document.context.lookup(object));
      continue;
    }
    if (typeof object !== 'object' || visitedObjects.has(object)) continue;
    visitedObjects.add(object);
    if (object instanceof PDFDict) {
      for (const key of object.keys()) stack.push(object.get(key));
    } else if (object instanceof PDFArray) {
      for (let i = 0; i < object.size(); i += 1) stack.push(object.get(i));
    } else if (object instanceof PDFStream) {
      stack.push(object.dict);
    }
  }
  for (const [ref] of document.context.enumerateIndirectObjects()) {
    if (!reachable.has(String(ref))) document.context.delete(ref);
  }
}

export async function createPreviewPdf(source, {
  maxBytes = PREVIEW_SOURCE_MAX_BYTES,
  maxPages = PREVIEW_MAX_PAGES,
} = {}) {
  previewDocument(source, maxBytes);

  let original;
  try {
    original = await PDFDocument.load(source, { updateMetadata: false, ignoreEncryption: false });
  } catch (error) {
    const encrypted = /encrypted/i.test(String(error?.message || error));
    throw new PreviewUnsupportedError(
      encrypted ? 'This PDF is encrypted and cannot be previewed' : 'This PDF could not be read for preview',
      encrypted ? 'PREVIEW_ENCRYPTED' : 'PREVIEW_UNREADABLE',
      422,
    );
  }

  const totalPages = original.getPageCount();
  if (totalPages < 1) throw new PreviewUnsupportedError('This PDF has no pages to preview', 'PREVIEW_UNREADABLE');
  if (totalPages > maxPages) {
    throw new PreviewUnsupportedError(
      `This PDF has more than ${maxPages} pages and is too large to preview safely.`,
      'PREVIEW_TOO_MANY_PAGES',
      422,
    );
  }
  if (hasOptionalContent(original)) {
    throw new PreviewUnsupportedError(
      'This PDF uses hidden layers and cannot be previewed safely.',
      'PREVIEW_OPTIONAL_CONTENT',
      422,
    );
  }

  const openIndices = [];
  for (let page = 1; page <= totalPages; page += 1) {
    if (isOpenPreviewPage(page)) openIndices.push(page - 1);
  }

  // Create a brand-new document. Only open pages are copied, so locked pages
  // and document-level attachments, outlines, forms and metadata never enter
  // the preview file. Sensitive keys are also removed from every reachable
  // object so referenced resources cannot carry hidden metadata or actions.
  const preview = await PDFDocument.create({ updateMetadata: false });
  const copiedPages = await preview.copyPages(original, openIndices);
  for (const page of copiedPages) {
    for (const key of PAGE_KEYS_TO_STRIP) page.node.delete(PDFName.of(key));
    preview.addPage(page);
  }
  for (const key of CATALOG_KEYS_TO_STRIP) preview.catalog.delete(PDFName.of(key));
  stripSensitiveObjects(preview);
  preview.setTitle('Onlibry preview');
  preview.setCreator('Onlibry');
  preview.setProducer('Onlibry');
  pruneUnreachableObjects(preview);

  const bytes = await preview.save();
  return {
    bytes: bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes),
    totalPages,
    openPageCount: openIndices.length,
    previewPattern: '3-open-2-locked',
    policy: PREVIEW_POLICY,
  };
}
