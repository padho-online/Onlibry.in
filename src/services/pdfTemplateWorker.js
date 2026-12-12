import { embedPdfTemplate } from './embedPdfTemplate.js';
import logoUrl from '../assets/logo.png?url';

async function renderText(text, { family, weight, ink }) {
  const canvas = new OffscreenCanvas(1, 1);
  const context = canvas.getContext('2d');
  const font = weight + ' 72px ' + family;
  context.font = font;
  const metrics = context.measureText(text);
  const ascent = Math.ceil(metrics.actualBoundingBoxAscent);
  const descent = Math.ceil(metrics.actualBoundingBoxDescent);
  const left = Math.max(0, Math.ceil(metrics.actualBoundingBoxLeft));
  canvas.width = Math.max(1, left + Math.ceil(Math.max(metrics.width, metrics.actualBoundingBoxRight)) + 4);
  canvas.height = Math.max(1, ascent + descent + 4);
  context.font = font;
  context.fillStyle = ink;
  context.fillText(text, left + 2, ascent + 2);
  return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
}

self.addEventListener('message', async ({ data: { bytes, template, title, previewOnly } }) => {
  try {
    const result = await embedPdfTemplate(new Uint8Array(bytes), {
      template, title, renderText, previewOnly,
      loadLogo: async () => {
        const response = await fetch(logoUrl);
        if (!response.ok) throw new Error('Could not load the template logo.');
        return response.arrayBuffer();
      },
      onProgress: (stage, current, total) => self.postMessage({ stage, current, total })
    });
    self.postMessage({ result }, [result.buffer]);
  } catch (error) {
    self.postMessage({ error: error.message });
  }
});
