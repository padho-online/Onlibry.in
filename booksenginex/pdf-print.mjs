import { load } from 'cheerio/slim';
import katex from 'katex';
import { listTypes, supportedBookUrl } from './content.mjs';
import { normalizeMedia } from './media.mjs';
import { pdfTemplates } from './pdf-templates.mjs';

const markupTags = new Set('p br strong em b i u s sup sub code mark ul ol li dl dt dd blockquote pre h4 h5 hr'.split(' '));
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const dataImage = (mime, bytes) => 'data:' + mime + ';base64,' + Buffer.from(bytes).toString('base64');

function safeMarkup(value) {
  const $ = load(value, {}, false);
  $('script,style,template,iframe,object,svg,math').remove();
  function print(node) {
    if (node.type === 'text') return escapeHtml(node.data);
    if (node.type !== 'tag') return '';
    const children = (node.children || []).map(print).join('');
    if (!markupTags.has(node.name)) return children;
    return ['br','hr'].includes(node.name) ? '<' + node.name + '>' : '<' + node.name + '>' + children + '</' + node.name + '>';
  }
  return $.root().contents().toArray().map(print).join('');
}

async function figure(block, images) {
  let src = images.get(block.assetId);
  if (block.type === 'svg') {
    try {
      const image = await normalizeMedia(new TextEncoder().encode(block.text), (_, message) => { throw new Error(message); });
      src = dataImage(image.mime, image.bytes);
    } catch { return '<p>Diagram unavailable.</p>'; }
  }
  const alt = block.type === 'svg' ? 'Book diagram' : block.text;
  return src ? `<figure><img src="${src}" alt="${escapeHtml(alt)}">${block.caption ? '<figcaption>' + escapeHtml(block.caption) + '</figcaption>' : ''}</figure>`
    : '<p>' + escapeHtml(alt) + '</p>';
}

async function blockHtml(block, images) {
  const text = escapeHtml(block.text);
  if (block.type === 'separator') return '<hr>';
  if (block.type === 'heading') return '<h4>' + text + '</h4>';
  if (block.type === 'subheading') return '<h5>' + text + '</h5>';
  if (block.type === 'rich-text' || block.type === 'html') return safeMarkup(block.text);
  if (block.type === 'quote') return '<blockquote>' + text + '</blockquote>';
  if (block.type === 'code' || block.type === 'formula') return '<pre>' + text + '</pre>';
  if (block.type === 'equation' || block.type === 'inline-equation') {
    try { return katex.renderToString(block.text, { output: 'mathml', displayMode: block.type === 'equation', trust: false, maxExpand: 100 }); }
    catch { return '<code>' + text + '</code>'; }
  }
  if (block.type === 'managed-image' || block.type === 'svg') return figure(block, images);
  if (block.type === 'internal-link' || block.type === 'external-link' || block.type === 'image') {
    const internal = block.type === 'internal-link';
    if (!supportedBookUrl(block.url, internal)) return '<p>' + text + '</p>';
    const url = internal ? 'https://onlibry.in' + block.url : block.url;
    return '<p><a href="' + escapeHtml(url) + '">' + text + '</a></p>';
  }
  if (block.type === 'table') {
    const [header, ...rows] = block.rows;
    if (!header) return '';
    const cells = (row, tag) => row.map(cell => '<' + tag + '>' + escapeHtml(cell) + '</' + tag + '>').join('');
    return `<table>${text ? '<caption>' + text + '</caption>' : ''}<thead><tr>${cells(header,'th')}</tr></thead>
      <tbody>${rows.map(row => '<tr>' + cells(row,'td') + '</tr>').join('')}</tbody></table>`;
  }
  if (listTypes.includes(block.type)) {
    const list = block.type === 'ordered-list' ? 'ol' : 'ul';
    return (text ? '<p>' + text + '</p>' : '') + '<' + list + '>' +
      block.items.map(item => '<li>' + escapeHtml(item) + '</li>').join('') + '</' + list + '>';
  }
  if (block.type === 'question' || block.type === 'mcq') {
    const options = block.options?.map(choice => '<li>' + escapeHtml(choice) + '</li>').join('');
    const answer = block.options?.[block.correct];
    const prompt = [];
    for (const part of block.promptBlocks ?? []) prompt.push(await blockHtml(part, images));
    const parts = [];
    for (const part of block.answerBlocks ?? []) parts.push(await blockHtml(part, images));
    const label = block.questionMeta?.number ? 'Q' + escapeHtml(block.questionMeta.number) + '. ' : '';
    return '<section class="question"><h4>' + label + text + '</h4>' + prompt.join('') + (options ? '<ol type="A">' + options + '</ol>' : '') +
      (answer ? '<p><b>Correct answer</b> ' + escapeHtml(answer) + '</p>' : '') +
      (block.answer ? '<p>' + escapeHtml(block.answer) + '</p>' : '') + parts.join('') + '</section>';
  }
  return '<p>' + text + '</p>';
}

