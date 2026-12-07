// Commercial instruction -> validated plan/package draft.
// Gemini is the primary translator. A deterministic local parser keeps the
// admin workflow usable when Gemini is temporarily unavailable, and the two
// results are merged so an explicit price/validity in the instruction is never
// lost if the model omits it.

const DEFAULT_MODEL = 'gemini-2.5-flash';
const VALIDITY_UNITS = ['days', 'months', 'years', 'lifetime'];
const PLAN_TYPES = ['custom', 'category', 'complete', 'all_website'];

const proposalSchema = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    description: { type: 'string' },
    clarification: { type: 'string' },
    selling_price: { type: 'number' },
    original_price: { type: 'number' },
    validity_duration: { type: 'integer' },
    validity_unit: { type: 'string', enum: VALIDITY_UNITS },
    plan_type: { type: 'string', enum: PLAN_TYPES },
    category: { type: 'string' },
    packageNames: { type: 'array', items: { type: 'string' } },
    contentNames: { type: 'array', items: { type: 'string' } },
    ad_free_benefits: { type: 'boolean' },
    download_permissions: { type: 'boolean' },
    benefits: {
      type: 'object',
      properties: {
        file: { type: 'boolean' },
        mock: { type: 'boolean' },
        quiz: { type: 'boolean' },
        ad_free: { type: 'boolean' },
        download: { type: 'boolean' }
      }
    },
    status: { type: 'string', enum: ['active', 'inactive', 'archived'] },
    visibility: { type: 'string', enum: ['public', 'hidden'] },
    is_featured: { type: 'boolean' },
    popular_label: { type: 'string' },
    terms_conditions: { type: 'string' }
  },
  propertyOrdering: [
    'name', 'description', 'selling_price', 'original_price', 'validity_duration',
    'validity_unit', 'plan_type', 'category', 'packageNames', 'contentNames',
    'benefits', 'ad_free_benefits', 'download_permissions', 'status',
    'visibility', 'is_featured', 'popular_label', 'terms_conditions', 'clarification'
  ]
};

const benefitLabels = {
  file: 'Premium PDF reading',
  mock: 'Paid mock tests',
  quiz: 'Paid quizzes'
};

const normalize = value => typeof value === 'string'
  ? value.trim().normalize('NFKC').toLowerCase()
  : '';

function apiKey() {
  return process.env.GEMINI_API_KEY || process.env.GOOGLE_GEMINI_API_KEY || '';
}

function modelName() {
  const configured = String(process.env.GEMINI_MODEL || '').trim();
  return /^gemini-[a-z0-9.-]+$/i.test(configured) ? configured : DEFAULT_MODEL;
}

export function geminiConfigured() {
  return Boolean(apiKey());
}

function resolveContentPackage(packages, requested) {
  const scopes = ['file', 'mock', 'quiz'].filter(type => requested[type] === true);
  return packages.filter(pkg => {
    const content = pkg.included_content;
    if (!Array.isArray(content) || content.length !== scopes.length) return false;
    if (!scopes.every(type => content.some(item => item.type === type && item.id === '*'))) return false;
    if (pkg.excluded_content?.length) return false;
    if (typeof requested.ad_free === 'boolean' && Boolean(pkg.ad_free_benefits) !== requested.ad_free) return false;
    if (typeof requested.download === 'boolean' && Boolean(pkg.download_permissions) !== requested.download) return false;
    return true;
  });
}

