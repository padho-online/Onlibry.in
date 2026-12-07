import { categories, HEIGHT, paintSlide, templateImageUrl, WIDTH } from '../../lib/instagram-template.js';
import { auth } from '../config/firebase';
import logoAsset from '../assets/logo.png';
import regularFont from 'pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf?url';
import boldFont from 'pdfjs-dist/standard_fonts/LiberationSans-Bold.ttf?url';

// Shared browser renderer for every carousel studio. A saved template pack is
// always the source of truth: the studios only provide article data, section
// order and exam PDF pages. Nothing here relies on the old hardcoded canvases.

let fontsPromise;
export function ensureTemplateFonts() {
  fontsPromise ??= Promise.all([[regularFont, 'normal'], [boldFont, 'bold']].map(async ([url, weight]) => {
    const face = new FontFace('OnlibrySans', 'url(' + url + ')', { weight });
    document.fonts.add(await face.load());
  })).catch(error => {
    fontsPromise = undefined;
    throw error;
  });
  return fontsPromise;
}

export async function templateRequest(body, id) {
  if (!auth.currentUser) throw Error('Admin login required');
  const token = await auth.currentUser.getIdToken();
  const url = new URLSearchParams({ action: 'templates', ...(id ? { id } : {}) });
  const response = await fetch('/api/instagram-autorender?' + url, {
    cache: 'no-store',
    headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { method: 'POST', body: JSON.stringify(body) } : {})
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw Error(result?.error || 'Template request failed');
  return result.data;
}

export function loadAsset(url) {
  if (url === 'onlibry-logo') url = logoAsset;
  else if (!templateImageUrl(url)) return Promise.reject(Error('Image host is unsupported'));
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => reject(Error('Image could not be loaded'));
    image.src = url;
  });
}

export function templateOptions(library) {
  return (library?.packs || []).filter(pack => !pack.archived);
}

// Explicit template wins; otherwise the category assignment, the global
// assignment and finally the first active template are used, in that order.
export function resolveTemplate(library, kind, explicitId) {
  const packs = library?.packs || [];
  const selection = library?.selection || {};
  const usable = id => packs.find(pack => pack.id === id && !pack.archived);
  if (explicitId) {
    const pack = usable(explicitId);
    if (!pack) throw Error('Selected template is unavailable or archived');
    return pack;
  }
  return usable(selection.categories?.[kind]) || usable(selection.global) || usable(packs.find(pack => !pack.archived && pack.id)?.id) || null;
}

const clamp = (value, max) => String(value ?? '').slice(0, max);

export function recordData(record = {}) {
  return {
    title: record.title,
    description: record.description || record.excerpt || '',
    category: categories[record.category] || record.category || categories[record.kind] || categories.manual,
    date: record.published || record.date || '',
    source: record.source || '',
    vacancies: record.vacancies || '',
    last_date: record.last_date || '',
    organization: record.organization || record.university || '',
    article_image: record.article_image || record.image || '',
    article_featured_image: record.article_featured_image || record.coverImage || '',
    article_thumbnail: record.article_thumbnail || record.thumbnail || '',
    article_original_image: record.article_original_image || record.originalImage || '',
    pib_image: record.pib_image || '',
    website: 'onlibry.in',
    logo: 'onlibry-logo',
    qr_code: ''
  };
}

export function sectionRole(heading) {
  if (/eligib|qualif|age limit/i.test(heading)) return 'eligibility';
  if (/date|deadline/i.test(heading)) return 'dates';
  if (/fees?|charges?/i.test(heading)) return 'fees';
  return 'content';
}

export function articleSections(blocks, limit = 460) {
  const sections = [];
  for (const block of blocks) {
    const content = clamp(String(block.content || '').replace(/\s+/g, ' ').trim(), 12000);
    if (!content) continue;
    let rest = content;
    while (rest.length > limit) {
      const split = rest.lastIndexOf(' ', limit);
      const end = split > 0 ? split : limit;
      sections.push({ heading: clamp(block.heading, 200), content: rest.slice(0, end), role: sectionRole(block.heading) });
      rest = rest.slice(end).trimStart();
    }
    if (rest) sections.push({ heading: clamp(block.heading, 200), content: rest, role: sectionRole(block.heading) });
  }
  return sections;
}

