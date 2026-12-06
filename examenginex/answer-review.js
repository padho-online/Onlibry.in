const idPattern=/^[\p{L}\p{N}_.:-]{1,160}$/u;
const asId=value=>typeof value==='string'||Number.isSafeInteger(value)?String(value).trim():'';
const unique=values=>[...new Set(values)];

export function checkedAnswerKey(value){
  if(typeof value?.reference!=='string'||!value.reference.trim()||value.reference.length>1200||
      !Array.isArray(value.answers)||!value.answers.length||value.answers.length>500)throw Error('Enter a final answer-key reference and 1–500 answers');
  const answers=value.answers.map(row=>{
    const questionId=asId(row?.questionId),optionId=asId(row?.optionId);
    if(!idPattern.test(questionId)||!idPattern.test(optionId))throw Error('Invalid question or option in final answer key');
    return {questionId,optionId};
  });
  if(new Set(answers.map(a=>a.questionId)).size!==answers.length)throw Error('Final answer key contains duplicate question IDs');
  return {reference:value.reference.trim(),answers:answers.sort((a,b)=>a.questionId.localeCompare(b.questionId))};
}

export function reconcileExtraction(questions,manifest,officialKey){
  const issues=[],repairs=[];
  const counts=new Map();
  for(const question of questions){
    const id=asId(question?.id);counts.set(id,(counts.get(id)||0)+1);
  }
  const source=manifest?.questions||[];
  const sourceById=new Map(source.map(q=>[q.id,q]));
  const authoritative=new Map(officialKey?.answers.map(answer=>[answer.questionId,answer.optionId]));
  function canRepair(index,q,expected){
    if(!expected||questions.length!==source.length||(counts.get(expected.id)||0)!==0||counts.get(asId(q.id))!==2)return false;
    if(index<=0||index>=source.length-1)return false;
    if(asId(questions[index-1]?.id)!==source[index-1]?.id||asId(questions[index+1]?.id)!==source[index+1]?.id)return false;
    return asId(q.id)===source[index+1].id&&asId(q.proposedCorrectOptionId)===expected.answer&&
      JSON.stringify(q.options?.map(o=>asId(o.id)))===JSON.stringify(expected.options);
  }
  const revised=questions.map((raw,index)=>{
    const q=raw&&typeof raw==='object'?raw:{};
    let id=asId(q.id);
    const expected=source[index];
    const proposed=asId(q.proposedCorrectOptionId??q.correctOptionId);
    const options=Array.isArray(q.options)?q.options.map(o=>({...o,id:asId(o?.id)})):[];
    const conflicts=[];
    if(expected&&id!==expected.id){
      if(canRepair(index,q,expected)){
        repairs.push('Question '+expected.number+': proposed source ID replacement '+id+' → '+expected.id);
        conflicts.push('Confirm question identity across the page break');
        id=expected.id;
      }else conflicts.push('Question position differs from the source order');
    }
    const row=sourceById.get(id);
    const finalAnswer=authoritative.get(id);
    const correct=finalAnswer||row?.answer||proposed;
    if(finalAnswer&&row?.answer&&finalAnswer!==row.answer)conflicts.push('Official final key differs from the printed paper key');
    if(correct&&proposed&&correct!==proposed)conflicts.push('Verified answer differs from the extracted answer');
    if(row&&JSON.stringify(row.options)!==JSON.stringify(options.map(o=>o.id)))conflicts.push('Source option is missing or out of order');
    if(!correct)conflicts.push('No answer could be read from the source');
    else if(!options.some(o=>o.id===correct))conflicts.push('Verified answer option is missing');
    if(!id||(counts.get(id)>1&&!(expected?.id===id&&source.length===questions.length)))conflicts.push('Question ID requires review');
    if(conflicts.length)issues.push(...conflicts.map(flag=>'Question '+(index+1)+': '+flag));
    return {...q,id,options,correctOptionId:correct,proposedCorrectOptionId:proposed,
      ...(row?{marking:{correct:row.correct,incorrect:row.incorrect,unanswered:0}}:{}),
      reviewStatus:'pending',conflicts:unique([...(Array.isArray(q.conflicts)?q.conflicts:[]),...conflicts]),
      answerEvidence:finalAnswer?officialKey.reference:row?.answer?'Printed answer key in the source paper':q.answerEvidence};
  });
  return {questions:revised,issues,repairs};
}

export function officialKeyDifferences(key,questions){
  const answers=new Map(key.answers.map(row=>[row.questionId,row.optionId]));
  const actual=new Map(questions.map(q=>[q.id,q]));
  const issues=[];
  if(answers.size!==actual.size)issues.push('Final answer key and paper question counts differ');
  for(const [id,optionId] of answers){
    const q=actual.get(id);
    if(!q?.options.some(o=>o.id===optionId))issues.push('Final answer key option is missing for '+id);
    else if(q.correctOptionId!==optionId)issues.push('Question '+id+' differs from the official final key');
  }
  return issues;
}