export function validateProposal(kind, draft, options) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw Error('Invalid proposal');
  const patch = {};
  for (const [field, limit] of [['name', 120], ['description', 800], ['popular_label', 80], ['terms_conditions', 2000]]) {
    if (typeof draft[field] === 'string' && draft[field].trim()) patch[field] = draft[field].trim().slice(0, limit);
  }
  for (const field of ['selling_price', 'original_price', 'validity_duration']) {
    const value = draft[field];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1000000 &&
        (field !== 'validity_duration' || (Number.isInteger(value) && value >= 1 && value <= 3650))) {
      patch[field] = value;
    }
  }
  if (VALIDITY_UNITS.includes(draft.validity_unit)) patch.validity_unit = draft.validity_unit;
  if (['active', 'inactive', 'archived'].includes(draft.status)) patch.status = draft.status;
  if (['public', 'hidden'].includes(draft.visibility)) patch.visibility = draft.visibility;
  if (typeof draft.is_featured === 'boolean') patch.is_featured = draft.is_featured;

  const unresolved = [];
  const find = (items, name) => {
    const wanted = normalize(name);
    if (!wanted) return null;
    const match = items.filter(item => normalize(item.name) === wanted);
    if (match.length === 1) return match[0];
    if (match.length > 1) {
      unresolved.push('Ambiguous item: ' + String(name).trim().slice(0, 120));
    } else {
      unresolved.push(String(name).trim().slice(0, 120));
    }
    return null;
  };
  const items = (input, candidates, map) => {
    if (!Array.isArray(input) || input.length > 100) return undefined;
    const matches = input.map(name => find(candidates, name));
    return matches.every(Boolean) ? [...new Set(matches)].map(map) : undefined;
  };

  if (kind === 'plan') {
    if (PLAN_TYPES.includes(draft.plan_type)) patch.plan_type = draft.plan_type;
    if (typeof draft.category === 'string' && draft.category.trim()) {
      const category = find(options.categories.map(name => ({ name })), draft.category);
      if (category) patch.category = category.name;
    }
    const ids = items(draft.packageNames, options.packages, item => item.id);
    if (ids) patch.packageIds = ids;

    const requested = draft.benefits;
    if (requested && typeof requested === 'object' && !Array.isArray(requested)) {
      const exactPackages = resolveContentPackage(options.packages, requested);
      if (!ids?.length) {
        if (exactPackages.length === 1) {
          patch.plan_type = 'custom';
          patch.packageIds = [exactPackages[0].id];
          const scopes = ['file', 'mock', 'quiz'].filter(type => requested[type] === true);
          patch.included_benefits = scopes.map(type => benefitLabels[type]);
          if (requested.ad_free) patch.included_benefits.push('Ad-free access');
          if (requested.download) patch.included_benefits.push('PDF downloading');
          patch.excluded_benefits = requested.download === false ? ['PDF downloading'] : [];
        } else if (exactPackages.length > 1) {
          unresolved.push('Multiple packages match these benefits; choose one');
        } else if (['file', 'mock', 'quiz'].some(type => requested[type] === true)) {
          unresolved.push('No active package covers exactly these benefits');
        }
      }
    }
  } else if (kind === 'package') {
    for (const field of ['ad_free_benefits', 'download_permissions']) {
      if (typeof draft[field] === 'boolean') patch[field] = draft[field];
    }
    if (['static', 'dynamic'].includes(draft.inclusion_mode)) patch.inclusion_mode = draft.inclusion_mode;
    const selected = items(draft.contentNames, options.content, ({ type, id }) => ({ type, id }));
    if (selected) patch.included_content = selected;
  }

  return {
    patch,
    unresolved: [...new Set(unresolved)],
    clarification: typeof draft.clarification === 'string' ? draft.clarification.trim().slice(0, 300) : ''
  };
}

// ---------------------------------------------------------------------------
// Deterministic instruction parser (English, Hindi, Hinglish)
// ---------------------------------------------------------------------------

function priceNumber(raw) {
  const value = String(raw || '').replace(/,/g, '');
  const match = value.match(/(\d+(?:\.\d+)?)\s*(k|lakh|lac)?/i);
  if (!match) return null;
  const base = Number(match[1]);
  if (!Number.isFinite(base)) return null;
  const suffix = (match[2] || '').toLowerCase();
  const factor = suffix === 'k' ? 1000 : suffix === 'lakh' || suffix === 'lac' ? 100000 : 1;
  const result = base * factor;
  return result >= 0 && result <= 1000000 ? result : null;
}

