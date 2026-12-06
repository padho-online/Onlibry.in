const CATEGORY_RULES = [
  { category: 'CPGET', pattern: /\bcpget\b/i },
  { category: 'CUET PG', pattern: /\bcuet\b/i },
  { category: 'UPSC & Civil Services', pattern: /\b(upsc|ias|ips|prelims|csat|civil\s*services)\b/i },
  { category: 'SSC & Central Exams', pattern: /\b(ssc|cgl|chsl|mts|cpo|gd\s*constable)\b/i },
  { category: 'Banking & Finance', pattern: /\b(ibps|sbi|rbi|nabard|bank(?:ing)?|po\b|clerk\b)\b/i },
  { category: 'Railways (RRB)', pattern: /\b(rrb|ntpc|railway|group\s*d|alp)\b/i },
  { category: 'Teaching (TET / CTET)', pattern: /\b(ctet|tet|dsc|trt|bed|b\.ed|pedagogy)\b/i },
  { category: 'State PSC', pattern: /\b(tspsc|appsc|psc|group[\s-]*[1234])\b/i },
  { category: 'Data Science & CS', pattern: /\b(data\s*science|computer|python|java|sql|dbms|machine\s*learning|ai\b|coding|algorithm)\b/i },
  { category: 'Economics & Commerce', pattern: /\b(economics|commerce|accounting|finance|microeconomics|macroeconomics|gst)\b/i },
  { category: 'History & Polity', pattern: /\b(history|polity|constitution|indian\s*national|mughal|modern\s*india|civics)\b/i },
  { category: 'Science & Math', pattern: /\b(physics|chemistry|biology|mathematics|math|calculus|algebra|statistics|botany|zoology)\b/i },
  { category: 'English & Reasoning', pattern: /\b(english|grammar|vocabulary|comprehension|reasoning|aptitude|logical)\b/i },
  { category: 'Current Affairs & GK', pattern: /\b(current\s*affairs|gk|general\s*knowledge|quiz\s*battle|sunday|weekly|monthly)\b/i }
];

const SUBCATEGORY_RULES = [
  { sub: 'Data Science', pattern: /\bdata\s*science\b/i },
  { sub: 'Computer Science', pattern: /\b(computer|cs\b|it\b|programming|dbms|os\b)\b/i },
  { sub: 'History', pattern: /\bhistory\b/i },
  { sub: 'Economics', pattern: /\beconomics\b/i },
  { sub: 'English', pattern: /\benglish\b/i },
  { sub: 'Polity', pattern: /\b(polity|constitution)\b/i },
  { sub: 'Mathematics & Stats', pattern: /\b(math|mathematics|statistics|aptitude)\b/i },
  { sub: 'General Studies', pattern: /\b(general\s*studies|gs\b|gk\b|general\s*knowledge)\b/i },
  { sub: 'Current Affairs', pattern: /\b(current\s*affairs|sunday|battle)\b/i },
  { sub: 'Science', pattern: /\b(physics|chemistry|biology|science)\b/i }
];

const GENERIC_CATEGORIES = new Set(['', 'general', 'uncategorized', 'other', 'misc', 'all']);

export function categorizePaper(paper) {
  const haystack = `${paper.displayName || ''} ${paper.originalName || ''} ${paper.sheetName || ''}`;
  const rawCat = String(paper.category || '').trim();
  let autoCategory = rawCat;

  if (GENERIC_CATEGORIES.has(rawCat.toLowerCase())) {
    const matched = CATEGORY_RULES.find((r) => r.pattern.test(haystack));
    autoCategory = matched ? matched.category : 'General Practice';
  }

  let autoSubCategory = String(paper.subCategory || '').trim();
  if (!autoSubCategory) {
    const subMatch = SUBCATEGORY_RULES.find((r) => r.pattern.test(haystack));
    if (subMatch && subMatch.sub.toLowerCase() !== autoCategory.toLowerCase()) {
      autoSubCategory = subMatch.sub;
    }
  }

  const yearMatch = /\b(202[0-9])\b/.exec(haystack);
  const shiftMatch = /\b(shift\s*\d+|part[\s-]*[a-z0-9-]+)\b/i.exec(haystack);

  return {
    ...paper,
    autoCategory,
    autoSubCategory,
    yearTag: yearMatch ? yearMatch[1] : null,
    partTag: shiftMatch ? shiftMatch[1].replace(/\s+/g, ' ').trim() : null
  };
}

export function readLocalAttemptMeta(originalName, kind = 'mock') {
  if (typeof window === 'undefined' || !originalName) return { inProgress: null, lastResult: null };
  const prefix = kind === 'quiz' ? 'quiz' : 'exam';
  let inProgress = null;
  let lastResult = null;
  try {
    const progRaw = localStorage.getItem(`${prefix}_progress_${originalName}`);
    if (progRaw) {
      const parsed = JSON.parse(progRaw);
      const answeredCount = parsed?.answers ? Object.keys(parsed.answers).length : 0;
      inProgress = { answeredCount, startTime: parsed?.startTime || null };
    }
  } catch { /* ignore */ }
  try {
    const resRaw = localStorage.getItem(`${prefix}_result_${originalName}`);
    if (resRaw) {
      const parsed = JSON.parse(resRaw);
      if (parsed && typeof parsed.totalQuestions === 'number') {
        lastResult = { correct: parsed.score || 0, total: parsed.totalQuestions };
      }
    }
  } catch { /* ignore */ }
  return { inProgress, lastResult };
}

export function buildCategorySummary(papers) {
  const counts = new Map();
  for (const p of papers) {
    const cat = p.autoCategory || p.category || 'General Practice';
    const entry = counts.get(cat) || { name: cat, total: 0, free: 0, subCategories: new Set() };
    entry.total += 1;
    if (p.isFree) entry.free += 1;
    if (p.autoSubCategory) entry.subCategories.add(p.autoSubCategory);
    counts.set(cat, entry);
  }
  return [...counts.values()]
    .map((e) => ({ ...e, subCategories: [...e.subCategories].sort() }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

export function groupPapersByCategory(papers) {
  const groups = new Map();
  for (const paper of papers) {
    const cat = paper.autoCategory || paper.category || 'General Practice';
    if (!groups.has(cat)) groups.set(cat, []);
    groups.get(cat).push(paper);
  }
  return [...groups.entries()]
    .map(([category, items]) => ({
      category,
      items,
      freeCount: items.filter((i) => i.isFree).length
    }))
    .sort((a, b) => b.items.length - a.items.length || a.category.localeCompare(b.category));
}
