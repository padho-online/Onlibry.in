import {
  PDFDocument, PDFName, PDFString, PDFOperator, StandardFonts, clip, concatTransformationMatrix,
  endPath, popGraphicsState, pushGraphicsState, rectangle, rgb
} from 'pdf-lib';
import { brandingText, fonts, normalizeDesign } from './pdfBrandingDesign.js';

const marker = PDFName.of('OnlibryTemplate');
const families = {
  'Sans serif': [StandardFonts.Helvetica, StandardFonts.HelveticaBold],
  Serif: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold],
  Monospace: [StandardFonts.Courier, StandardFonts.CourierBold]
};
const channels = hex => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255);
const color = hex => rgb(...channels(hex));
const align = (position, space) => position === 'right' ? space : position === 'center' ? space / 2 : 0;

function paint(page, box, from, to, opacity = 1, vertical = false) {
  if (box.width <= 0 || box.height <= 0 || opacity <= 0) return;
  if (!to) {
    page.drawRectangle({ ...box, color: color(from), opacity });
    return;
  }
  const ctx = page.doc.context;
  const coords = vertical ? [box.x,box.y,box.x,box.y+box.height] : [box.x,box.y,box.x+box.width,box.y];
  const shading = ctx.register(ctx.obj({ShadingType:2,ColorSpace:'DeviceRGB',Coords:coords,Function:{FunctionType:2,Domain:[0,1],C0:channels(from),C1:channels(to),N:1},Extend:[true,true]}));
  page.node.normalize();
  const resources = page.node.Resources();
  const key = PDFName.of('Shading');
  if(!resources.has(key)) resources.set(key,ctx.obj({}));
  const dict = resources.lookup(key);
  const name = dict.uniqueKey('BrandGradient');
  dict.set(name,shading);
  const gs = page.node.newExtGState('BrandOpacity',ctx.obj({Type:'ExtGState',ca:opacity,CA:opacity}));
  page.pushOperators(pushGraphicsState(),rectangle(box.x,box.y,box.width,box.height),clip(),endPath(),PDFOperator.of('gs',[gs]),PDFOperator.of('sh',[name]),popGraphicsState());
}

async function write(page, value, box, { font, size, position, ink, opacity, family, weight, textImage }) {
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text || size <= 0 || box.width <= 0 || box.height <= 0 || opacity === 0) return;
  let textWidth;
  try {
    textWidth = font.widthOfTextAtSize(text, size);
  } catch {
    if (!textImage) throw new Error('This template contains characters unsupported by the selected PDF font.');
    const graphic = await textImage(text, { family: fonts[family], weight, ink });
    const width = Math.min(box.width, Math.min(size, box.height * 0.82) * graphic.width / graphic.height);
    const height = width * graphic.height / graphic.width;
    page.drawImage(graphic, {
      x: box.x + align(position, box.width - width), y: box.y + (box.height - height) / 2,
      width, height, opacity
    });
    return;
  }
  const fittedSize = Math.min(size, size * box.width / textWidth, box.height * 0.82);
  const width = font.widthOfTextAtSize(text, fittedSize);
  page.drawText(text, {
    font, size: fittedSize, color: color(ink), opacity,
    x: box.x + align(position, box.width - width),
    y: box.y + (box.height - font.heightAtSize(fittedSize)) / 2 + fittedSize * 0.2
  });
}