function parseMoney(prompt, keywords) {
  const source = String(prompt || '');
  for (const keyword of keywords) {
    const re = new RegExp(keyword + '\\s*[:=]?\\s*(?:rs\\.?|inr|\\u20b9)?\\s*([0-9][0-9,]*(?:\\.\\d+)?\\s*(?:k|lakh|lac)?)', 'i');
    const match = source.match(re);
    if (match) {
      const value = priceNumber(match[1]);
      if (value !== null) return value;
    }
  }
  const currency = source.match(/(?:\u20b9|rs\.?|inr)\s*([0-9][0-9,]*(?:\.\d+)?\s*(?:k|lakh|lac)?)/i);
  return currency ? priceNumber(currency[1]) : null;
}

function parseValidity(prompt) {
  const source = String(prompt || '');
  if (/(lifetime|life\s*time|permanent|zindagi\s*bhar|hamesha|आजीवन|जीवन\s*भर|लाइफटाइम|हमेशा)/i.test(source)) {
    return { validity_unit: 'lifetime', validity_duration: 1 };
  }
  const hours = source.match(/(\d+)\s*(?:hour|hours|hrs?|ghant[ae]|ghante|घंटे|घंटा|घंटों)/i);
  if (hours) return { validity_unit: 'days', validity_duration: Math.max(1, Math.ceil(Number(hours[1]) / 24)) };
  const weeks = source.match(/(\d+)\s*(?:week|weeks|hafte|haft[ae]|हफ्ते|हफ़्ते|सप्ताह)/i);
  if (weeks) return { validity_unit: 'days', validity_duration: Math.max(1, Number(weeks[1]) * 7) };
  const days = source.match(/(\d+)\s*(?:day|days|din|dino|roz|दिन|दिनों)/i);
  if (days) return { validity_unit: 'days', validity_duration: Math.max(1, Number(days[1])) };
  const months = source.match(/(\d+)\s*(?:month|months|mahin[ae]|mah|महीने|महीना|महीनों|माह)/i);
  if (months) return { validity_unit: 'months', validity_duration: Math.max(1, Number(months[1])) };
  const years = source.match(/(\d+)\s*(?:year|years|saal|sal|साल|वर्ष)/i);
  if (years) return { validity_unit: 'years', validity_duration: Math.max(1, Number(years[1])) };
  return null;
}

function quotedName(prompt) {
  const match = String(prompt || '').match(/["'\u201c\u201d]([^"'\u201c\u201d]{3,120})["'\u201c\u201d]/);
  return match ? match[1].trim() : '';
}

function labelledText(prompt, labels) {
  for (const label of labels) {
    const match = String(prompt || '').match(new RegExp(label + '\\s*[:=\\-]\\s*([^\\n,;]{2,160})', 'i'));
    if (match) return match[1].trim();
  }
  return '';
}

function findCategory(prompt, categories) {
  const source = normalize(prompt);
  return [...categories]
    .filter(Boolean)
    .sort((a, b) => String(b).length - String(a).length)
    .find(name => source.includes(normalize(name))) || '';
}

function findPackageNames(prompt, packages) {
  const source = normalize(prompt);
  return [...packages]
    .filter(pkg => pkg.status === 'active' && pkg.name && normalize(pkg.name).length >= 3 && source.includes(normalize(pkg.name)))
    .sort((a, b) => normalize(b.name).length - normalize(a.name).length)
    .map(pkg => pkg.name);
}

function findContentNames(prompt, content) {
  const source = normalize(prompt);
  const seen = new Set();
  const names = [];
  for (const item of [...content].sort((a, b) => normalize(b.name).length - normalize(a.name).length)) {
    const name = normalize(item.name);
    if (!name || name.length < 3 || !source.includes(name)) continue;
    const key = item.type + ':' + item.id;
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(item.name);
  }
  return names;
}

