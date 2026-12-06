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

function resolveRule(rule, base={}) {
  if (!plain(rule)) throw Error('Invalid marking rule');
  return {
    correct:own(rule,'correct')?points(rule.correct,'correct marks',{positive:true}):base.correct,
    incorrect:own(rule,'incorrect')?points(rule.incorrect,'incorrect deduction'):base.incorrect,
    unanswered:own(rule,'unanswered')?points(rule.unanswered,'unanswered deduction'):base.unanswered
  };
}

export function paperMarking(scheme, questions) {
  if (!plain(scheme)||!Array.isArray(questions)||!questions.length||questions.length>500) throw Error('Paper must have 1–500 questions');
  if (!['none','zero'].includes(scheme.scoreFloor)) throw Error('Explicit paper score floor required');
  const base=resolveRule(scheme.default);
  if (Object.values(base).some(v=>v===undefined)) throw Error('Paper-wide marking rules are incomplete');
  if (!Array.isArray(scheme.sections)||!scheme.sections.length||scheme.sections.length>100) throw Error('Paper needs sections');
  const sections=new Map();
  for(const section of scheme.sections){
    if(typeof section?.id!=='string'||!idPattern.test(section.id)||typeof section.title!=='string'||!section.title.trim()||sections.has(section.id))throw Error('Invalid section');
    sections.set(section.id,{id:section.id,title:section.title,rule:resolveRule(section.marking??{},base)});
  }
  const questionIds=new Set();
  const usedSections=new Set();
  const entries=questions.map(question=>{
    if(typeof question?.id!=='string'||!idPattern.test(question.id)||questionIds.has(question.id))throw Error('Invalid or duplicate question ID');
    const section=sections.get(question.sectionId);
    if(!section)throw Error('Question has an unknown section');
    questionIds.add(question.id);
    usedSections.add(section.id);
    if(!Array.isArray(question.options)||question.options.length<2||question.options.length>10)throw Error('Invalid option list');
    const ids=question.options.map(option=>option?.id);
    if(ids.some(id=>typeof id!=='string'||!idPattern.test(id))||new Set(ids).size!==ids.length||!ids.includes(question.correctOptionId))throw Error('Invalid answer mapping');
    return {question,section,rule:resolveRule(question.marking??{},section.rule),optionIds:new Set(ids)};
  });
  if(usedSections.size!==sections.size)throw Error('Every section must contain a question');
  return {entries,sections};
}

const round=value=>Math.round(value*1e8)/1e8;

export function validateAnswers(paper, answers) {
  if(!plain(answers))throw Error('Invalid answers');
  const choices=new Map(paper.entries.map(({question,optionIds})=>[question.id,optionIds]));
  for(const [id,answer] of Object.entries(answers)){
    if(!choices.get(id)?.has(answer))throw Error('Invalid answer selection');
  }
}

export function gradePaper(scheme, questions, answers) {
  const paper=paperMarking(scheme,questions);
  validateAnswers(paper,answers);
  const sections=new Map([...paper.sections.values()].map(s=>[s.id,{
    id:s.id,title:s.title,questions:0,correct:0,incorrect:0,unanswered:0,maxMarks:0,earnedMarks:0,deductions:0
  }]));
  for(const {question,section,rule} of paper.entries){
    const tally=sections.get(section.id);
    const selection=own(answers,question.id)?answers[question.id]:null;
    tally.questions++;
    tally.maxMarks+=rule.correct;
    if(selection===null){tally.unanswered++;tally.deductions+=rule.unanswered;}
    else if(selection===question.correctOptionId){tally.correct++;tally.earnedMarks+=rule.correct;}
    else {tally.incorrect++;tally.deductions+=rule.incorrect;}
  }
  const detailed=[...sections.values()].map(section=>({...section,maxMarks:round(section.maxMarks),earnedMarks:round(section.earnedMarks),deductions:round(section.deductions),netMarks:round(section.earnedMarks-section.deductions)}));
  const sum=(field)=>round([...sections.values()].reduce((total,s)=>total+s[field],0));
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
    sections:[...paper.sections.values()].map(({id,title})=>({id,title})),
    questions:paper.entries.map(({question,rule})=>({
      id:question.id,sectionId:question.sectionId,text:question.text,sourceAsset:typeof question.sourceAsset==='string'?question.sourceAsset:null,
      passage:typeof question.passage==='string'?question.passage:null,language:typeof question.language==='string'?question.language:null,marking:rule,
      options:question.options.map(({id,text,sourceAsset})=>({id,text,sourceAsset:typeof sourceAsset==='string'?sourceAsset:null}))
    }))
  };
}
