import {paperMarking} from './scoring.js';

const text = value => typeof value==='string'?value:String(value??'');
const key = value => text(value).trim().toLowerCase().replace(/\s+/g,' ');
const decimal = value => /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text(value).trim())?parseFloat(value):null;
const fields = ['examname','duration','positivemark','negativemark','totalquestions','passingpercent','instructions','price'];
const columns = ['question','option a','option b','option c','option d','correct','image'];

function supportedImage(value) {
  if(typeof value!=='string')return false;
  if(/^crop\/[a-f0-9]{64}\/[a-f0-9]{64}$/.test(value))return true;
  try {
    const url=new URL(value);
    return url.protocol==='https:'&&!url.username&&!url.password&&['res.cloudinary.com','cdn.onlibry.in'].includes(url.hostname);
  } catch { return false; }
}

export function normalizeSheetAnswer(value, options) {
  const raw=text(value).trim();
  const labeled=/^(?:option\s*)?([a-d]|[1-4])$/i.exec(raw)?.[1].toUpperCase();
  if(labeled)return /[1-4]/.test(labeled)?labeled:String('ABCD'.indexOf(labeled)+1);
  const matches=options.filter(o=>o.text.trim()===raw&&raw);
  return matches.length===1?matches[0].id:'';
}

export function buildTrustedSheet(configRows, dataRows, paperId) {
  const config = new Map();
  const errors=[];
  for(const [name,value] of configRows){
    const id=key(name).replace(/postive$/,'positive');
    if(!fields.includes(id)&&!/^section [1-6] (positive|negative)$/.test(id))continue;
    if(config.has(id))errors.push('Duplicate configuration key '+name);
    config.set(id,text(value));
  }
  const headerIndex=dataRows.findIndex(row=>key(row[0])==='question');
  const headers=dataRows[headerIndex]?.map(key)||[];
  for(const column of columns)if(!headers.includes(column))errors.push('Missing column '+column);
  const column=name=>headers.indexOf(name);
  const sectionRules=Object.fromEntries(Array.from({length:6},(_,index)=>{
    const id=String(index+1);
    return [id,Object.fromEntries(['positive','negative'].flatMap(side=>{
      const value=config.get('section '+id+' '+side);
      return value?.trim()?[ [side==='positive'?'correct':'incorrect',side==='negative'?Math.abs(decimal(value)??NaN):(decimal(value)??NaN)] ]:[];
    }))];
  }));
  const sections=new Map();
  const questions=(headerIndex<0?[]:dataRows.slice(headerIndex+1)).filter(row=>row.some(cell=>text(cell).trim())).map((row,index)=>{
    const get=name=>text(row[column(name)]);
    const number=/^(?:section\s*)?([1-6])$/i.exec(get('section').trim())?.[1];
    const sectionId=number?'section-'+number:'general';
    if(get('section').trim()&&!number)errors.push('Question '+(index+1)+': unrecognized section');
    if(!sections.has(sectionId))sections.set(sectionId,{id:sectionId,title:number?'Section '+number:'General',marking:sectionRules[number]||{}});
    const options=['a','b','c','d'].map((letter,i)=>({id:String(i+1),text:get('option '+letter)}));
    const image=get('image').trim();
    const imageUrl=/^=IMAGE\s*\(\s*"([^"]+)"/i.exec(image)?.[1]||image;
    const validImage=/^https:\/\/[^\s]+$/i.test(imageUrl);
    return {id:String(index+1),sectionId,text:get('question'),options,correctOptionId:normalizeSheetAnswer(get('correct'),options),
      ...(image?{sourceAsset:validImage?imageUrl:null,...(!validImage?{missingImportedImage:image}: {})}: {})};
  });
  const numbers=Object.fromEntries(['duration','positivemark','negativemark','totalquestions','passingpercent','price'].map(name=>[name,decimal(name==='passingpercent'?config.get(name)?.trim().replace(/%$/,''):config.get(name))]));
  const draft={kind:'mock',paperId,slug:paperId,title:config.get('examname')||'',free:true,
    durationSeconds:numbers.duration*60,origin:'ai',expectedQuestions:numbers.totalquestions,
    scheme:{scoreFloor:'zero',sectionSelection:'all',default:{correct:numbers.positivemark,incorrect:numbers.negativemark===null?null:Math.abs(numbers.negativemark),unanswered:0},
      sections:[...sections.values()],metadata:{sourceTrust:'google-sheet',passingPercent:numbers.passingpercent,
        instructions:config.get('instructions')??'',price:numbers.price,sectionRules}},questions};
  for(const id of fields)if(!config.has(id))errors.push('Missing config key '+id);
  return {draft,importErrors:errors};
}