function detectedBenefits(prompt) {
  const source = String(prompt || '');
  const benefits = {};
  if (/(?:^|[^a-z])(pdf|pdfs|file|files|notes?|study\s*material|material|books?|documents?|resou?rces?)(?:[^a-z]|$)/i.test(source) ||
      /(पीडीएफ|फाइल|फ़ाइल|नोट्स|सामग्री|किताब|पुस्तक|दस्तावेज़|संसाधन)/i.test(source)) benefits.file = true;
  if (/(?:^|[^a-z])(mock|mocks|mock\s*tests?|test\s*series|tests?)(?:[^a-z]|$)/i.test(source) ||
      /(मॉक|टेस्ट\s*सीरीज|टेस्ट)/i.test(source)) benefits.mock = true;
  if (/(?:^|[^a-z])(quiz|quizzes|mcq|mcqs)(?:[^a-z]|$)/i.test(source) ||
      /(क्विज़|क्विज|प्रश्नोत्तरी|एमसीक्यू)/i.test(source)) benefits.quiz = true;
  if (/(ads?[\s-]*free|no\s*ads?|without\s*ads?|bina\s*ads?|ads?\s*nahi)/i.test(source) ||
      /(विज्ञापन\s*(?:रहित|मुक्त|नहीं)|बिना\s*विज्ञापन)/i.test(source)) benefits.ad_free = true;
  if (/(download|downloads?|offline|save\s*pdf)/i.test(source) || /(डाउनलोड|ऑफलाइन)/i.test(source)) benefits.download = true;
  if (/(no|without|bina|nahi)[^.!\n]{0,20}(download|downloads?)/i.test(source) ||
      /(?:बिना|नहीं)[^.।!\n]{0,20}(?:डाउनलोड)/i.test(source)) benefits.download = false;
  return benefits;
}

function scopeContentNames(prompt) {
  const source = String(prompt || '');
  const names = [];
  if (/(all|saare|sab|sari|सभी|सारे|सब)\s*(pdfs?|files?|पीडीएफ|फाइल|फ़ाइल)/i.test(source) || /(pdfs?|files?)\s*(all|sab)/i.test(source)) names.push('All PDFs');
  if (/(all|saare|sab|sari|सभी|सारे|सब)\s*(mock\s*tests?|mocks?|मॉक|टेस्ट)/i.test(source) || /(mock\s*tests?|mocks?)\s*(all|sab)/i.test(source)) names.push('All mock tests');
  if (/(all|saare|sab|sari|सभी|सारे|सब)\s*(quizzes?|quiz|क्विज़|क्विज)/i.test(source) || /(quizzes?|quiz)\s*(all|sab)/i.test(source)) names.push('All quizzes');
  return names;
}

