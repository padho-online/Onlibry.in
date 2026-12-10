const BASE = 'https://onlibry-main-api.mdhabibul12212141.workers.dev';
const idPattern = /^[a-z0-9][a-z0-9._-]{0,240}$/i;
const text = value => typeof value === 'string' ? value.replace(/<[^>]*>/g, '').trim() : '';
const tagValues = value => {
  try {
    const tags = JSON.parse(value);
    if (Array.isArray(tags)) return tags.map(text).filter(Boolean).slice(0, 12);
    if (tags && typeof tags === 'object') {
      return Object.values(tags).flat().map(text).filter(Boolean).slice(0, 12);
    }
  } catch {
    return text(value).split(',').map(tag=>tag.trim()).filter(Boolean).slice(0, 12);
  }
  return [];
};
async function catalog(path, fetchPublic) {
  const response = await fetchPublic(new URL(path, BASE), {redirect:'error',signal:AbortSignal.timeout(8000)});
  if (!response.ok) throw Error('Catalog service unavailable');
  const data = await response.json();
  if (data.success !== true) throw Error('Invalid catalog response');
  return data;
}
export async function publicCollections(fetchPublic = fetch) {
  const response = await fetchPublic(new URL('/api/collections?view=sitemap',BASE),{
    redirect:'error',signal:AbortSignal.timeout(8000)
  });
  if (response.status===404) return [];
  if (!response.ok) throw Error('Collection sitemap unavailable');
  const payload=await response.json();
  if (!Array.isArray(payload.collections)) throw Error('Invalid collection sitemap');
  return payload.collections.filter(row => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.slug))
    .map(row=>({path:'/files/collections/'+encodeURIComponent(row.slug),updated:row.updated_at}));
}
export async function publicFiles(search, fetchPublic = fetch) {
  const batch = async page => catalog('/api/files?' + new URLSearchParams({page,limit:200,...(search?{search}:{})}), fetchPublic);
  const first = await batch(1);
  const count = Number(first.pagination?.totalPages);
  if (!Number.isInteger(count) || count<0 || count>50) throw Error('Invalid catalog page count');
  const rows = [...first.files];
  for (let page=2;page<=count;page++) rows.push(...(await batch(page)).files);
  return rows.filter(row=>row.status==='active' && row.show_on_website===1 && row.is_premium===0 && idPattern.test(row.id))
    .map(row=>({
      path:'/study-file/'+encodeURIComponent(row.id),
      title:text(row.name),
      description:text(row.description),
      tags:tagValues(row.tags),
      category:text(row.category),
      updated:row.updated_at,
      href:'/viewer/'+encodeURIComponent(row.cloudflare_key || row.id),
      kind:'file'
    }));
}
export async function publicExams(fetchPublic = fetch) {
  const [mock,quiz]=await Promise.all([catalog('/api/mock-tests', fetchPublic),catalog('/api/quizzes', fetchPublic)]);
  return [['mock-test',mock.tests],['quiz',quiz.quizzes]].flatMap(([kind,rows])=>rows
    .filter(row=>row.is_active===1 && row.is_free===1 && idPattern.test(row.id) && text(row.name))
    .map(row=>({
      path:'/practice/'+kind+'/'+encodeURIComponent(row.id),
      title:text(row.display_name)||text(row.name),
      description:[text(row.category),text(row.sub_category),row.duration>0?row.duration+' minutes':''].filter(Boolean).join(' · '),
      category:text(row.category),
      subject:text(row.sub_category),
      updated:row.updated_at,
      href:'/'+kind+'/'+encodeURIComponent(row.name),
      kind
    })));
}

export function catalogCategories(rows) {
  const categories = new Map();
  for (const row of rows) {
    for (const [type,title] of [['category',row.category],['subject',row.subject]]) {
      if (!title) continue;
      const slug = title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
      if (!slug) continue;
      const path = '/study/' + type + '/' + slug;
      if (!categories.has(path)) categories.set(path,{path,title,items:[]});
      categories.get(path).items.push(row);
    }
  }
  return [...categories.values()];
}
