import { renderNumberedSlide, renderTemplate } from '../lib/instagram-template-layout.js';
import { renderLegacyCurrentAffairs } from '../lib/legacy-currentaffairs-layout.js';

function createCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

async function loadImage(url) {
  const source = new Image();
  source.src = await window.loadOnlibryImage(url);
  await source.decode();
  return source;
}

const encode = canvas => canvas.toDataURL('image/jpeg', 0.92).split(',')[1];

export async function renderCarousel({ pack, record, options }) {
  const recipes = [];
  const pages = (options.pages || []).map(page => ({ jpeg: page }));
  const slides = await renderTemplate(pack, record, { ...options, pages, onRecipe: recipe => recipes.push(recipe) }, { createCanvas, loadImage });
  return { images: slides.map(slide => slide.jpeg || encode(slide)), recipes };
}

export async function renderRecipe({ recipe, number, total }) {
  return encode(await renderNumberedSlide(recipe, number, total, loadImage, createCanvas));
}

export async function renderLegacy({ article }) {
  return renderLegacyCurrentAffairs(article, { createCanvas, logo: await loadImage('onlibry-logo') }).map(encode);
}
