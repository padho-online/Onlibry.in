const LEGACY_SECTION='legacy-whole-paper';
const numberIn=(object,key,fallback)=>{
  const value=object?.[key];
  if(value==null||String(value).trim()==='')return fallback;
  const parsed=Number(value);
  if(!Number.isFinite(parsed))throw Error('Invalid legacy number '+key);
  return parsed;
};

export function normalizeLegacyPaper(kind,item,payload,{allowCountMismatch=false}={}){
  if(!['mock','quiz'].includes(kind)||!item?.id||typeof item.name!=='string'||!item.name.trim())throw Error('Invalid legacy catalog entry');
  if(payload?.status!=='success'||!Array.isArray(payload.questions)||!payload.questions.length)throw Error('Missing source questions');
  const config=payload.config||{};
  const expected=numberIn(config,'TotalQuestions',numberIn(item,'total_questions',payload.questions.length));
  if(expected!==payload.questions.length&&!allowCountMismatch)throw Error('Question count differs from legacy source');
  const questions=payload.questions.map(q=>{
    if(!q||typeof q.id!=='string'||!q.id||typeof q.text!=='string'||!q.options||typeof q.options!=='object'||Array.isArray(q.options))throw Error('Unrecognized legacy question');
    const options=Object.entries(q.options).map(([id,value])=>{
      if(typeof value!=='string')throw Error('Unrecognized legacy option');
      return {id,text:value};
    }).filter(o=>o.text.trim());
    if(!options.some(o=>o.id===q.correct))throw Error('Legacy answer mapping requires review');
    return {id:q.id,sectionId:LEGACY_SECTION,text:q.text,options,
      correctOptionId:q.correct,sourceAsset:typeof q.image==='string'&&q.image?q.image:null,
      reviewStatus:'pending',legacyNotes:q.notes??null
    };
  });
  return {
    kind,paperId:String(item.id),slug:item.name,title:item.display_name||item.name,free:item.is_free===1||item.is_free===true,
    durationSeconds:numberIn(config,'Duration',numberIn(item,'duration',kind==='mock'?90:30))*60,
    expectedQuestions:payload.questions.length,sourceConfiguredQuestions:expected,origin:'legacy',
    scheme:{scoreFloor:'zero',default:{correct:numberIn(config,'PositiveMark',numberIn(item,'positive_mark',1)),
      incorrect:Math.abs(numberIn(config,'NegativeMark',numberIn(item,'negative_mark',0))),unanswered:0},
      sections:[{id:LEGACY_SECTION,title:'Whole paper'}],
      metadata:{category:typeof item.category==='string'?item.category:'',
        subCategory:typeof item.sub_category==='string'?item.sub_category:'',
        price:Number.isFinite(Number(item.price))?Number(item.price):null,
        instructions:typeof item.instructions==='string'?item.instructions:'',
        legacyLink:typeof item.Link==='string'?item.Link:'',
        sourceId:String(item.id)}},
    questions
  };
}