export function carouselPlan(pack, sections = [], pages = []) {
  const middle = pages.length
    ? pages.map(page => ({ type: 'page', page }))
    : sections.map(section => ({
        type: 'template',
        role: pack?.slides?.[section.role] ? section.role : 'content',
        heading: section.heading,
        content: section.content
      }));
  if (middle.length > pack.maxSlides - 2) {
    throw Error('The article has more slides than this template allows (' + (pack.maxSlides - 2) + ' content slides). Remove sections or choose a template with a higher slide limit.');
  }
  return [{ type: 'template', role: 'cover' }, ...middle, { type: 'template', role: 'closing' }];
}

function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('JPEG generation failed')), 'image/jpeg', 0.92);
  });
}

export async function renderPlanItem(pack, record, plan, index) {
  const entry = plan[index];
  if (!entry) throw Error('Slide not found');
  if (entry.type === 'page') {
    const page = entry.page;
    const canvas = page?.canvas || (typeof page?.getContext === 'function' ? page : undefined);
    const blob = page?.blob || await canvasToBlob(canvas);
    return { canvas, blob, role: 'page', url: URL.createObjectURL(blob) };
  }
  const slide = pack.slides[entry.role];
  if (!slide) throw Error('Template is missing the ' + entry.role + ' slide');
  await ensureTemplateFonts();
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext('2d');
  const data = {
    ...recordData(record),
    heading: entry.heading,
    content: entry.content,
    slide_number: index + 1,
    total_slides: plan.length
  };
  await paintSlide(context, slide, data, loadAsset);
  const blob = await canvasToBlob(canvas);
  return { canvas, blob, role: entry.role, url: URL.createObjectURL(blob) };
}

export async function renderPlan(pack, record, plan, onProgress) {
  const slides = [];
  for (let index = 0; index < plan.length; index += 1) {
    onProgress?.('Rendering slide ' + (index + 1) + ' / ' + plan.length);
    slides.push(await renderPlanItem(pack, record, plan, index));
  }
  return slides;
}

export function releaseSlides(slides) {
  for (const slide of slides || []) {
    if (slide?.url?.startsWith('blob:')) URL.revokeObjectURL(slide.url);
  }
}

export async function uploadCarouselSlide(slide, name = 'slide') {
  if (!slide?.blob) throw Error('Render the slide before uploading');
  const cloud = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || 'djnwoi3hk';
  if (!/^[\w-]+$/.test(cloud)) throw Error('Invalid Cloudinary cloud');
  const form = new FormData();
  form.append('file', slide.blob, name + '.jpg');
  form.append('upload_preset', 'onlibry_blog');
  form.append('folder', 'onlibry-instagram');
  const response = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, { method: 'POST', body: form });
  const json = await response.json().catch(() => ({}));
  if (!response.ok || !json.secure_url) throw Error(json.error?.message || 'Cloudinary upload failed');
  const url = new URL(json.secure_url);
  if (url.hostname !== 'res.cloudinary.com') throw Error('Unexpected image host');
  return json.secure_url.replace('/image/upload/', '/image/upload/c_fill,w_1080,h_1350,f_jpg,q_90/');
}

export async function uploadCarousel(slides, prefix = 'slide', onProgress) {
  const urls = [];
  for (const [index, slide] of slides.entries()) {
    onProgress?.('Uploading slide ' + (index + 1) + ' / ' + slides.length);
    urls.push(await uploadCarouselSlide(slide, prefix + '-' + (index + 1)));
  }
  return urls;
}

export function composeMeta(pack, plan) {
  return {
    templateId: pack?.id || '',
    templateName: pack?.name || '',
    templateRevision: pack?.revision || '',
    slideRoles: plan.map(entry => entry.type === 'page' ? 'page' : entry.role)
  };
}
