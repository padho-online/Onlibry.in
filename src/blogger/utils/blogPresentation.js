export const RECRUITMENT_CATEGORY = 'Recruitment & Competitive Exams';
export const BLOG_CANONICAL_ORIGIN = 'https://onlibry.in';
export function canonicalBlogUrl(slug) {
  return `${BLOG_CANONICAL_ORIGIN}/blog/${encodeURIComponent(String(slug || ''))}`;
}
export function isRecruitmentBlog(post = {}) {
  if (String(post.id || '').startsWith('rfx_')) return true;
  const tags = post.meta?.tags ?? post.tags ?? '';
  return (Array.isArray(tags) ? tags : String(tags).split(/[,;\n#]+/)).some(tag => {
    const normalized = String(tag).toLowerCase().replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ').trim();
    return /^(?:(?:government |govt |latest )?recruitments?(?: (?:and )?competitive exams?)?|competitive exam(?:s|inations?)?|government jobs?|govt jobs?)$/.test(normalized);
  });
}
export function automaticOgUrl(post = {}, origin = '') {
  const title = String(post.title || post.meta?.title || '').trim();
  if (!title) return '';
  const params = new URLSearchParams({og:'1', title:Array.from(title).slice(0,300).join(''), category:isRecruitmentBlog(post)?'recruitment':'article'});
  return `${origin}/api/render?${params}`;
}
export function effectiveOgUrl(post, origin = '') {
  return String(post?.meta?.ogImage || post?.og_image || '').trim() || automaticOgUrl(post, origin);
}
