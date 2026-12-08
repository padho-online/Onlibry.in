// src/services/pdfUploadService.js
// SINGLE VERSION - PDF with watermark, header, footer (same for view & download)

import { readPdfBranding } from './pdfBranding';
import { PDFDocument, rgb, StandardFonts, degrees } from 'pdf-lib';

const WORKER_URL = import.meta.env.VITE_CLOUDFLARE_WORKER_URL;
const ADMIN_KEY = import.meta.env.VITE_CLOUDFLARE_ADMIN_KEY;
const WEBSITE_URL = 'https://Onlibry.in';

// ============================================
// Add Complete Watermark to PDF (Single Version)
// ============================================
export async function addWatermarkToPDF(fileBuffer, settings, preview = false) {
  console.log('📝 Adding watermark to PDF...');
  
  const pdfDoc = await PDFDocument.load(fileBuffer);
  const branding = settings ?? await readPdfBranding();
  const totalPages = pdfDoc.getPageCount();
  if (preview && totalPages > 1) {
    const sample = await PDFDocument.create();
    const [first] = await sample.copyPages(pdfDoc, [0]);
    sample.addPage(first);
    return renderBranding(sample, branding, totalPages);
  }
  return renderBranding(pdfDoc, branding, totalPages);
}

async function renderBranding(pdfDoc, branding, totalPages) {
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  for (const [index, page] of pdfDoc.getPages().entries()) {
    const { width, height } = page.getSize();
    drawBand(page, branding, 'header', boldFont, font);
    // 2. CENTRE WATERMARK - NON-CLICKABLE
    // ============================================
    const watermarkText = 'ONLIBRY';
    const watermarkFontSize = 48;
    const watermarkWidth = boldFont.widthOfTextAtSize(watermarkText, watermarkFontSize);
    
    page.drawText(watermarkText, {
      x: (width - watermarkWidth) / 2,
      y: height / 2 + 15,
      size: watermarkFontSize,
      font: boldFont,
      color: rgb(0.9, 0.3, 0.2),
      opacity: 0.12
    });
    
    // Centre URL text - NON-CLICKABLE (plain text only, no link annotation)
    // Removed https:// to make it non-clickable in most PDF viewers
    const urlText = 'Onlibry .in';
    const urlFontSize = 14;
    const urlWidth = font.widthOfTextAtSize(urlText, urlFontSize);
    
    page.drawText(urlText, {
      x: (width - urlWidth) / 2,
      y: height / 2 - 20,
      size: urlFontSize,
      font: boldFont,
      color: rgb(0.2, 0.6, 0.3),
      opacity: 0.18
    });
    
    // ============================================
    drawBand(page, branding, 'footer', boldFont, font, (index + 1) + ' / ' + totalPages);
  }
  return await pdfDoc.save();
}

// ============================================
function alignedOffset(space, alignment) {
  return alignment === 'right' ? space : alignment === 'center' ? space / 2 : 0;
}

function drawBand(page, settings, part, bold, regular, pageLabel = '') {
  if (!settings[part + 'Enabled']) return;
  const box = page.getCropBox();
  const width = box.width * settings[part + 'Width'] / 100;
  const height = Math.min(box.height / 2, settings[part + 'Height']);
  const x = box.x + alignedOffset(box.width - width, settings[part + 'Align']);
  const header = part === 'header';
  const y = box.y + (header ? box.height - height : 0);
  const opacity = settings[part + 'Opacity'] / 100;
  page.drawRectangle({ x, y, width, height, opacity, color: header ? rgb(1,1,1) : rgb(.85,.98,.85) });
  const borderY = header ? y : y + height;
  page.drawLine({start:{x,y:borderY}, end:{x:x+width,y:borderY}, thickness:.8,
    opacity, color:header ? rgb(.8,.8,.8) : rgb(.6,.8,.6)});
  const padding = Math.min(12, width / 12);
  const inner = width - 2 * padding;
  const pageSize = Math.min(8, height / 4, inner / Math.max(1,regular.widthOfTextAtSize(pageLabel,1)));
  const text = settings[part + 'Text'];
  const size = Math.min(10, height / 3, inner / Math.max(1,bold.widthOfTextAtSize(text,1)));
  const textX = x + padding + alignedOffset(inner-bold.widthOfTextAtSize(text,size), settings[part + 'TextAlign']);
  page.drawText(text,{x:textX,y:y + height * (header ? .42 : .51),size,font:bold,opacity});
  if (pageLabel) page.drawText(pageLabel,{x:x+width-padding-regular.widthOfTextAtSize(pageLabel,pageSize),
    y:y+height*.1,size:pageSize,font:regular,opacity:opacity*.6});
}

// Upload to R2 (Single File)
// ============================================
async function uploadToR2(fileId, pdfBuffer) {
  console.log('📤 Uploading to R2...');
  
  const formData = new FormData();
  formData.append('file', new Blob([pdfBuffer], { type: 'application/pdf' }), `${fileId}.pdf`);
  formData.append('fileId', fileId);
  
  const response = await fetch(`${WORKER_URL}/upload`, {
    method: 'POST',
    headers: { 'X-Admin-Key': ADMIN_KEY },
    body: formData
  });
  
  const result = await response.json();
  console.log('✅ Upload response:', result);
  return result;
}

// ============================================
// Main Export Function - Single Version
// ============================================
export async function uploadPDFWithWatermark(file, metadata) {
  try {
    console.log('🚀 Starting upload with watermark...');
    
    const fileBuffer = await file.arrayBuffer();
    const timestamp = Date.now();
    const randomId = Math.random().toString(36).substring(2, 8);
    const cleanFileName = file.name.replace(/\s+/g, '_').replace('.pdf', '');
    const fileId = `${timestamp}_${randomId}_${cleanFileName}`;
    
    console.log('🆔 File ID:', fileId);
    
    // Add watermark to PDF
    const watermarkedPdf = await addWatermarkToPDF(fileBuffer);
    
    // Upload single file to Cloudflare
    const uploadResult = await uploadToR2(fileId, watermarkedPdf);
    
    if (!uploadResult.success) {
      throw new Error(uploadResult.error || 'Upload failed');
    }
    
    return {
      success: true,
      fileId: fileId,
      viewUrl: `${WORKER_URL}/view/${fileId}`,
      downloadUrl: `${WORKER_URL}/download/${fileId}`,
      ...uploadResult
    };
    
  } catch (error) {
    console.error('❌ Upload error:', error);
    return { success: false, error: error.message };
  }
}