export function validateExamDraft(draft) {
  const errors=[],warnings=[];
  const questions=Array.isArray(draft?.questions)?draft.questions:[];
  const scheme=draft?.scheme;
  const metadata=scheme?.metadata||{};
  if(typeof draft?.title!=='string'||!draft.title.trim())errors.push('Enter an examination name');
  if(!Number.isInteger(draft?.durationSeconds)||draft.durationSeconds<1||draft.durationSeconds>86400)errors.push('Enter a valid duration');
  if(!Number.isInteger(draft?.expectedQuestions)||draft.expectedQuestions!==questions.length||!questions.length)errors.push('Expected question count must match imported questions');
  if(metadata.passingPercent!==undefined&&(!Number.isFinite(metadata.passingPercent)||metadata.passingPercent<0||metadata.passingPercent>100))errors.push('Passing percent must be between 0 and 100');
  if(metadata.price!==undefined&&(!Number.isFinite(metadata.price)||metadata.price<0))errors.push('Price must be a nonnegative number');
  if(Object.values(metadata.sectionRules||{}).some(rule=>Object.values(rule).some(value=>!Number.isFinite(value)||value<0)))errors.push('Section marks must be nonnegative numbers');
  try{paperMarking(scheme,questions);}
  catch(error){errors.push(error.message);}
  const seen=new Set();
  let images=0;
  questions.forEach((q,i)=>{
    const label='Question '+(i+1);
    const prompt=typeof q.text==='string'?q.text.trim():'';
    if([prompt,...(q.options||[]).map(o=>o.text)].some(value=>value==='#SHEET_DATE_CHECK'||value==='#INVALID_SHEET_CELL'))errors.push(label+' has a converted date or spreadsheet cell error; restore the original text');
    if(!prompt&&!q.sourceAsset)errors.push(label+' needs a question or image');
    const visualLost=(q.visualEvidence?.length&&!q.sourceAsset)||q.options?.some(o=>o.visualEvidence?.length&&!o.sourceAsset);
    if(visualLost||q.missingImportedImage)errors.push(label+' has an image that could not be imported');
    const assets=[q.sourceAsset,...(q.options||[]).map(o=>o.sourceAsset)].filter(Boolean);
    if(assets.some(asset=>!supportedImage(asset)))errors.push(label+' uses an image host the exam player cannot display');
    images+=assets.length;
    if(!Array.isArray(q.options)||q.options.some(o=>typeof o.text!=='string'||(!o.text.trim()&&!o.sourceAsset)))errors.push(label+' has a missing option');
    if(!q.options?.some(o=>o.id===q.correctOptionId))errors.push(label+' needs a valid correct answer');
    const choices=q.options?.map(o=>o.text?.trim()).filter(Boolean)||[];
    if(new Set(choices).size!==choices.length)warnings.push(label+' repeats an option');
    if(prompt&&seen.has(prompt))warnings.push(label+' repeats a question');
    if(prompt)seen.add(prompt);
  });
  if(metadata.sectionRules&&Object.entries(metadata.sectionRules).some(([n,rule])=>Object.keys(rule).length&&!scheme.sections?.some(section=>section.id==='section-'+n)))warnings.push('Some section marking rules have no assigned questions');
  return {errors:[...new Set(errors)],warnings,images};
}

export function clearReviewedQuestionFlags(question) {
  const {conflicts,reviewFlags,...content}=question;
  return {...content,reviewStatus:'approved'};
}

export function approveExamQuestions(draft) {
  const {errors}=validateExamDraft(draft);
  if(errors.length)throw Error(errors[0]);
  return {...draft,questions:draft.questions.map(clearReviewedQuestionFlags)};
}
