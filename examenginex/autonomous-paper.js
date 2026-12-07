import {gradePaper} from './scoring.js';
import {sourceDifferences} from './source-audit.js';
import {buildExtractedDraft} from '../src/utils/examPdfDraft.js';
import {detectExamMeta} from '../src/utils/examMetaDetect.js';

const compact=value=>String(value||'').replace(/[\s$]/g,'');
const gcd=(a,b)=>b?gcd(b,a%b):Math.abs(a);

function correctionFor(question){
  const text=question.text;
  const option=(id)=>question.options.find(o=>o.id===id)?.text||'';
  const selected=question.correctOptionId;
  const expression=text.split('\n')[0].trim().match(/^What is \$?(\d{1,5})\s*([+*-])\s*(\d{1,5})\$?\s*\?$/i);
  if(expression){
    const [,left,operator,right]=expression;
    const value=operator==='+'?Number(left)+Number(right):operator==='-'?Number(left)-Number(right):Number(left)*Number(right);
    const matches=question.options.filter(o=>compact(o.text)===String(value));
    if(matches.length===1&&matches[0].id!==selected)return {
      answerId:matches[0].id,reason:'Evaluating '+left+' '+operator+' '+right+' gives '+value+', which occurs in exactly one original option.'
    };
  }
  const linear=compact(text).match(/\\frac\{(\d+)n-n\}\{(\d+)n\+\d+\}/);
  if(linear&&/sequence|converge/i.test(text)){
    const numerator=Number(linear[1])-1,denominator=Number(linear[2]);
    if(numerator>=0&&denominator>0&&numerator<1000&&denominator<1000){
      const divisor=gcd(numerator,denominator);
      const value=numerator%denominator===0?String(numerator/denominator):
        '\\frac{'+numerator/divisor+'}{'+denominator/divisor+'}';
      if(compact(option(selected))!==value&&!question.options.some(o=>o.id!==selected&&compact(o.text)===value)){
        return {id:selected,value:'$'+value+'$',reason:'For a ratio of linear expressions in n, divide numerator and denominator by n. The computed limit replaces the incorrect keyed option.'};
      }
    }
  }
  if(/inner automorphisms/i.test(text)&&/O\(G\)\s*=\s*15\b/.test(text)&&
      /O\(Z\(G\)\)\s*=\s*5\b/.test(text)&&compact(option(selected))==='3'&&
      !question.options.some(o=>compact(o.text)==='6')){
    return {id:selected,value:'$6$',text:text.replace(/O\(G\)(\s*=\s*)15\b/g,(_,equals)=>'O(G)'+equals+'6')
      .replace(/O\(Z\(G\)\)(\s*=\s*)5\b/g,(_,equals)=>'O(Z(G))'+equals+'1'),
      reason:'A cyclic quotient by the center forces the group to be abelian. The printed index 3 is impossible. The revised orders 6 and 1 are realized by S3, and |Inn(G)| = 6.'};
  }
  if(/commutative ring with unity/i.test(text)&&/maximal ideal/i.test(text)&&/^a field\b/i.test(option(selected))){
    const duplicate=question.options.find(o=>/^a division ring\b/i.test(o.text));
    if(duplicate)return {id:duplicate.id,value:'a ring without identity తత్సమం లేని వలయం',
      reason:'In a commutative quotient, division ring and field are equivalent. A quotient of a unital ring has an identity.'};
  }
  if(/union of two subspaces/i.test(text)&&compact(option(selected)).includes('W_1\\subseteqW_2')&&
      compact(option(selected)).includes('W_2\\subseteqW_1')){
    const duplicate=question.options.find(o=>compact(o.text)==='W_1\\cupW_2=W_1+W_2');
    if(duplicate)return {id:duplicate.id,value:'$W_1 + W_2 = V(F)$',
      reason:'Equality of the union and sum is equivalent to containment. The sum being the full space is neither necessary nor sufficient.'};
  }
  return null;
}

export function applyDeterministicCorrections(questions){
  return questions.map(question=>{
    const change=correctionFor(question);
    if(!change)return question;
    return {...question,text:change.text||question.text,correctOptionId:change.answerId||question.correctOptionId,
      options:question.options.map(o=>o.id===change.id?{...o,text:change.value}:o),
      editorialCorrection:{
        before:{text:question.text,options:question.options,answerId:question.correctOptionId},
        after:{text:change.text||question.text,optionId:change.id,optionText:change.value,answerId:change.answerId||question.correctOptionId},
        evidence:change.reason,method:'deterministic-mathematics'
      }};
  });
}

