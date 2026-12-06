import {paperMarking} from './scoring.js';

export function sourceDifferences(manifest,questions,scheme,officialKey){
  const differences=[];
  if(!Array.isArray(manifest.questions)||!manifest.questions.length||!Array.isArray(questions))return ['Source question inventory unavailable'];
  const ids=new Set();
  for(const [index,q] of questions.entries()){
    const id=String(q?.id??'');
    if(!id||ids.has(id))differences.push('Duplicate or missing question ID at position '+(index+1));
    ids.add(id);
  }
  if(questions.length!==manifest.questions.length)differences.push('Source question count differs');
  const override=new Set(officialKey?.answers.map(row=>row.questionId));
  const rules=scheme?paperMarking(scheme,questions).entries:null;
  for(const [index,source] of manifest.questions.entries()){
    const q=questions[index];
    if(!q)continue;
    if(String(q.id)!==source.id)differences.push('Question '+source.number+' has a different source ID');
    if(JSON.stringify(q.options?.map(o=>String(o.id)))!==JSON.stringify(source.options))differences.push('Question '+source.number+' has missing or reordered options');
    const selected=String(q.correctOptionId??q.proposedCorrectOptionId??'');
    if(!override.has(source.id)&&source.answer&&selected!==source.answer)differences.push('Question '+source.number+' differs from the printed answer key');
    if(rules&&(rules[index].rule.correct!==source.correct||rules[index].rule.incorrect!==source.incorrect)){
      differences.push('Question '+source.number+' differs from printed marks');
    }
  }
  return differences;
}

export function extractionFlags(questions,expectedQuestions){
  const seen=new Set();
  const flags=[];
  for(const [index,question] of questions.entries()){
    const id=String(question?.id??'');
    if(!id||seen.has(id))flags.push('Duplicate or missing question ID at position '+(index+1));
    seen.add(id);
    const options=question?.options;
    if(!Array.isArray(options)||options.length<2||options.some(option=>!option?.id)||
      new Set(options.map(option=>String(option.id))).size!==options.length)flags.push('Invalid option IDs at position '+(index+1));
  }
  if(questions.length!==expectedQuestions)flags.push('Extracted count differs from the source count');
  return flags;
}
