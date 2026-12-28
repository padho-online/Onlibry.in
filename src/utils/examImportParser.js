// Pure-JS multi-format exam importer for Excel (.xlsx/.xlsm/.xls), CSV/TSV, JSON, DOCX, Markdown & Text
import { validateExamDraft } from '../../examenginex/trusted-import.js';

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, '&');
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream !== 'undefined') {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const buffer = await new Response(stream).arrayBuffer();
    return new Uint8Array(buffer);
  }
  const mod = 'node:zlib';
  const { inflateRawSync } = await import(/* @vite-ignore */ mod);
  return new Uint8Array(inflateRawSync(bytes));
}

export async function readZipEntries(arrayBuffer, {maxUncompressedBytes=Infinity}={}) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw Error('Invalid ZIP/Office file header');
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const decoder = new TextDecoder();
  const entries = new Map();
  let ptr = cdOffset;
  let expanded = 0;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    expanded += view.getUint32(ptr + 24, true);
    if(expanded > maxUncompressedBytes)throw Error('Workbook exceeds the import size limit');
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localOffset = view.getUint32(ptr + 42, true);
    const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue;
    if (view.getUint32(localOffset, true) !== 0x04034b50) continue;
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const raw = bytes.subarray(dataStart, dataStart + compSize);

    let out;
    if (method === 0) out = raw;
    else if (method === 8) out = await inflateRaw(raw);
    else throw Error(`Unsupported ZIP compression method ${method}`);
    entries.set(name, decoder.decode(out));
  }
  return entries;
}

function colRefToIndex(ref) {
  const letters = (ref || '').replace(/\d+/g, '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

function parseSharedStringsXml(xml) {
  if (!xml) return [];
  const items = [];
  const siMatches = xml.match(/<si\b[^>]*>[\s\S]*?<\/si>/g) || [];
  for (const si of siMatches) {
    const texts = [];
    const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
    let m;
    while ((m = tRegex.exec(si)) !== null) {
      texts.push(decodeXmlEntities(m[1]));
    }
    items.push(texts.join(''));
  }
  return items;
}

function parseWorksheetXml(xml, sharedStrings, trustedStyles) {
  const rows = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rMatch;
  while ((rMatch = rowRegex.exec(xml)) !== null) {
    const row = [];
    const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cMatch;
    while ((cMatch = cellRegex.exec(rMatch[1])) !== null) {
      const attrs = cMatch[1];
      const inner = cMatch[2];
      const refMatch = /\br="([^"]+)"/.exec(attrs);
      const typeMatch = /\bt="([^"]+)"/.exec(attrs);
      const colIdx = refMatch ? colRefToIndex(refMatch[1]) : row.length;
      const cellType = typeMatch ? typeMatch[1] : '';

      if(trustedStyles&&colIdx>=256)continue;
      let value = '';
      if (cellType === 'inlineStr') {
        const texts = [];
        const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
        let tm;
        while ((tm = tRegex.exec(inner)) !== null) texts.push(decodeXmlEntities(tm[1]));
        value = texts.join('');
      } else {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner);
        if (vMatch) {
          const raw = decodeXmlEntities(vMatch[1]);
          if (cellType === 's') value = sharedStrings[Number(raw)] ?? '';
          else if (cellType === 'b') value = raw === '1' ? 'TRUE' : 'FALSE';
          else value = raw;
        }
      }
      while (row.length < colIdx) row.push('');
      if(trustedStyles){
        const formula=decodeXmlEntities(/<f\b[^>]*>([\s\S]*?)<\/f>/.exec(inner)?.[1]||'');
        const style=Number(/\bs="(\d+)"/.exec(attrs)?.[1]||0);
        if(/^(?:_xlfn\.)?IMAGE\(/i.test(formula))value='='+formula.replace(/^_xlfn\./i,'');
        else if(cellType==='e')value='#INVALID_SHEET_CELL';
        else if(value!==''&&(!cellType||cellType==='n'||cellType==='d')&&(cellType==='d'||trustedStyles.has(style)))value='#SHEET_DATE_CHECK';
        else if((!cellType||cellType==='n')&&/^-?\d+\.0+$/.test(value))value=String(Number(value));
      }
      row[colIdx] = trustedStyles?String(value??''):String(value ?? '').trim();
    }
    if (row.some((cell) => cell !== '')) rows.push(row);
  }
  return rows;
}