async function drawBand(page, design, band, bounds, y, font, logo, context, textImage) {
  const get = suffix => design[band + suffix];
  const height = get('Height'), width = bounds.width * get('Width') / 100;
  if (!get('Enabled') || width <= 0 || height <= 0) return;
  const x = bounds.x + align(get('Align'), bounds.width - width) + get('OffsetX');
  y -= get('OffsetY');
  paint(page, { x, y, width, height }, get('Color'), get('Gradient') && get('GradientColor'), get('Opacity') / 100);
  const border = get('Border') ? Math.min(height, get('BorderWidth')) : 0;
  paint(page, { x, y: band === 'header' ? y : y + height - border, width, height: border }, get('BorderColor'));
  const padding = Math.min(get('Padding'), width / 8, height / 4);
  const text = { x: x + padding, y: y + padding, width: width - 2 * padding, height: height - 2 * padding };
  if (logo && get('Logo')) {
    const position = get('LogoAlign');
    const { width: logoWidth, height: logoHeight } = logo.scaleToFit(
      Math.min(get('LogoSize'), text.width / 4), text.height / (position === 'center' ? 2 : 1)
    );
    if (logoWidth > 0 && logoHeight > 0) {
      page.drawImage(logo, {
        x: text.x + align(position, text.width - logoWidth),
        y: position === 'center' ? text.y + text.height - logoHeight : text.y + (text.height - logoHeight) / 2,
        width: logoWidth, height: logoHeight
      });
      if (position === 'center') text.height -= logoHeight;
      else {
        const gutter = logoWidth + Math.min(padding, 4);
        text.width -= gutter;
        if (position === 'left') text.x += gutter;
      }
    }
  }
  const style = { font, size: get('Size'), ink: get('TextColor'), family: get('Font'), weight: get('Weight'), textImage };
  if (band === 'footer' && design.pageNumbers) {
    const number = brandingText(design.pageFormat, context);
    let numberWidth = text.width * 0.45;
    try { numberWidth = Math.min(numberWidth, font.widthOfTextAtSize(number, style.size) + 4); }
    catch { /* Unicode artwork fits within the reserved number area. */ }
    await write(page, number, { ...text, x: text.x + text.width - numberWidth, width: numberWidth }, { ...style, position: 'right' });
    text.width -= numberWidth + Math.min(padding, 6);
  }
  await write(page, brandingText(get('Text'), context), text, { ...style, position: get('TextAlign') });
}

function pageSpace(page) {
  const crop = page.getCropBox();
  const { x, y, width, height } = crop;
  const rotation = ((page.getRotation().angle % 360) + 360) % 360;
  const transform = {
    0: [1, 0, 0, 1, x, y], 90: [0, 1, -1, 0, x + width, y],
    180: [-1, 0, 0, -1, x + width, y + height], 270: [0, -1, 1, 0, x, y + height]
  }[rotation];
  if (!transform || width <= 0 || height <= 0) throw new Error('PDF page has an invalid crop box or rotation.');
  return { crop, transform, width: rotation % 180 ? height : width, height: rotation % 180 ? width : height };
}

function extendPage(pdf, page, crop, transform, box) {
  const [a, b, c, d, e, f] = transform;
  const corners = [[box.x, box.y], [box.x + box.width, box.y + box.height]]
    .map(([x, y]) => [a * x + c * y + e, b * x + d * y + f]);
  const [left, right] = corners.map(point => point[0]).sort((x, y) => x - y);
  const [bottom, top] = corners.map(point => point[1]).sort((x, y) => x - y);
  const media = page.getMediaBox();
  const mediaX = Math.min(media.x, left), mediaY = Math.min(media.y, bottom);
  page.setMediaBox(mediaX, mediaY, Math.max(media.x + media.width, right) - mediaX, Math.max(media.y + media.height, top) - mediaY);
  page.setCropBox(left, bottom, right - left, top - bottom);
  page.node.normalize();
  const register = (...operators) => pdf.context.register(pdf.context.contentStream(operators));
  page.node.wrapContentStreams(
    register(pushGraphicsState(), rectangle(crop.x, crop.y, crop.width, crop.height), clip(), endPath()),
    register(popGraphicsState())
  );
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...transform));
}

