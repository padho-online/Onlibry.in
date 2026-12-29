// Canonical Current Affairs categories. The first matching rule wins, so this
// table is also the single source of truth for SQL category filters.
const RULES=[
  ['Science & Technology',/science|technology|innovation|space/],
  ['Environment & Energy',/environment|climate|energy/],
  ['Agriculture',/agricultur|farm/],
  ['Defence & Security',/defen[cs]e|military/],
  ['International Relations',/international|foreign/],
  ['Government Schemes',/scheme/],
  ['Social Development',/social|health|education|women|human development/],
  ['Economy',/econom|finance|business/],
  ['Polity & Governance',/polic|govern|polity/],
  ['General Current Affairs',null]
];
export const CATEGORY_NAMES=RULES.map(([name])=>name);
export const ALL_CATEGORIES=[...CATEGORY_NAMES].sort();
const PATTERNS=RULES.slice(0,-1).map(([name,re])=>({name,pattern:re.source}));
export const categoryOf=value=>{
  const s=String(value||'').trim().toLowerCase();
  for(const [name,re] of RULES)if(re&&re.test(s))return name;
  return 'General Current Affairs';
};
export const categories=rows=>[...new Set(rows.map(x=>categoryOf(x.category)))].sort();
export const isValidCategory=value=>CATEGORY_NAMES.includes(String(value||'').trim());
export function categoryFromPath(path, rows=[]) {
  if (!path.startsWith('category/')) return '';
  try {
    const name = decodeURIComponent(path.slice(9)).toLowerCase();
    const available=rows.length?categories(rows):ALL_CATEGORIES;
    return available.find(category => category.toLowerCase() === name) || '';
  } catch {
    return '';
  }
}
// SQLite expression matching categoryOf() for server-side category filters.
// The generated expression evaluates the same ordered regex rules without
// requiring a denormalised category column or historical backfill.
export function categorySQL(column='a.category') {
  let sql=`CASE`;
  for(const {name,pattern} of PATTERNS){
    // SQLite has no regexp function by default. Translate the small fixed rule
    // set into equivalent LIKE clauses over lower-cased categories.
    sql+=` WHEN ${categoryLikeSQL(column,pattern)} THEN '${name.replace(/'/g,"''")}'`;
  }
  return sql+` ELSE 'General Current Affairs' END`;
}
function categoryLikeSQL(column, pattern){
  const c=`lower(COALESCE(${column},''))`;
  const sets={
    'science|technology|innovation|space': `(${c} LIKE '%science%' OR ${c} LIKE '%technology%' OR ${c} LIKE '%innovation%' OR ${c} LIKE '%space%')`,
    'environment|climate|energy': `(${c} LIKE '%environment%' OR ${c} LIKE '%climate%' OR ${c} LIKE '%energy%')`,
    'agricultur|farm': `(${c} LIKE '%agricultur%' OR ${c} LIKE '%farm%')`,
    'defen[cs]e|military': `(${c} LIKE '%defence%' OR ${c} LIKE '%defense%' OR ${c} LIKE '%military%')`,
    'international|foreign': `(${c} LIKE '%international%' OR ${c} LIKE '%foreign%')`,
    'scheme': `${c} LIKE '%scheme%'`,
    'social|health|education|women|human development': `(${c} LIKE '%social%' OR ${c} LIKE '%health%' OR ${c} LIKE '%education%' OR ${c} LIKE '%women%' OR ${c} LIKE '%human development%')`,
    'econom|finance|business': `(${c} LIKE '%econom%' OR ${c} LIKE '%finance%' OR ${c} LIKE '%business%')`,
    'polic|govern|polity': `(${c} LIKE '%polic%' OR ${c} LIKE '%govern%' OR ${c} LIKE '%polity%')`
  };
  return sets[pattern]||'0';
}