export async function parseXlsxRows(arrayBuffer) {
  const entries = await readZipEntries(arrayBuffer);
  const sharedStrings = parseSharedStringsXml(entries.get('xl/sharedStrings.xml'));
  const sheetNames = [...entries.keys()]
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = Number(a.match(/sheet(\d+)\.xml/i)?.[1] || 0);
      const nb = Number(b.match(/sheet(\d+)\.xml/i)?.[1] || 0);
      return na - nb;
    });
  if (!sheetNames.length) throw Error('No worksheets found inside Excel file');

  const sheets = [];
  for (const name of sheetNames) {
    const rows = parseWorksheetXml(entries.get(name), sharedStrings);
    if (rows.length) sheets.push({ name, rows });
  }
  return sheets;
}

export async function readNamedXlsxSheets(buffer,names) {
  const entries=await readZipEntries(buffer,{maxUncompressedBytes:24*1024*1024});
  const styles=entries.get('xl/styles.xml')||'';
  const cellStyles=/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1]||'';
  const dateFormats=new Set([14,15,16,17,18,19,20,21,22,27,28,29,30,31,32,33,34,35,36,45,46,47,50,51,52,53,54,55,56,57,58]);
  const attr=(tag,name)=>decodeXmlEntities(new RegExp('(?:^|\\s)'+name+'="([^"]*)"').exec(tag)?.[1]||'');
  for(const tag of styles.match(/<numFmt\b[^>]*>/g)||[]){
    const code=attr(tag,'formatCode').replace(/"[^"]*"|\\.|\[[^\]]*\]/g,'');
    if(/[dyhs]|m{2,}/i.test(code))dateFormats.add(Number(attr(tag,'numFmtId')));
  }
  const dateStyles=new Set((cellStyles.match(/<xf\b[^>]*>/g)||[]).flatMap((tag,index)=>dateFormats.has(Number(attr(tag,'numFmtId')))?[index]:[]));
  const workbook=entries.get('xl/workbook.xml')||'';
  const relations=entries.get('xl/_rels/workbook.xml.rels')||'';
  const files=new Map((relations.match(/<Relationship\b[^>]*>/g)||[]).map(tag=>[attr(tag,'Id'),attr(tag,'Target')]));
  const sheets=new Map((workbook.match(/<sheet\b[^>]*>/g)||[]).map(tag=>[attr(tag,'name'),attr(tag,'r:id')]));
  const shared=parseSharedStringsXml(entries.get('xl/sharedStrings.xml'));
  return names.map(name=>{
    const target=files.get(sheets.get(name));
    const path=target?.startsWith('/')?target.slice(1):'xl/'+target;
    const xml=entries.get(path);
    if(!xml)throw Error('Missing tab '+name);
    return parseWorksheetXml(xml,shared,dateStyles);
  });
}

export function parseDelimitedText(rawText, preferredDelimiter = '') {
  const text = String(rawText || '').replace(/^\uFEFF/, '');
  const firstLine = text.split(/\r?\n/).find((l) => l.trim()) || '';
  const delimiter = preferredDelimiter || (
    (firstLine.match(/\t/g) || []).length > (firstLine.match(/,/g) || []).length
      ? '\t'
      : (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length
        ? ';'
        : ','
  );

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell !== '')) rows.push(row);
  }
  return rows;
}

