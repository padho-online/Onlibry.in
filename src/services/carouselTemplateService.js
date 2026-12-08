import {richCarouselPlan} from '../../lib/instagram-rich-carousel.js';
import { articleSections, carouselPlan as planSections, sectionVisibility, slideForEntry, visibleSlide } from '../../lib/instagram-section-plan.js';
export { articleSections };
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

export async function resolveRenderTemplate(library, kind, id) {
  const selected = resolveTemplate(library, kind, id);
  if (!selected) throw Error('Choose a saved template first');
  const pack = await templateRequest(null, selected.id);
  if (pack.archived) throw Error('Selected template is unavailable or archived');
  return pack;
}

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

export function carouselPlan(pack, sections, pages=[], record={}){
  return planSections(pack,sections,pages,recordData(record));
}

export async function prepareRichCarousel(pack, sections, record) {
  await ensureTemplateFonts();
  const context = document.createElement('canvas').getContext('2d');
  return richCarouselPlan(pack, sections, recordData(record), context);
}

export async function removeRenderedSlide(pack, record, plan, slides, index) {
  if (slides.length < 2 || !slides[index]) throw Error('Keep at least one slide in the carousel.');
  const nextPlan = plan.filter((_, position) => position !== index);
  const nextSlides = await renderPlan(pack, record, nextPlan);
  releaseSlides(slides);
  return { plan: nextPlan, slides: nextSlides };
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
  const slide = visibleSlide(slideForEntry(pack,entry),sectionVisibility(pack));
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
    articleBody: entry.articleBody,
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
