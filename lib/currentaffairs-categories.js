export const categoryOf=value=>{const s=String(value||'').trim().toLowerCase();if(/science|technology|innovation|space/.test(s))return 'Science & Technology';if(/environment|climate|energy/.test(s))return 'Environment & Energy';if(/agricultur|farm/.test(s))return 'Agriculture';if(/defen[cs]e|military/.test(s))return 'Defence & Security';if(/international|foreign/.test(s))return 'International Relations';if(/scheme/.test(s))return 'Government Schemes';if(/social|health|education|women|human development/.test(s))return 'Social Development';if(/econom|finance|business/.test(s))return 'Economy';if(/polic|govern|polity/.test(s))return 'Polity & Governance';return 'General Current Affairs';};
export const categories=rows=>[...new Set(rows.map(x=>categoryOf(x.category)))].sort();
export function categoryFromPath(path, rows) {
  if (!path.startsWith('category/')) return '';
  try {
    const name = decodeURIComponent(path.slice(9)).toLowerCase();
    return categories(rows).find(category => category.toLowerCase() === name) || '';
  } catch {
    return '';
  }
}