export async function embedPdfTemplate(bytes, { template, title, loadLogo, renderText, previewOnly = false, onProgress = () => {} } = {}) {
  onProgress('Preparing PDF');
  let pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const originalTotal=pdf.getPageCount();
  if(previewOnly&&originalTotal>1){const single=await PDFDocument.create();const [first]=await single.copyPages(pdf,[0]);single.addPage(first);pdf=single;}
  const pages = pdf.getPages();
  if (!pages.length) throw new Error('PDF contains no pages.');
  if (!template) return bytes;
  const design = normalizeDesign(template.design);
  // Keep fingerprints for existing outside templates compatible with old PDFs.
  const { placement, ...legacyDesign } = design;
  const fingerprintDesign={...design};
  for(const key of ['headerOffsetX','headerOffsetY','footerOffsetX','footerOffsetY'])if(!design[key]){delete legacyDesign[key];delete fingerprintDesign[key];}
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(
    JSON.stringify([template.id, placement === 'overlay' ? fingerprintDesign : legacyDesign, title])
  ));
  const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const previous = pdf.catalog.lookupMaybe(marker, PDFString);
  if (previous?.asString() === fingerprint) return bytes;
  if (previous) throw new Error('This PDF already contains an Onlibry template. Select No Template or use the original source PDF.');
  onProgress('Applying template');
  const cachedImages = new Map();
  const textImage = renderText && (async (value, style) => {
    const key = JSON.stringify([value, style]);
    if (!cachedImages.has(key)) cachedImages.set(key, pdf.embedPng(await renderText(value, style)));
    return cachedImages.get(key);
  });
  const fontFor = band => pdf.embedFont(families[design[band + 'Font']][Number(design[band + 'Weight'] === 'bold')]);
  const [headerFont, footerFont, logo] = await Promise.all([
    fontFor('header'), fontFor('footer'),
    (design.headerEnabled && design.headerLogo || design.footerEnabled && design.footerLogo)
      ? pdf.embedPng(await loadLogo()) : null
  ]);
  const border = design.pageBorder ? design.pageBorderWidth : 0;
  const left = border + design.marginLeft + design.contentSpacing + (design.leftStrip ? design.leftStripWidth : 0);
  const right = border + design.marginRight + design.contentSpacing + (design.rightStrip ? design.rightStripWidth : 0);
  const header = design.headerEnabled ? design.headerHeight : 0;
  const footer = design.footerEnabled ? design.footerHeight : 0;
  const watermark = design.watermarkEnabled && design.watermarkSize > 0 ? design.watermarkSize + 8 : 0;
  const below = border + design.marginBottom + design.contentSpacing + footer + watermark;
  const above = border + design.marginTop + design.contentSpacing + header;
  for (const [index, page] of pages.entries()) {
    const { crop, transform, width, height } = pageSpace(page);
    const overlay = placement === 'overlay';
    const bounds = overlay ? { x: 0, y: 0, width, height }
      : { x: -left, y: -below, width: width + left + right, height: height + below + above };
    if (overlay) page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...transform),
      rectangle(0, 0, width, height), clip(), endPath());
    else extendPage(pdf, page, crop, transform, bounds);
    if (!overlay) for (const box of [
      { x: -left, y: 0, width: left, height }, { x: width, y: 0, width: right, height },
      { x: -left, y: height, width: bounds.width, height: above },
      { x: -left, y: -below, width: bounds.width, height: below }
    ]) paint(page, box, design.pageBackground);
    const insetLeft = overlay ? Math.min(design.marginLeft + design.contentSpacing, width / 4) : 0;
    const insetRight = overlay ? Math.min(design.marginRight + design.contentSpacing, width / 4) : 0;
    const insetTop = overlay ? Math.min(design.marginTop + design.contentSpacing, height / 4) : 0;
    const insetBottom = overlay ? Math.min(design.marginBottom + design.contentSpacing, height / 4) : 0;
    const inner = { x: bounds.x + border + insetLeft, width: bounds.width - 2 * border - insetLeft - insetRight };
    for (const side of ['left', 'right']) {
      if (!design[side + 'Strip']) continue;
      const stripWidth = design[side + 'StripWidth'];
      paint(page, { x: side === 'left' ? inner.x : inner.x + inner.width - stripWidth,
        y: bounds.y + border, width: stripWidth, height: bounds.height - 2 * border },
      design[side + 'StripColor'], design[side + 'StripGradient'] && design[side + 'StripGradientColor'],
      design[side + 'StripOpacity'] / 100, true);
    }
    const context = { title, number: index + 1, total: originalTotal, url: design.websiteUrl };
    const bandBounds = { x: bounds.x, width: bounds.width };
    await drawBand(page, design, 'header', bandBounds, bounds.y + bounds.height - border - insetTop - header, headerFont, logo, context, textImage);
    await drawBand(page, design, 'footer', bandBounds, bounds.y + border + insetBottom, footerFont, logo, context, textImage);
    if (watermark) await write(page, brandingText(design.watermarkText, context),
      { ...inner, y: bounds.y + border + insetBottom + footer, height: watermark },
      { font: headerFont, family: design.headerFont, weight: design.headerWeight, textImage, size: design.watermarkSize,
        ink: design.watermarkColor, opacity: design.watermarkOpacity / 100, position: 'center' });
    if (border) page.drawRectangle({
      x: bounds.x + border / 2, y: bounds.y + border / 2, width: bounds.width - border,
      height: bounds.height - border, borderWidth: border, borderColor: color(design.pageBorderColor)
    });
    page.pushOperators(popGraphicsState());
    onProgress('Processing pages', index + 1, pages.length);
  }
  pdf.catalog.set(marker, PDFString.of(fingerprint));
  onProgress('Validating PDF');
  const result = await pdf.save({ updateFieldAppearances: false });
  const check = await PDFDocument.load(result, { updateMetadata: false });
  if (check.getPageCount() !== pages.length || check.catalog.lookup(marker, PDFString).asString() !== fingerprint) {
    throw new Error('Processed PDF failed validation.');
  }
  return result;
}
