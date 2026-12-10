export async function imageToBrowserPng(browser, bytes, kind) {
  const page = await browser.newPage();
  try {
    await page.setOfflineMode(true);
    const { png, width, height } = await page.evaluate(async ({ data, kind }) => {
      const image = new Image();
      image.src = `data:image/${kind};base64,${data}`;
      await image.decode();
      const w = image.naturalWidth;
      const h = image.naturalHeight;
      if (!w || !h || w > 12000 || h > 12000 || w * h > 40000000) throw Error('Image exceeds safe dimension limits');
      const scale = Math.min(1, 2600 / Math.max(w, h));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      return { png: canvas.toDataURL('image/png').split(',')[1], width: canvas.width, height: canvas.height };
    }, { kind, data: Buffer.from(bytes).toString('base64') });
    return { png: Buffer.from(png, 'base64'), width, height };
  } finally {
    await page.close();
  }
}