function parseHtmlOrXmlXls(text) {
  if (/<tr\b/i.test(text)) {
    const rows = [];
    const trRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let m;
    while ((m = trRegex.exec(text)) !== null) {
      const cells = [];
      const tdRegex = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi;
      let cm;
      while ((cm = tdRegex.exec(m[1])) !== null) {
        cells.push(decodeXmlEntities(cm[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()));
      }
      if (cells.some(Boolean)) rows.push(cells);
    }
    return rows;
  }
  if (/<Row\b/i.test(text)) {
    const rows = [];
    const rowRegex = /<Row\b[^>]*>([\s\S]*?)<\/Row>/gi;
    let m;
    while ((m = rowRegex.exec(text)) !== null) {
      const cells = [];
      const dataRegex = /<Data\b[^>]*>([\s\S]*?)<\/Data>/gi;
      let dm;
      while ((dm = dataRegex.exec(m[1])) !== null) {
        cells.push(decodeXmlEntities(dm[1]).trim());
      }
      if (cells.some(Boolean)) rows.push(cells);
    }
    return rows;
  }
  return [];
}

const normalizeKey = (header) => String(header || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function matchColumn(header) {
  const h = normalizeKey(header);
  if (!h) return null;
  if (['id', 'qid', 'question id', 'q id', 'qno', 'q no', 'sr', 'sno', 'sr no', 'number'].includes(h)) return 'id';
  if (['question', 'question text', 'text', 'q', 'prompt', 'statement', 'question en', 'english'].includes(h)) return 'text';
  if (['question hi', 'hindi', 'question hindi', 'text hi'].includes(h)) return 'text_hi';
  if (['option a', 'opt a', 'opta', 'a', 'option 1', 'opt 1', 'opt1', 'choice a', 'choice 1', '1'].includes(h)) return 'optA';
  if (['option b', 'opt b', 'optb', 'b', 'option 2', 'opt 2', 'opt2', 'choice b', 'choice 2', '2'].includes(h)) return 'optB';
  if (['option c', 'opt c', 'optc', 'c', 'option 3', 'opt 3', 'opt3', 'choice c', 'choice 3', '3'].includes(h)) return 'optC';
  if (['option d', 'opt d', 'optd', 'd', 'option 4', 'opt 4', 'opt4', 'choice d', 'choice 4', '4'].includes(h)) return 'optD';
  if (['option e', 'opt e', 'opte', 'e', 'option 5', 'opt 5', 'opt5', 'choice e', 'choice 5', '5'].includes(h)) return 'optE';
  if (['option a hi', 'opt a hi', 'a hi'].includes(h)) return 'optA_hi';
  if (['option b hi', 'opt b hi', 'b hi'].includes(h)) return 'optB_hi';
  if (['option c hi', 'opt c hi', 'c hi'].includes(h)) return 'optC_hi';
  if (['option d hi', 'opt d hi', 'd hi'].includes(h)) return 'optD_hi';
  if (['correct', 'answer', 'ans', 'correct answer', 'correct option', 'key', 'right answer', 'correctoptionid'].includes(h)) return 'correct';
  if (['explanation', 'solution', 'notes', 'note', 'rationale', 'reason', 'hint'].includes(h)) return 'explanation';
  if (['section', 'section title', 'subject', 'topic', 'part', 'unit'].includes(h)) return 'section';
  if (['passage', 'paragraph', 'comprehension', 'context'].includes(h)) return 'passage';
  if (['language', 'lang'].includes(h)) return 'language';
  if (['marks', 'positive', 'positive mark', 'correct marks', 'plus'].includes(h)) return 'positive';
  if (['negative', 'negative mark', 'incorrect', 'minus', 'penalty'].includes(h)) return 'negative';
  return null;
}

const slugify = (value, fallback = 'section') => {
  const s = String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s || fallback;
};

function resolveCorrectOption(rawAnswer, options) {
  const val = String(rawAnswer ?? '').trim();
  if (!val) return options[0]?.id || '1';
  const upper = val.toUpperCase().replace(/^OPTION\s+/i, '').replace(/[().]/g, '').trim();
  const letterMap = { A: '1', B: '2', C: '3', D: '4', E: '5' };
  if (options.some((o) => o.id.toUpperCase() === upper)) {
    return options.find((o) => o.id.toUpperCase() === upper).id;
  }
  if (letterMap[upper] && options.some((o) => o.id === letterMap[upper])) {
    return letterMap[upper];
  }
  const byText = options.find((o) => o.text.trim().toLowerCase() === val.toLowerCase());
  if (byText) return byText.id;
  return options[0]?.id || '1';
}

export function buildDraftFromObjects(records, meta = {}) {
  if (!Array.isArray(records) || !records.length) {
    throw Error('No question rows found in file');
  }

  const sectionMap = new Map();
  const questions = [];
  const warnings = [];
  const usedIds = new Set();

  records.forEach((raw, idx) => {
    const text = String(raw.text || '').trim();
    if (!text) return;

    const sectionTitle = String(raw.section || meta.defaultSection || 'General').trim() || 'General';
    const sectionId = slugify(sectionTitle, 'general');
    if (!sectionMap.has(sectionId)) {
      sectionMap.set(sectionId, { id: sectionId, title: sectionTitle });
    }

    let options = Array.isArray(raw.options) ? raw.options : null;
    if (!options) {
      options = [
        { id: '1', text: String(raw.optA || '').trim() },
        { id: '2', text: String(raw.optB || '').trim() },
        { id: '3', text: String(raw.optC || '').trim() },
        { id: '4', text: String(raw.optD || '').trim() },
        { id: '5', text: String(raw.optE || '').trim() }
      ].filter((o) => o.text !== '');
    }

    if (options.length < 2) {
      warnings.push(`Question ${idx + 1} has fewer than 2 options`);
      return;
    }

    let id = String(raw.id || `q${idx + 1}`).trim();
    if (usedIds.has(id)) id = `${id}-${idx + 1}`;
    usedIds.add(id);

    const rawCorrect = raw.correct ?? raw.correctOptionId ?? '';
    const hasExplicitAnswer = String(rawCorrect).trim() !== '';
    const correctOptionId = resolveCorrectOption(rawCorrect, options);
    if (!hasExplicitAnswer) {
      warnings.push(`Question ${id}: missing answer key (defaulted to option ${correctOptionId})`);
    }

    const pos = Number(raw.positive);
    const neg = Number(raw.negative);
    const marking = {};
    if (Number.isFinite(pos) && pos > 0) marking.correct = pos;
    if (Number.isFinite(neg) && neg >= 0) marking.incorrect = Math.abs(neg);

    let translations;
    if (raw.text_hi) {
      const hiOpts = [
        { id: '1', text: String(raw.optA_hi || '').trim() },
        { id: '2', text: String(raw.optB_hi || '').trim() },
        { id: '3', text: String(raw.optC_hi || '').trim() },
        { id: '4', text: String(raw.optD_hi || '').trim() }
      ].filter((o) => o.text !== '');
      translations = {
        hi: {
          text: String(raw.text_hi).trim(),
          ...(hiOpts.length >= 2 ? { options: hiOpts } : {})
        }
      };
    } else if (raw.translations) {
      translations = raw.translations;
    }

    questions.push({
      id,
      sectionId,
      text,
      options,
      correctOptionId,
      explanation: String(raw.explanation || '').trim(),
      ...(raw.passage ? { passage: String(raw.passage).trim() } : {}),
      ...(raw.language ? { language: String(raw.language).trim() } : {}),
      ...(translations ? { translations } : {}),
      ...(Object.keys(marking).length ? { marking } : {}),
      reviewStatus: raw.explanation && hasExplicitAnswer ? 'approved' : 'pending',
      conflicts: hasExplicitAnswer ? [] : ['Answer key missing in imported row']
    });
  });

  if (!questions.length) throw Error('No valid questions with at least 2 options were found');

  const title = String(meta.title || 'Imported Exam Paper').trim();
  const baseSlug = slugify(meta.paperId || title, 'imported-paper');
  const kind = meta.kind === 'quiz' ? 'quiz' : 'mock';
  const durationMinutes = Number(meta.durationMinutes) || (kind === 'quiz' ? 30 : 90);

  return {
    draft: {
      kind,
      paperId: baseSlug,
      slug: baseSlug,
      title,
      free: meta.free !== false,
      durationSeconds: Math.max(60, Math.round(durationMinutes * 60)),
      expectedQuestions: questions.length,
      origin: 'ai',
      scheme: {
        scoreFloor: 'zero',
        sectionSelection: 'all',
        default: { correct: Number(meta.positiveMark) || 1, incorrect: Math.abs(Number(meta.negativeMark) || 0), unanswered: 0 },
        sections: [...sectionMap.values()],
        ...(meta.category ? { metadata: { category: meta.category, subCategory: meta.subCategory || '' } } : {})
      },
      questions
    },
    warnings
  };
}

export function rowsToRecords(rows) {
  if (!Array.isArray(rows) || rows.length < 2) throw Error('Spreadsheet needs a header row and at least one question row');
  const headers = rows[0].map(matchColumn);
  if (!headers.includes('text')) {
    throw Error('Could not find a "Question" column in the header row');
  }
  const records = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || !row.some((c) => String(c || '').trim())) continue;
    const obj = {};
    headers.forEach((key, colIdx) => {
      if (key && row[colIdx] !== undefined) obj[key] = row[colIdx];
    });
    records.push(obj);
  }
  return records;
}

