const own=(object,key)=>object!=null&&Object.hasOwn(object,key);
const number=value=>typeof value==='number'&&Number.isFinite(value);
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const idPattern=/^[^\u0000-\u001f]{1,160}$/u;

function points(value,label,{positive=false}={}) {
  let parsed=value;
  if (typeof value==='string'&&/^\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)?$/.test(value)) {
    const [numerator,denominator='1']=value.split('/');
    parsed=Number(numerator)/Number(denominator);
  }
  if (!number(parsed)||parsed<0||parsed>10000||(positive&&parsed===0)) throw Error('Invalid '+label);
  return parsed;
}

function resolveRule(rule, base={}, allowZeroCorrect=false) {
  if (!plain(rule)) throw Error('Invalid marking rule');
  return {
    correct:own(rule,'correct')?points(rule.correct,'correct marks',{positive:!allowZeroCorrect}):base.correct,
    incorrect:own(rule,'incorrect')?points(rule.incorrect,'incorrect deduction'):base.incorrect,
    unanswered:own(rule,'unanswered')?points(rule.unanswered,'unanswered deduction'):base.unanswered
  };
}

function selectionMode(scheme, sectionsMap) {
  const mode = scheme.sectionSelection;
  if (mode === undefined || mode === 'all') {
    return { mode: 'all', count: sectionsMap.size };
  }
  if (!plain(mode) || mode.mode !== 'choose' || !Number.isInteger(mode.count) || mode.count < 1) {
    throw Error('Invalid section selection rule');
  }
  const optionalCount = [...sectionsMap.values()].filter(s => s.optional).length;
  const poolSize = optionalCount > 0 ? optionalCount : sectionsMap.size;
  if (mode.count > poolSize) throw Error('Section choice count exceeds available sections');
  return { mode: 'choose', count: mode.count, hasExplicitOptional: optionalCount > 0 };
}

function sanitizeTranslations(translations) {
  if (!plain(translations)) return undefined;
  const out = {};
  for (const [lang, entry] of Object.entries(translations)) {
    if (typeof lang !== 'string' || !/^[a-zA-Z0-9_-]{2,16}$/.test(lang) || !plain(entry)) continue;
    out[lang] = {
      text: typeof entry.text === 'string' ? entry.text : undefined,
      passage: typeof entry.passage === 'string' ? entry.passage : undefined,
      options: Array.isArray(entry.options)
        ? entry.options.map(o => ({ id: String(o?.id ?? ''), text: typeof o?.text === 'string' ? o.text : '' }))
        : undefined
    };
  }
  return Object.keys(out).length ? out : undefined;
}

export function paperMarking(scheme, questions, {allowUnresolvedAnswers=false}={}) {
  if (!plain(scheme)||!Array.isArray(questions)||!questions.length||questions.length>500) throw Error('Paper must have 1–500 questions');
  if (!['none','zero'].includes(scheme.scoreFloor)) throw Error('Explicit paper score floor required');
  const base=resolveRule(scheme.default);
  if (Object.values(base).some(v=>v===undefined)) throw Error('Paper-wide marking rules are incomplete');
  if (!Array.isArray(scheme.sections)||!scheme.sections.length||scheme.sections.length>100) throw Error('Paper needs sections');
  const sections=new Map();
  for(const section of scheme.sections){
    if(typeof section?.id!=='string'||!idPattern.test(section.id)||typeof section.title!=='string'||!section.title.trim()||sections.has(section.id))throw Error('Invalid section');
    let selectionLimit = null;
    if (own(section, 'selectionLimit') && section.selectionLimit !== null && section.selectionLimit !== undefined) {
      if (!Number.isInteger(section.selectionLimit) || section.selectionLimit < 1) throw Error('Invalid section selection limit');
      selectionLimit = section.selectionLimit;
    }
    sections.set(section.id,{
      id:section.id,
      title:section.title,
      optional:Boolean(section.optional),
      selectionLimit,
      rule:resolveRule(section.marking??{},base,true)
    });
  }
  const selection = selectionMode(scheme, sections);
  const questionIds=new Set();
  const usedSections=new Set();
  const sectionCounts=new Map();
  const entries=questions.map(question=>{
    if(typeof question?.id!=='string'||!idPattern.test(question.id)||questionIds.has(question.id))throw Error('Invalid or duplicate question ID');
    const section=sections.get(question.sectionId);
    if(!section)throw Error('Question has an unknown section');
    questionIds.add(question.id);
    usedSections.add(section.id);
    sectionCounts.set(section.id,(sectionCounts.get(section.id)||0)+1);
    if(!Array.isArray(question.options)||question.options.length<2||question.options.length>10)throw Error('Invalid option list');
    const ids=question.options.map(option=>option?.id);
    const unresolved=allowUnresolvedAnswers&&question.reviewStatus==='pending'&&question.correctOptionId==='';
    if(ids.some(id=>typeof id!=='string'||!idPattern.test(id))||new Set(ids).size!==ids.length||
      (!unresolved&&!ids.includes(question.correctOptionId)))throw Error('Invalid answer mapping');
    return {question,section,rule:resolveRule(question.marking??{},section.rule),optionIds:new Set(ids)};
  });
  if(usedSections.size!==sections.size)throw Error('Every section must contain a question');
  for (const section of sections.values()) {
    if (section.selectionLimit !== null && section.selectionLimit > (sectionCounts.get(section.id) || 0)) {
      throw Error('Section selection limit exceeds questions in section');
    }
  }
  return {entries,sections,selection};
}

const round=value=>Math.round(value*1e8)/1e8;