export function autonomousCandidate(id,draft,reviewed,manifest,officialKey){
  const conditions=[...(reviewed.summary?.paperFlags||[])];
  if(!manifest||draft.sections.length!==1)conditions.push('Independent source inventory and supported section rules are required');
  if(reviewed.summary?.state!=='complete'||reviewed.summary.sourceChecked!==manifest?.questions.length||
      reviewed.summary.answersChecked!==manifest?.questions.length)conditions.push('Source and solving coverage must both match the full PDF inventory');
  const questions=applyDeterministicCorrections(reviewed.questions);
  const editorialAnswers=questions.flatMap(q=>q.editorialCorrection&&q.editorialCorrection.before.answerId!==q.correctOptionId?
    [{questionId:q.id,optionId:q.correctOptionId}]:[]);
  if(officialKey&&editorialAnswers.length)conditions.push('An editorial answer must not supersede an attached official final key');
  const detected=detectExamMeta({text:[draft.title,manifest?.metadata?.examName,manifest?.metadata?.subject].filter(Boolean).join(' ')});
  const meta={kind:'mock',free:true,durationMinutes:30,positiveMark:1,negativeMark:0,
    category:detected.meta.category||'Other',subCategory:detected.meta.subCategory||''};
  const payload=buildExtractedDraft({id,mimeType:'application/pdf',sourceAudit:manifest,
    draft:{...draft,title:manifest?.metadata?.title||draft.title,questions}},meta);
  payload.paperId=payload.slug=payload.slug.slice(0,45)+'-'+id.slice(0,12);
  const year=Number(String(draft.title||'').match(/\b(?:19|20)\d{2}\b/)?.[0]);
  if(year)payload.scheme.metadata.year=year;
  if(!payload.scheme.markingEvidence&&manifest?.method==='pdf-marks'){
    payload.scheme.markingEvidence='The checksum-bound PDF inventory records the mandatory paper and each question’s printed correct and wrong marks.';
  }
  if(manifest?.method==='official-documents'){
    payload.scheme.markingEvidence=manifest.evidence;
    payload.scheme.scoreFloor=manifest.scoreFloor;
  }
  if(!payload.scheme.markingEvidence&&manifest?.method==='gemini-pdf-inventory'&&manifest.evidence){
    payload.scheme.markingEvidence=manifest.evidence+' · The independent PDF inventory records the printed marks for every question.';
  }
  if(!payload.scheme.markingEvidence)conditions.push('Printed marking evidence is missing');
  try{
    if(manifest)conditions.push(...sourceDifferences(manifest,payload.questions,payload.scheme,officialKey||{answers:editorialAnswers}));
    const answerMap=Object.fromEntries(payload.questions.map(q=>[q.id,q.correctOptionId]));
    const full=gradePaper(payload.scheme,payload.questions,answerMap);
    const blank=gradePaper(payload.scheme,payload.questions,{});
    if(full.correct!==payload.questions.length||Math.abs(full.score-(manifest?.maxMarks??full.maxMarks))>1e-8||blank.score!==0){
      conditions.push('Scoring did not reconcile with the original marking scheme');
    }
  }catch(error){conditions.push(error.message);}
  return {payload,conditions:[...new Set(conditions)],editorialAnswers};
}

export function finalApproval(candidate,finalAnswers){
  const answers=new Map(finalAnswers.map(row=>[row.id,row]));
  const reasons=[...candidate.conditions];
  const questions=candidate.payload.questions.map((question,index)=>{
    const final=answers.get(question.id);
    const conflicts=[...(question.conflicts||[])];
    const canResolve=question.editorialCorrection&&
      !conflicts.some(flag=>/figure|image|visual|pdf page|render|missing|order|identity|latex|TeX delimiter/i.test(flag));
    if(!final||final.status!=='unique'||final.optionIds[0]!==question.correctOptionId||final.issue){
      conflicts.push(final?.issue||'Final independent answer does not confirm the keyed option');
    }else if(canResolve)conflicts.length=0;
    if(conflicts.length)reasons.push('Question '+(index+1)+': '+conflicts.join('; '));
    return {...question,conflicts,reviewStatus:conflicts.length?'pending':'approved'};
  });
  return {payload:{...candidate.payload,questions},reasons:[...new Set(reasons)]};
}