export async function bookPrintDocument(book, images = new Map()) {
  const { settings = {}, units } = book.content;
  const { subtitle, author, publisher, language, edition, coverAssetId } = book.metadata ?? {};
  const cover = images.get(coverAssetId);
  const layout = pdfTemplates[settings.pdfTemplate] ?? pdfTemplates.textbook;
  const parts = [];
  for (const unit of units) {
    parts.push('<section class="unit"><h2>' + escapeHtml([unit.number, unit.title].filter(Boolean).join(' · ')) + '</h2>');
    if (unit.description) parts.push('<p>' + escapeHtml(unit.description) + '</p>');
    if (unit.introduction) parts.push('<p>' + escapeHtml(unit.introduction) + '</p>');
    for (const topic of unit.topics) {
      parts.push('<h3 id="' + escapeHtml(topic.id) + '">' + escapeHtml(topic.title) + '</h3>');
      for (const block of topic.blocks) parts.push(await blockHtml(block, images));
    }
    parts.push('</section>');
  }
  const contents = units.map(unit => '<li>' + escapeHtml(unit.title) + '<ul>' +
    unit.topics.map(topic => '<li><a href="#' + escapeHtml(topic.id) + '">' + escapeHtml(topic.title) + '</a></li>').join('') + '</ul></li>').join('');
  const css = `body{font:12pt/1.5 ${layout.font};color:#152023;overflow-wrap:anywhere}
  h1,h2,h3,h4,h5{break-after:avoid;color:${layout.accent}} h1{font-size:30pt} h2{font-size:19pt}
  h3{font-size:15pt} a{color:${layout.accent}} .unit{break-before:page} p{white-space:pre-wrap}
  figure{margin:12pt 0;break-inside:avoid} img{max-width:100%;max-height:110mm;object-fit:contain}
  table{border-collapse:collapse;width:100%;font-size:10pt}.question{border-left:2pt solid ${layout.accent};padding-left:10pt}
  td,th{border:1px solid #b0bcc0;padding:5pt;text-align:left}tr{break-inside:avoid}
  pre{white-space:pre-wrap}blockquote{margin-left:0;padding-left:12pt;border-left:2pt solid #b0bcc0}`;
  const html = `<!doctype html><html><head><meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><style>${css}</style></head>
    <body><header><h1>${escapeHtml(book.title)}</h1>
    ${subtitle ? '<h2>' + escapeHtml(subtitle) + '</h2>' : ''}
    ${cover ? '<figure><img alt="Book cover" src="' + cover + '"></figure>' : ''}
    <p>${escapeHtml([author, publisher, edition, book.category].filter(Boolean).join(' · '))}</p><p>${escapeHtml(book.description)}</p></header>
    <nav><h2>${escapeHtml(settings.contentsLabel || 'Contents')}</h2><ul>${contents}</ul></nav>${parts.join('')}</body></html>`;
  const variables = { title: book.title, category: book.category, slug: book.slug, version: book.version,
    date: book.published_at?.slice(0,10), author, language, edition };
  const pageNumbers = settings.pageNumbers !== false;
  function pageText(value) {
    const text = escapeHtml(value).replace(/\{\{([a-z]+)\}\}/g, (_, key) => {
      if (key === 'page' || key === 'pages') return pageNumbers ? (key === 'page' ? '<span class="pageNumber"></span>' : '<span class="totalPages"></span>') : '';
      return escapeHtml(Object.hasOwn(variables, key) ? variables[key] : '');
    });
    return '<div style="font:9px Arial;color:#50616b;margin:0 14mm;width:100%">' + text + '</div>';
  }
  return { html, options: {
    format: settings.paper ?? 'A4', landscape: settings.orientation === 'landscape', printBackground: true, timeout: 26000,
    displayHeaderFooter: true, headerTemplate: pageText(settings.pdfHeader ?? '{{title}}'),
    footerTemplate: pageText(settings.pdfFooter ?? (pageNumbers ? '{{page}} / {{pages}}' : '')),
    margin: { top:'17mm', bottom:'17mm', left:'14mm', right:'14mm' },
  } };
}

export async function renderBookPrint(browser, book, assets, bucket) {
  if (assets.length > 40 || assets.reduce((bytes, asset) => bytes + asset.bytes, 0) > 8 * 1024 * 1024) {
    throw Object.assign(new Error('Book assets exceed the PDF media limit'), { terminal: true });
  }
  const images = new Map();
  for (const asset of assets) {
    const object = await bucket.get('books/media/' + asset.id);
    if (!object || object.size !== asset.bytes || !['image/png','image/jpeg','image/webp','image/svg+xml'].includes(asset.mime)) {
      throw new Error('A publication asset is unavailable');
    }
    images.set(asset.id, dataImage(asset.mime, await object.arrayBuffer()));
  }
  const { html, options } = await bookPrintDocument(book, images);
  const page = await browser.newPage();
  try {
    await page.setRequestInterception(true);
    page.on('request', request => {
      if (request.url() === 'about:blank' || request.url().startsWith('data:image/')) return request.continue();
      return request.abort();
    });
    await page.setContent(html, { waitUntil: 'domcontentloaded', timeout: 10000 });
    await page.evaluate(async () => {
      await Promise.all(Array.from(document.images, image => image.decode()));
      await document.fonts.ready;
    });
    const pdf = await page.pdf(options);
    if (!Buffer.from(pdf.subarray(0, 5)).equals(Buffer.from('%PDF-'))) throw new Error('PDF export failed');
    return pdf;
  } finally {
    await page.close();
  }
}
