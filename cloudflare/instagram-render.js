export async function renderInstagramInBrowser(browser, bundle, fonts, loadImage, method, input) {
  const page = await browser.newPage();
  try {
    await page.setOfflineMode(true);
    await page.exposeFunction('loadOnlibryImage', loadImage);
    await page.addScriptTag({ content: bundle });
    return await page.evaluate(async ({ fonts, method, input }) => {
      const supported = await Promise.all(fonts.map((data, index) => new FontFace('OnlibrySans', `url(data:font/ttf;base64,${data})`, { weight: index ? '700' : '400' }).load()));
      for (const font of supported) document.fonts.add(font);
      return window.OnlibryCarousel[method](input);
    }, { fonts, method, input });
  } finally {
    // Keep the real render error if Browser Run already closed the page.
    await page.close().catch(() => {});
  }
}