export function parseStructuredTextQuestions(rawText) {
  const lines = String(rawText || '').replace(/^\uFEFF/, '').split(/\r?\n/);
  const records = [];
  let currentSection = 'General';
  let currentPassage = '';
  let current = null;

  const flush = () => {
    if (current && current.text && (current.optA || current.optB)) {
      records.push(current);
    }
    current = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const sectionMatch = /^(?:##+\s*|Section\s*[:\-]\s*|Part\s*[:\-]\s*)(.+)$/i.exec(line);
    if (sectionMatch) {
      flush();
      currentSection = sectionMatch[1].trim();
      continue;
    }

    const passageMatch = /^(?:Passage|Paragraph|Context)\s*[:\-]\s*(.+)$/i.exec(line);
    if (passageMatch) {
      currentPassage = passageMatch[1].trim();
      continue;
    }

    const qMatch = /^(?:Q(?:uestion)?\s*\.?\s*(\d+)\s*[.):\-]\s*|(\d+)\s*[.)]\s+)(.+)$/i.exec(line);
    if (qMatch) {
      flush();
      const qId = qMatch[1] || qMatch[2];
      let rest = qMatch[3].trim();
      const obj = { id: qId, section: currentSection, passage: currentPassage || undefined, text: rest };
      // Check inline options like: Question? A) one B) two C) three D) four
      const inlineMatch = /^([\s\S]+?)\s+(?:\(?A\)?[.)]\s*)([\s\S]+?)\s+(?:\(?B\)?[.)]\s*)([\s\S]+?)\s+(?:\(?C\)?[.)]\s*)([\s\S]+?)\s+(?:\(?D\)?[.)]\s*)([\s\S]+)$/i.exec(rest);
      if (inlineMatch) {
        obj.text = inlineMatch[1].trim();
        obj.optA = inlineMatch[2].trim();
        obj.optB = inlineMatch[3].trim();
        obj.optC = inlineMatch[4].trim();
        obj.optD = inlineMatch[5].trim();
      }
      current = obj;
      continue;
    }

    if (!current) continue;

    const optMatch = /^\(?([A-E1-5])\)?[.):]\s+(.+)$/i.exec(line);
    if (optMatch) {
      const key = optMatch[1].toUpperCase();
      const val = optMatch[2].trim();
      if (key === 'A' || key === '1') current.optA = val;
      else if (key === 'B' || key === '2') current.optB = val;
      else if (key === 'C' || key === '3') current.optC = val;
      else if (key === 'D' || key === '4') current.optD = val;
      else if (key === 'E' || key === '5') current.optE = val;
      continue;
    }

    const ansMatch = /^(?:Ans(?:wer)?|Correct(?:\s+Answer|\s+Option)?|Key)\s*[:\-]\s*(.+)$/i.exec(line);
    if (ansMatch) {
      current.correct = ansMatch[1].trim();
      continue;
    }

    const expMatch = /^(?:Exp(?:lanation)?|Solution|Notes?|Rationale)\s*[:\-]\s*(.+)$/i.exec(line);
    if (expMatch) {
      current.explanation = expMatch[1].trim();
      continue;
    }

    if (current.explanation !== undefined) current.explanation += '\n' + line;
    else if (!current.optA) current.text += '\n' + line;
  }
  flush();
  return records;
}