export function validateAnswers(paper, answers) {
  if(!plain(answers))throw Error('Invalid answers');
  const choices=new Map(paper.entries.map(({question,section,optionIds})=>[question.id,{optionIds,section}]));
  const attemptedPerSection = new Map();
  for(const [id,answer] of Object.entries(answers)){
    const meta = choices.get(id);
    if(!meta?.optionIds.has(answer))throw Error('Invalid answer selection');
    attemptedPerSection.set(meta.section.id, (attemptedPerSection.get(meta.section.id) || 0) + 1);
  }
  for (const [sectionId, count] of attemptedPerSection.entries()) {
    const section = paper.sections.get(sectionId);
    if (section?.selectionLimit !== null && count > section.selectionLimit) {
      throw Error(`Attempt at most ${section.selectionLimit} question(s) in ${section.title}`);
    }
  }
  if (paper.selection?.mode === 'choose') {
    let chosenOptional = 0;
    for (const sectionId of attemptedPerSection.keys()) {
      const section = paper.sections.get(sectionId);
      if (!paper.selection.hasExplicitOptional || section?.optional) chosenOptional++;
    }
    if (chosenOptional > paper.selection.count) {
      throw Error(`Select at most ${paper.selection.count} optional section(s)`);
    }
  }
}

export function gradePaper(scheme, questions, answers) {
  const paper=paperMarking(scheme,questions);
  validateAnswers(paper,answers);
  const sections=new Map([...paper.sections.values()].map(s=>[s.id,{
    id:s.id,title:s.title,optional:s.optional,selectionLimit:s.selectionLimit,selected:true,
    questions:0,correct:0,incorrect:0,unanswered:0,maxMarks:0,earnedMarks:0,deductions:0,
    positiveMarks:[],unansweredRule:s.rule.unanswered
  }]));
  for(const {question,section,rule} of paper.entries){
    const tally=sections.get(section.id);
    const selection=own(answers,question.id)?answers[question.id]:null;
    tally.questions++;
    tally.positiveMarks.push(rule.correct);
    if(selection===null){tally.unanswered++;tally.deductions+=rule.unanswered;}
    else if(selection===question.correctOptionId){tally.correct++;tally.earnedMarks+=rule.correct;}
    else {tally.incorrect++;tally.deductions+=rule.incorrect;}
  }
  if (paper.selection?.mode === 'choose') {
    const pool = [...sections.values()].filter(s => !paper.selection.hasExplicitOptional || s.optional);
    const attempted = pool.filter(s => s.correct + s.incorrect > 0);
    const unattempted = pool.filter(s => s.correct + s.incorrect === 0);
    const chosenIds = new Set([...attempted, ...unattempted].slice(0, paper.selection.count).map(s => s.id));
    for (const s of pool) {
      if (!chosenIds.has(s.id)) s.selected = false;
    }
  }
  for (const tally of sections.values()) {
    const limit = tally.selectionLimit ?? tally.questions;
    const topPositive = [...tally.positiveMarks].sort((a,b) => b - a).slice(0, limit);
    tally.maxMarks = topPositive.reduce((a, b) => a + b, 0);
    if (tally.selectionLimit !== null) {
      const attemptedCount = tally.correct + tally.incorrect;
      const requiredUnanswered = Math.max(0, limit - attemptedCount);
      tally.unanswered = requiredUnanswered;
      // Recompute deductions if unanswered penalty exists so optional skipped questions aren't penalized
      if (tally.unansweredRule > 0) {
        const wrongDeductions = paper.entries
          .filter(e => e.section.id === tally.id && own(answers, e.question.id) && answers[e.question.id] !== e.question.correctOptionId)
          .reduce((sum, e) => sum + e.rule.incorrect, 0);
        tally.deductions = wrongDeductions + requiredUnanswered * tally.unansweredRule;
      }
    }
  }
  const detailed=[...sections.values()].map(({positiveMarks:_pm,unansweredRule:_ur,...section})=>({
    ...section,
    maxMarks:round(section.maxMarks),
    earnedMarks:round(section.earnedMarks),
    deductions:round(section.deductions),
    netMarks:round(section.earnedMarks-section.deductions)
  }));
  const counted = detailed.filter(s => s.selected);
  const sum=(field)=>round(counted.reduce((total,s)=>total+s[field],0));
  const netMarks=round(sum('earnedMarks')-sum('deductions'));
  return {
    sections:detailed,netMarks,score:scheme.scoreFloor==='zero'?Math.max(0,netMarks):netMarks,
    maxMarks:sum('maxMarks'),earnedMarks:sum('earnedMarks'),deductions:sum('deductions'),
    correct:sum('correct'),incorrect:sum('incorrect'),unanswered:sum('unanswered')
  };
}

export function candidatePaper(scheme,questions){
  const paper=paperMarking(scheme,questions);
  return {
    sectionSelection:paper.selection,
    sections:[...paper.sections.values()].map(({id,title,optional,selectionLimit})=>({id,title,optional,selectionLimit})),
    questions:paper.entries.map(({question,rule})=>({
      id:question.id,sectionId:question.sectionId,text:question.text,sourceAsset:typeof question.sourceAsset==='string'?question.sourceAsset:null,
      passage:typeof question.passage==='string'?question.passage:null,
      passageTitle:typeof question.passageTitle==='string'?question.passageTitle:null,
      language:typeof question.language==='string'?question.language:null,
      translations:sanitizeTranslations(question.translations),
      marking:rule,
      options:question.options.map(({id,text,sourceAsset})=>({id,text,sourceAsset:typeof sourceAsset==='string'?sourceAsset:null}))
    }))
  };
}