export function parseInstruction(kind, prompt, options, current = null) {
  const text = String(prompt || '').trim();
  const draft = {};
  const benefits = detectedBenefits(text);

  const name = quotedName(text) || labelledText(text, ['plan\\s*name', 'package\\s*name', 'name', 'naam', 'called', 'named']);
  if (name) draft.name = name;

  const selling = parseMoney(text, ['selling\\s*price', 'sell(?:ing)?\\s*(?:at|for)?', 'price', 'mrp', 'cost', 'rate', 'ki\\s*keemat', 'kimat', 'mein']);
  if (selling !== null) draft.selling_price = selling;
  else if (/(free|muft|mufat)/i.test(text)) draft.selling_price = 0;
  const original = parseMoney(text, ['original\\s*price', 'original', 'before', 'was', 'crossed']);
  if (original !== null) draft.original_price = original;

  const validity = parseValidity(text);
  if (validity) Object.assign(draft, validity);

  const category = findCategory(text, options.categories);
  if (category) draft.category = category;

  if (/(all|entire|complete|pura|poora|sab\s*kuch|everything)[^.!\n]{0,20}(website|site|onlibry)/i.test(text) ||
      /(website|site)/i.test(text) && /(all|entire|complete|pura|poora)/i.test(text)) {
    draft.plan_type = 'all_website';
  } else if (category) {
    draft.plan_type = /(only|sirf|keval|specific)/i.test(text) ? 'category' : 'category';
  } else if (findPackageNames(text, options.packages || []).length || Object.keys(benefits).length) {
    draft.plan_type = 'custom';
  }

  if (kind === 'plan') {
    if (Object.keys(benefits).length) draft.benefits = benefits;
    const packages = findPackageNames(text, options.packages || []);
    if (packages.length) draft.packageNames = packages;
  } else {
    if (typeof benefits.ad_free === 'boolean') draft.ad_free_benefits = benefits.ad_free;
    if (typeof benefits.download === 'boolean') draft.download_permissions = benefits.download;
    const names = [...new Set([...scopeContentNames(text), ...findContentNames(text, options.content || [])])];
    if (names.length) draft.contentNames = names;
    if (/(dynamic|future|naye|new\s*content)/i.test(text)) draft.inclusion_mode = 'dynamic';
  }

  if (/\b(featured|highlight)\b/i.test(text)) draft.is_featured = true;
  if (/\b(hidden|chhupa|chupa)\b/i.test(text)) draft.visibility = 'hidden';
  else if (/\bpublic|dikhao|show\b/i.test(text)) draft.visibility = 'public';
  if (/\binactive|band\s*karo|disable\b/i.test(text)) draft.status = 'inactive';
  else if (/\barchived?|hata\s*do\b/i.test(text)) draft.status = 'archived';
  else if (/\bactive|chalu|enable\b/i.test(text)) draft.status = 'active';

  const description = labelledText(text, ['description', 'details', 'vivaran']);
  if (description && description !== name) draft.description = description;

  if (!draft.name && !current?.name) {
    const bits = [];
    if (category) bits.push(category);
    if (validity) {
      const unit = validity.validity_unit;
      if (unit === 'lifetime') bits.push('Lifetime');
      else {
        const labels = { days: ['Day', 'Days'], months: ['Month', 'Months'], years: ['Year', 'Years'] };
        const [one, many] = labels[unit] || [unit, unit];
        bits.push(validity.validity_duration + ' ' + (validity.validity_duration === 1 ? one : many));
      }
    }
    if (kind === 'plan') {
      if (draft.plan_type === 'all_website') bits.push('All Website');
      else if (Object.keys(benefits).length) bits.push('Access');
      else bits.push('Plan');
    } else {
      bits.push('Package');
    }
    draft.name = bits.join(' ') || (kind === 'plan' ? 'Onlibry Plan' : 'Onlibry Package');
  }

  if (!draft.selling_price && !draft.description) {
    const parts = [];
    if (validity) parts.push(validity.validity_unit === 'lifetime' ? 'lifetime access' : 'valid for ' + validity.validity_duration + ' ' + validity.validity_unit);
    if (Object.keys(benefits).length) parts.push('includes ' + Object.keys(benefits).filter(key => benefits[key]).map(key => benefitLabels[key] || key.replace('_', ' ')).join(', '));
    if (parts.length) draft.description = parts.join('; ');
  }

  return draft;
}

// ---------------------------------------------------------------------------
// Gemini
// ---------------------------------------------------------------------------

function catalogContext(kind, options, current) {
  const categories = (options.categories || []).slice(0, 120).join(', ') || '(none)';
  const packages = (options.packages || []).slice(0, 80).map(pkg => {
    const content = Array.isArray(pkg.included_content)
      ? pkg.included_content.map(item => item.type + ':' + item.id).join(',')
      : '';
    return `- ${pkg.name} | ${content || 'no content'} | ad-free=${pkg.ad_free_benefits ? 'yes' : 'no'} | downloads=${pkg.download_permissions ? 'yes' : 'no'}`;
  }).join('\n') || '(none)';
  const content = (options.content || []).slice(0, 120).map(item => item.type + ':' + item.name);
  return [
    'Kind: ' + kind,
    'Available categories: ' + categories,
    'Available packages:\n' + packages,
    'Available content names: ' + (content.join(', ') || '(none)'),
    current ? 'Current record being edited (only change what the instruction asks): ' + JSON.stringify(current) : 'This is a new record.'
  ].join('\n');
}