export async function parseDocxText(arrayBuffer) {
  const entries = await readZipEntries(arrayBuffer);
  const docXml = entries.get('word/document.xml');
  if (!docXml) throw Error('Invalid DOCX document');
  const withBreaks = docXml
    .replace(/<w:br\b[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tc>/g, '\t');
  return decodeXmlEntities(withBreaks.replace(/<[^>]+>/g, '')).replace(/\n{3,}/g, '\n\n').trim();
}

export async function parseExamFile(file, meta = {}) {
  const name = file?.name || 'import';
  const ext = name.split('.').pop()?.toLowerCase() || '';
  const baseTitle = meta.title || name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  const effectiveMeta = { ...meta, title: baseTitle };

  if (ext === 'xlsx' || ext === 'xlsm') {
    const buf = await file.arrayBuffer();
    const sheets = await parseXlsxRows(buf);
    const records = rowsToRecords(sheets[0].rows);
    return { format: 'excel', ...buildDraftFromObjects(records, effectiveMeta) };
  }

  if (ext === 'xls') {
    const buf = await file.arrayBuffer();
    const head = new Uint8Array(buf.slice(0, 8));
    if (head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0) {
      throw Error('Legacy binary .xls format detected. Please save as .xlsx or .csv in Excel/Google Sheets.');
    }
    const text = new TextDecoder().decode(buf);
    const htmlRows = parseHtmlOrXmlXls(text);
    const rows = htmlRows.length ? htmlRows : parseDelimitedText(text);
    return { format: 'excel-xls', ...buildDraftFromObjects(rowsToRecords(rows), effectiveMeta) };
  }

  if (ext === 'csv' || ext === 'tsv') {
    const text = await file.text();
    const rows = parseDelimitedText(text, ext === 'tsv' ? '\t' : '');
    return { format: ext, ...buildDraftFromObjects(rowsToRecords(rows), effectiveMeta) };
  }

  if (ext === 'json') {
    const text = await file.text();
    let parsed;
    try {
      parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
      throw Error('This file does not contain valid JSON.');
    }
    if (parsed && Array.isArray(parsed.questions) && parsed.scheme) {
      return { format: 'json-draft', draft: parsed, warnings: [] };
    }
    const list = Array.isArray(parsed) ? parsed : parsed?.rows || parsed?.questions;
    if (!Array.isArray(list)) throw Error('JSON must be an ExamEngineX draft or an array of questions');
    const normalized = list.map((item) => ({
      id: item.id,
      text: item.text ?? item.question,
      optA: item.optA ?? item.optionA ?? item.a ?? item.options?.A ?? item.options?.[0]?.text,
      optB: item.optB ?? item.optionB ?? item.b ?? item.options?.B ?? item.options?.[1]?.text,
      optC: item.optC ?? item.optionC ?? item.c ?? item.options?.C ?? item.options?.[2]?.text,
      optD: item.optD ?? item.optionD ?? item.d ?? item.options?.D ?? item.options?.[3]?.text,
      optE: item.optE ?? item.optionE ?? item.e ?? item.options?.E ?? item.options?.[4]?.text,
      options: Array.isArray(item.options) && typeof item.options[0] === 'object' ? item.options : undefined,
      correct: item.correct ?? item.correctOptionId ?? item.answer,
      explanation: item.explanation ?? item.notes,
      section: item.section ?? item.sectionTitle ?? item.sectionId,
      passage: item.passage,
      language: item.language,
      positive: item.positive ?? item.marks,
      negative: item.negative
    }));
    return { format: 'json', ...buildDraftFromObjects(normalized, effectiveMeta) };
  }

  if (ext === 'docx') {
    const text = await parseDocxText(await file.arrayBuffer());
    const records = parseStructuredTextQuestions(text);
    if (records.length) {
      return { format: 'docx', rawText: text, ...buildDraftFromObjects(records, effectiveMeta) };
    }
    return { format: 'docx-unstructured', rawText: text, draft: null, warnings: ['No standard Q1/A/B/C/D pattern found. You can queue this text to Gemini AI extraction.'] };
  }

  if (ext === 'txt' || ext === 'md') {
    const text = await file.text();
    const records = parseStructuredTextQuestions(text);
    if (records.length) {
      return { format: ext, rawText: text, ...buildDraftFromObjects(records, effectiveMeta) };
    }
    return { format: `${ext}-unstructured`, rawText: text, draft: null, warnings: ['No standard Q1/A/B/C/D pattern found. You can queue this text to Gemini AI extraction.'] };
  }

  throw Error(`Unsupported file extension ".${ext}". Supported: .xlsx, .csv, .tsv, .json, .docx, .txt, .md, .pdf, images.`);
}

export function prepareFullExamImport(result, paperId) {
  if (result.format !== 'json-draft') {
    throw Error('Choose a full ExamEngineX JSON file with a marking scheme and questions.');
  }

  const { kind, title, free, durationSeconds, expectedQuestions, scheme, questions } = result.draft;
  const isRecord = value => value && typeof value === 'object' && !Array.isArray(value);
  if (!['mock', 'quiz'].includes(kind) || typeof free !== 'boolean') {
    throw Error('The JSON must specify mock or quiz and whether the exam is free.');
  }
  if (!isRecord(scheme.default) || !Array.isArray(scheme.sections) || scheme.sections.some(section => !isRecord(section))) {
    throw Error('The JSON must define paper marks and a list of sections.');
  }
  const metadata = scheme.metadata ?? {};
  if (!isRecord(metadata) || (metadata.sectionRules && (!isRecord(metadata.sectionRules) ||
    Object.values(metadata.sectionRules).some(rule => !isRecord(rule))))) {
    throw Error('The JSON contains invalid exam metadata or section marking rules.');
  }
  const invalidQuestion = questions.findIndex(question => !isRecord(question) || typeof question.text !== 'string' ||
    ['explanation', 'passage', 'passageTitle', 'reviewStatus', 'language'].some(key => question[key] != null && typeof question[key] !== 'string') ||
    !Array.isArray(question.options) || question.options.some(option => !isRecord(option) || typeof option.text !== 'string'));
  if (invalidQuestion !== -1) throw Error(`Question ${invalidQuestion + 1} has invalid text or options.`);

  const draft = {
    kind, title, free, durationSeconds, expectedQuestions, questions,
    paperId, slug: paperId, origin: 'ai',
    scheme: {
      ...scheme,
      metadata: {
        ...metadata,
        subCategory: metadata.subCategory ?? (typeof metadata.subject === 'string' ? metadata.subject : ''),
        sourceTrust: 'structured-file'
      }
    }
  };
  const { errors, warnings } = validateExamDraft(draft);
  if (errors.length) throw Error(errors.join(' '));
  return { ...result, draft, warnings };
}

export function generateSampleCsvTemplate() {
  return [
    'Section,Question,Option A,Option B,Option C,Option D,Correct,Explanation,Marks,Negative',
    'Mathematics,"What is $\\int_0^1 2x\\,dx$?",0,1,2,4,B,"The antiderivative of $2x$ is $x^2$, evaluated from 0 to 1 gives $1 - 0 = 1$.",1,0.25',
    'General Knowledge,"Which gas is most abundant in Earth\'s atmosphere?",Oxygen,Nitrogen,Carbon Dioxide,Argon,2,"Nitrogen makes up about 78% of dry air.",1,0.25'
  ].join('\n');
}
