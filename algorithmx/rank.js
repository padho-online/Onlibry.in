export const DAY = 86400000;
export const homeSections = ['learning','recent','recommended','trending','interests','latest'];
export const defaults = {
  enabled: false, home: true, files: true, viewer: true, reading: true, recent: true, trending: true,
  homeSections, hiddenSections: [],
  mode: 'automatic', category: '', limit: 6, halfLife: 14, diversity: 2, cacheSeconds: 120,
  weights: {interest:35, recent:20, popularity:15, freshness:10, quality:10, learning:5, discovery:5},
  activity: {file_view:2,file_read:5,file_saved:8,file_unsaved:-8,file_purchased:12,
    mock_test_completed:10,quiz_completed:6,mock_start:1,quiz_start:1,blog_view:2,current_affairs_view:2,article_open:2,article_read:4,
    reading_progress:1,category_explored:2,category_search:3,recommendation_click:2,not_interested:-10,
    book_read:5,collection_open:2,collection_revisit:4,collection_read:5,collection_saved:8,collection_unsaved:-8}
};
export const decay = (age, days) => 2 ** (-Math.max(0, age) / (DAY * days));
export const keyOf = item => item.type + ':' + item.id;
export function settings(input = {}) {
  const result = structuredClone(defaults);
  for (const key of Object.keys(result)) {
    if (typeof result[key] === 'boolean' && typeof input[key] === 'boolean') result[key] = input[key];
  }
  for (const [key,min,max] of [['limit',1,16],['halfLife',1,90],['diversity',1,16],['cacheSeconds',15,600]]) {
    if (Number.isInteger(input[key]) && input[key]>=min && input[key]<=max) result[key]=input[key];
  }
  for (const group of ['weights','activity']) {
    for (const key of Object.keys(result[group])) {
      const value = input[group]?.[key];
      if (Number.isFinite(value) && value >= (group==='activity' ? -20 : 0) && value <= 100) result[group][key]=value;
    }
  }
  if (Array.isArray(input.homeSections)) result.homeSections=[...new Set([...input.homeSections.filter(x=>homeSections.includes(x)),...homeSections])];
  if (Array.isArray(input.hiddenSections)) result.hiddenSections=[...new Set(input.hiddenSections.filter(x=>homeSections.includes(x)))];
  if (['manual','automatic','hybrid'].includes(input.mode)) result.mode=input.mode;
  if (typeof input.category==='string') result.category=input.category.trim().slice(0,80);
  return result;
}
const norm = text => String(text || '').trim().toLowerCase();
export const labels = item => [...new Set([item.category,...(item.tags || []).slice(0,8)].map(norm).filter(Boolean))];

/**
 * Filter duplicate recommendations using canonical IDs, source keys, and
 * normalized title matches within the same category/course.
 * Genuine same-title resources in different categories/universities are preserved.
 * Catalogue records are never modified or deleted.
 */
export function deduplicateRecommendations(items) {
  const seenCanonical = new Set();
  const seenSource = new Set();
  const seenTitles = new Set();
  const result = [];

  for (const item of items) {
    const type = item.type || 'file';

    // 1. Canonical content-ID dedupe
    const canonical = item.canonicalId || item.originalId;
    if (canonical) {
      const canonicalKey = `${type}:canonical:${canonical}`;
      if (seenCanonical.has(canonicalKey)) continue;
      seenCanonical.add(canonicalKey);
    }

    // 2. Reliable source duplicate detection (Cloudflare storage key or article slug)
    if (item.cloudflareKey) {
      const cfKey = `${type}:cf:${item.cloudflareKey}`;
      if (seenSource.has(cfKey)) continue;
      seenSource.add(cfKey);
    }
    if (item.slug) {
      const slugKey = `${type}:slug:${item.slug}`;
      if (seenSource.has(slugKey)) continue;
      seenSource.add(slugKey);
    }

    // 3. Title similarity within the same category or university
    const rawTitle = item.name || item.title || '';
    const cleanTitle = norm(rawTitle)
      .replace(/\.(pdf|docx|zip|epub|html?)$/i, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    if (cleanTitle.length >= 6) {
      const scopeKey = norm(item.category || item.course || item.university || '');
      const titleKey = `${type}:${scopeKey}:${cleanTitle}`;
      if (seenTitles.has(titleKey)) continue;
      seenTitles.add(titleKey);
    }

    result.push(item);
  }
  return result;
}

export function rank(items, events, trends, config, {now=Date.now(), hidden=new Set(), related, signalCatalog=items}={}) {
  const interests = new Map(), recent = new Map(), types = new Map(), short = new Map(), seen = new Set();
  const byKey = new Map(items.map(item=>[keyOf(item),item]));
  const source=new Map(signalCatalog.map(item=>[keyOf(item),item]));
  for (const event of events) {
    const item = source.get(keyOf(event));
    const signal = keyOf(event) + ':' + event.event;
    const category=event.type==='category' ? norm(event.id) : '';
    if ((!item && !category) || seen.has(signal)) continue;
    seen.add(signal);
    const value=(config.activity[event.event] || 0)*decay(now-event.at,config.halfLife);
    if (item) recent.set(keyOf(item),(recent.get(keyOf(item)) || 0)+value);
    const attributes=item ? labels(item) : [category];
    for (const label of attributes) {
      interests.set(label,(interests.get(label)||0)+value);
      short.set(label,(short.get(label)||0)+(config.activity[event.event]||0)*decay(now-event.at,Math.min(7,config.halfLife)));
    }
    if (item) types.set(item.type,(types.get(item.type)||0)+value);
  }
  const relatedLabels = new Set(related ? labels(related) : []);
  const unit = value => Math.min(1,Math.max(0,value));
  const ranked = [...byKey.values()].filter(item=>!hidden.has(keyOf(item)) && keyOf(item)!==keyOf(related || {})).map(item=>{
    const tags=labels(item);
    const interest=unit((Math.max(0,...tags.map(tag=>interests.get(tag)||0))+Math.min(3,Math.max(0,types.get(item.type)||0)*0.15))/15);
    const popularity=unit((trends.get(keyOf(item))||0)/10);
    const parts={interest,recent:unit(Math.max(0,...tags.map(tag=>short.get(tag)||0))/25),
      popularity,freshness:item.created ? decay(now-item.created,30) : 0,
      quality:unit((Number(Boolean(item.category))+Number(item.tags?.length>0))/2),
      learning:Number(tags.some(tag=>relatedLabels.has(tag))),discovery:Number(!recent.has(keyOf(item)))};
    const reason=parts.learning ? 'Related to this resource' : tags.some(tag=>(interests.get(tag)||0)>0) ? 'Based on your interests' :
      popularity>0 ? 'Popular among students' : '';
    const score=Object.entries(parts).reduce((n,[k,v])=>n+v*config.weights[k],0)
      - (recent.get(keyOf(item))>0 ? 8 : 0) + parts.learning*(related ? 35 : 0);
    return {...item,score,reason};
  }).sort((a,b)=>b.score-a.score || keyOf(a).localeCompare(keyOf(b)));

  const deduplicated = deduplicateRecommendations(ranked);
  const counts=new Map(), diverse=[], rest=[];
  for (const item of deduplicated) {
    const group=norm(item.category)||item.type;
    const count=counts.get(group)||0;
    if (count>=config.diversity) rest.push(item);
    else { counts.set(group,count+1); diverse.push(item); }
  }
  return [...diverse,...rest].slice(0,config.limit);
}