function systemPrompt(kind, options, current) {
  return [
    'You translate an administrator instruction about an Onlibry ' + kind + ' into a JSON draft.',
    'The instruction may be English, Hindi (Devanagari) or Hinglish. Understand all three and answer in the instruction language only for clarification text.',
    'Return only fields explicitly requested or clearly implied by the instruction. Never invent ids, prices, categories, packages or content names.',
    'Use packageNames only with exact names from the available packages. Use contentNames only with exact names from the available content names.',
    'For plans: plan_type is custom, category, complete or all_website. benefits keys are file, mock, quiz, ad_free, download and must be booleans for explicitly requested access or restrictions.',
    'Use plan_type custom when scoped benefits are requested. Use all_website for the entire website. Use category only for one catalog category.',
    'Convert 24 hours to 1 day; 1 week to 7 days; 1 month to 1 month; 1 year to 1 year. Lifetime means validity_unit lifetime and validity_duration 1.',
    'For packages: contentNames are exact catalog content names; ad_free_benefits and download_permissions are booleans; inclusion_mode is static or dynamic.',
    'If the instruction is ambiguous or asks for an item that is not in the lists, put a short question in clarification and leave that field out.',
    'Never output user actions, access grants, payment actions or secrets.',
    catalogContext(kind, options, current)
  ].join('\n');
}

function parseModelJson(text) {
  const raw = String(text || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try { return JSON.parse(raw); } catch { /* fall through */ }
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) return JSON.parse(raw.slice(start, end + 1));
  throw Error('Gemini returned invalid JSON');
}

async function requestGemini(body) {
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + modelName() + ':generateContent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey() },
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify(body)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = String(payload?.error?.message || '').slice(0, 240);
    const error = Error('Gemini HTTP ' + response.status + (message ? ': ' + message : ''));
    error.status = response.status;
    error.apiMessage = message;
    throw error;
  }
  const output = payload.candidates?.[0]?.content?.parts?.map(part => part.text || '').join('');
  if (!output) throw Error('Gemini returned an empty proposal');
  return parseModelJson(output);
}

export async function fetchProposal(kind, prompt, options, current = null) {
  if (!geminiConfigured()) {
    throw Object.assign(Error('Gemini is not configured'), { code: 'GEMINI_UNAVAILABLE', status: 503 });
  }
  const base = {
    systemInstruction: { parts: [{ text: systemPrompt(kind, options, current) }] },
    contents: [{ role: 'user', parts: [{ text: String(prompt) }] }],
    generationConfig: { temperature: 0.15, responseMimeType: 'application/json' }
  };
  try {
    return await requestGemini({ ...base, generationConfig: { ...base.generationConfig, responseJsonSchema: proposalSchema } });
  } catch (error) {
    // Older Gemini API versions use responseSchema. Retry once for compatibility.
    if (error.status === 400 && /response.?json.?schema|unknown name|invalid json payload/i.test(error.apiMessage || error.message)) {
      return await requestGemini({ ...base, generationConfig: { ...base.generationConfig, responseSchema: proposalSchema } });
    }
    throw error;
  }
}

export async function propose(kind, prompt, options, current = null) {
  const localDraft = parseInstruction(kind, prompt, options, current);
  const local = validateProposal(kind, localDraft, options);
  if (!geminiConfigured()) {
    return {
      ...local,
      source: 'local',
      warning: 'Gemini is not configured on this deployment. The instruction was parsed locally; add GEMINI_API_KEY and GEMINI_MODEL to enable AI translation.'
    };
  }
  try {
    const geminiDraft = await fetchProposal(kind, prompt, options, current);
    const gemini = validateProposal(kind, geminiDraft, options);
    return {
      patch: { ...local.patch, ...gemini.patch },
      unresolved: [...new Set([...local.unresolved, ...gemini.unresolved])],
      clarification: gemini.clarification || local.clarification,
      source: 'gemini'
    };
  } catch (error) {
    return {
      ...local,
      source: 'local',
      warning: 'Gemini could not be reached (' + String(error.message || error).slice(0, 180) + '). The instruction was parsed locally.'
    };
  }
}
