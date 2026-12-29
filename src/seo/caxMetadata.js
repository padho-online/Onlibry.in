// CurrentAffairsX-scoped SEO metadata manager.
// It adopts the server-rendered CAX tags in place, updates them on client
// navigation and removes only CAX-scoped tags when leaving Current Affairs.
// Other modules keep their existing global RenderX metadata cleanup.
const ORIGIN = 'https://onlibry.in';
const SELECTOR = 'head [data-cax-renderx]';

function ensureTag(key, tagName) {
  const head = document.head;
  const matches = [...head.querySelectorAll(SELECTOR)].filter(el => el.getAttribute('data-cax-key') === key);
  if (matches.length) {
    const first = matches[0];
    for (const extra of matches.slice(1)) extra.remove();
    return first;
  }
  const el = document.createElement(tagName);
  el.setAttribute('data-cax-renderx', '1');
  el.setAttribute('data-cax-key', key);
  head.appendChild(el);
  return el;
}

function setMeta(key, attr, name, content) {
  const el = ensureTag(key, 'meta');
  el.setAttribute(attr, name);
  el.setAttribute('content', content);
}

function removeKey(key) {
  for (const el of document.head.querySelectorAll(SELECTOR)) {
    if (el.getAttribute('data-cax-key') === key) el.remove();
  }
}

function isoDate(value) {
  if (!value) return '';
  const raw = String(value).trim();
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw) ? raw.replace(' ', 'T') + 'Z' : raw;
  const date = new Date(normalized);
  return Number.isFinite(date.getTime()) ? date.toISOString() : '';
}

export function updateCaxMetadata({
  title = 'Current Affairs',
  description = '',
  canonical = ORIGIN + '/current-affairs',
  image = '',
  article = null,
  robots = ''
}) {
  if (typeof document === 'undefined' || !document.head) return;
  const fullTitle = /\|\s*Onlibry$/.test(title) ? title : `${title} | Onlibry`;
  const titleEl = ensureTag('title', 'title');
  if (titleEl.textContent !== fullTitle) titleEl.textContent = fullTitle;
  setMeta('description', 'name', 'description', description);
  const canonicalEl = ensureTag('canonical', 'link');
  canonicalEl.setAttribute('rel', 'canonical');
  canonicalEl.setAttribute('href', canonical);
  setMeta('og:type', 'property', 'og:type', article ? 'article' : 'website');
  setMeta('og:site_name', 'property', 'og:site_name', 'Onlibry');
  setMeta('og:title', 'property', 'og:title', title);
  setMeta('og:description', 'property', 'og:description', description);
  setMeta('og:url', 'property', 'og:url', canonical);
  setMeta('twitter:card', 'name', 'twitter:card', image ? 'summary_large_image' : 'summary');
  setMeta('twitter:title', 'name', 'twitter:title', title);
  setMeta('twitter:description', 'name', 'twitter:description', description);
  if (image) {
    setMeta('og:image', 'property', 'og:image', image);
    setMeta('twitter:image', 'name', 'twitter:image', image);
  } else {
    removeKey('og:image');
    removeKey('twitter:image');
  }
  const published = isoDate(article?.published);
  const modified = isoDate(article?.updated) || published;
  if (published) setMeta('article:published_time', 'property', 'article:published_time', published);
  else removeKey('article:published_time');
  if (modified) setMeta('article:modified_time', 'property', 'article:modified_time', modified);
  else removeKey('article:modified_time');
  if (robots) setMeta('robots', 'name', 'robots', robots);
  else removeKey('robots');

  const schema = article ? {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: article.title,
    description: article.description,
    ...(image ? { image: [image] } : {}),
    mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
    url: canonical,
    ...(published ? { datePublished: published } : {}),
    ...(modified ? { dateModified: modified } : {}),
    ...(article.category ? { articleSection: article.category } : {}),
    author: { '@type': 'Organization', name: 'Onlibry' },
    publisher: { '@type': 'Organization', name: 'Onlibry', url: ORIGIN }
  } : {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: title,
    description,
    url: canonical,
    isPartOf: { '@type': 'WebSite', name: 'Onlibry', url: ORIGIN + '/' }
  };
  const script = ensureTag('ld+json', 'script');
  script.setAttribute('type', 'application/ld+json');
  script.textContent = JSON.stringify(schema).replace(/</g, '\\u003c');
}

export function clearCaxMetadata() {
  if (typeof document === 'undefined' || !document.head) return;
  for (const el of document.head.querySelectorAll(SELECTOR)) el.remove();
}
