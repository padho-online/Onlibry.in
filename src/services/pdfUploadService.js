import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

const WORKER_URL = import.meta.env.VITE_CLOUDFLARE_WORKER_URL;
const ADMIN_KEY = import.meta.env.VITE_CLOUDFLARE_ADMIN_KEY;

export async function addWatermarkToPDF(fileBuffer) {
  const pdfDoc = await PDFDocument.load(fileBuffer);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  for (const page of pdfDoc.getPages()) {
    const { x, y, width, height } = page.getCropBox();
    // 2. CENTRE WATERMARK - NON-CLICKABLE
    // ============================================
    const watermarkText = 'ONLIBRY';
    const watermarkFontSize = 48;
    const watermarkWidth = boldFont.widthOfTextAtSize(watermarkText, watermarkFontSize);
    
    page.drawText(watermarkText, {
      x: x + (width - watermarkWidth) / 2,
      y: y + height / 2 + 15,
      size: watermarkFontSize,
      font: boldFont,
      color: rgb(0.9, 0.3, 0.2),
      opacity: 0.12
    });
    
    // Centre URL text - NON-CLICKABLE (plain text only, no link annotation)
    // Removed https:// to make it non-clickable in most PDF viewers
    const urlText = 'Onlibry .in';
    const urlFontSize = 14;
    const urlWidth = boldFont.widthOfTextAtSize(urlText, urlFontSize);
    
    page.drawText(urlText, {
      x: x + (width - urlWidth) / 2,
      y: y + height / 2 - 20,
      size: urlFontSize,
      font: boldFont,
      color: rgb(0.2, 0.6, 0.3),
      opacity: 0.18
    });
    
  }
  return pdfDoc.save();
}

async function uploadToR2(fileId, pdfBuffer) {
  const formData = new FormData();
  formData.append('file', new Blob([pdfBuffer], { type: 'application/pdf' }), `${fileId}.pdf`);
  formData.append('fileId', fileId);
  
  const response = await fetch(`${WORKER_URL}/upload`, {
    method: 'POST',
    headers: { 'X-Admin-Key': ADMIN_KEY },
    body: formData
  });
  
  const result = await response.json();
  return result;
}

// ============================================
// Main Export Function - Single Version
// ============================================
export async function uploadPDFWithWatermark(file) {
  try {
    const fileBuffer = await file.arrayBuffer();
    const timestamp = Date.now();
    const randomId = Math.random().toString(36).substring(2, 8);
    const cleanFileName = file.name.replace(/\s+/g, '_').replace('.pdf', '');
    const fileId = `${timestamp}_${randomId}_${cleanFileName}`;
    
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
