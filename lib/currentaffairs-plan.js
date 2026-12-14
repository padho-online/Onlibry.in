// Pure planning helpers for the Current Affairs combined publishing mode.
// No database or rendering imports so the behaviour stays unit testable.
export const IST_OFFSET=19800000;
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];

const text=value=>typeof value==='string'?value:'';
const flat=value=>String(value??'').replace(/\s+/g,' ').trim();
const plain=value=>String(value??'').replace(/[#*_>`]/g,'').replace(/\s+/g,' ').trim();

/**
 * Decide whether an incoming article belongs to Current Affairs.
 * Evidence comes from the feed kind, the article URL, and category/label/source
 * metadata. The title is never inspected, so an unrelated recruitment article
 * that merely mentions "current affairs" stays on the existing blog workflow.
 */
export function isCurrentAffairs(item){
  if(!item||typeof item!=='object')return false;
  if(item.kind==='currentaffairs')return true;
  if(/\/current-affairs\//i.test(text(item.url)))return true;
  const labels=[text(item.category),...(Array.isArray(item.tags)?item.tags:[text(item.tags)]),text(item.meta?.category),
    ...(Array.isArray(item.labels)?item.labels:[])].join(' ');
  if(/\bcurrent[\s-]?affairs\b/i.test(labels))return true;
  const source=[text(item.source),text(item.author),text(item.author_name),text(item.organization)].join(' ');
  if(/\bpib\b|press information bureau/i.test(source)&&/\b(government|ministry|scheme|polity|economy)\b/i.test(labels))return true;
  return false;
}

export const publishedAt=item=>{
  const value=Date.parse(text(item?.published)||text(item?.publishedAt)||'');
  return Number.isFinite(value)?value:Number(item?.detectedAt)||0;
};

export const istDate=ts=>{
  const value=Number(ts);
  return Number.isFinite(value)?new Date(value+IST_OFFSET).toISOString().slice(0,10):'';
};

export const shiftDate=(dateKey,days)=>{
  const base=Date.parse(String(dateKey||'')+'T00:00:00Z');
  if(!Number.isFinite(base))return '';
  return new Date(base+days*86400000).toISOString().slice(0,10);
};

export const cutoffAt=(dateKey,time)=>Date.parse(`${dateKey}T${time}:00+05:30`);

export const dayStart=dateKey=>Date.parse(`${dateKey}T00:00:00+05:30`);

export function dateLabel(dateKey){
  const [year,month,day]=String(dateKey||'').split('-').map(Number);
  if(!year||!month||!day||month<1||month>12)return text(dateKey);
  return `${String(day).padStart(2,'0')} ${MONTHS[month-1]} ${year}`;
}

/**
 * The batch date that is due now. Before the configured IST time the previous
 * day is due (a late scheduler run must not lose it); after the time the
 * current day is due. `lastBatchDate` makes each date run at most once.
 */
export function dueBatchDate({now,time,lastBatchDate=''}){
  const today=istDate(now);
  const due=Number(now)>=cutoffAt(today,time)?today:shiftDate(today,-1);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(lastBatchDate||'')))return due;
  return due>lastBatchDate?due:null;
}

export function partPlan(count,capacity){
  const size=Math.max(1,Math.floor(Number(capacity)||0));
  const total=Number(count)||0;
  const parts=[];
  for(let start=0,part=1;start<total;start+=size,part++){
    const end=Math.min(total,start+size);
    parts.push({part,start,end,count:end-start});
  }
  return parts;
}

export const partCount=(count,capacity)=>Math.ceil((Number(count)||0)/Math.max(1,Math.floor(Number(capacity)||0)));

/**
 * Article capacity of one combined part, derived from the selected template's
 * slide limit (cover + articles + closing). It is never a hardcoded number.
 */
export function combinedCapacity(pack){
  const limit=Number(pack?.maxSlides);
  if(!Number.isInteger(limit)||limit<1||limit>10)throw Error('Invalid slide limit');
  if(limit-2<1)throw Error('Template needs room for a cover, one article and a closing slide');
  return limit-2;
}

export const combinedSourceKey=(date,part)=>`currentaffairs-combined:${date}:part:${Number(part)||1}`;

export function coverLine({dateLabel:label,part,total}){
  const value=text(label);
  return Number(total)>1?`${value}\nPart ${Number(part)} of ${Number(total)}`:value;
}

/**
 * Concise slide copy: the feed description plus the two most factual body
 * lines, cut on a sentence boundary so the template never overflows.
 */
export function articleSummary(article,limit=640){
  const description=plain(article?.description);
  const lines=[];
  for(const raw of String(article?.body||'').split(/\r?\n/)){
    const line=plain(String(raw).replace(/^\s*[-*+\u2022]\s*/,''));
    if(line.length<40)continue;
    if(/^[^a-z]{0,60}$/.test(line))continue;
    if(/^[A-Z][A-Z\s&]{12,}$/.test(line))continue;
    lines.push(line);
  }
  const score=line=>(/\d/.test(line)?2:0)+(/\b(ministry|government|scheme|launch|approv|target|crore|lakh|percent|first|india)\b/i.test(line)?2:0)+(line.length>=80?1:0);
  const facts=lines.map((line,index)=>({line,index,score:score(line)}))
    .sort((a,b)=>b.score-a.score||a.index-b.index).slice(0,2)
    .sort((a,b)=>a.index-b.index).map(entry=>entry.line);
  const full=[description,...facts].filter(Boolean).join('\n\n');
  if(full.length<=limit)return full;
  const cut=full.slice(0,limit+1);
  const stop=Math.max(cut.lastIndexOf('. '),cut.lastIndexOf('.\n'),cut.lastIndexOf(';'));
  return (stop>limit*0.6?full.slice(0,stop+1):full.slice(0,limit)).trimEnd().replace(/[,;:\s]+$/,'')+'\u2026';
}

export function combinedCaption({dateLabel:label,part,total,titles=[],link='https://onlibry.in/current-affairs'}){
  const topics=[...new Set(titles.map(title=>flat(title)).filter(Boolean))];
  const shown=topics.slice(0,6).map(title=>title.length>90?title.slice(0,87).trimEnd()+'\u2026':title);
  const overview=shown.length?shown.join(' \u2022 ')+(topics.length>shown.length?' \u2022 and more':''):'';
  const lines=[
    'DAILY CURRENT AFFAIRS',
    text(label),
    Number(total)>1?`Part ${Number(part)} of ${Number(total)}`:'',
    overview?`In this part: ${overview}`:'',
    'Exam-focused summary of the day\u2019s important developments. Read the full articles and attempt the MCQs on Onlibry.',
    link,
    'Follow @onlibry.in for daily exam-ready current affairs.',
    '#Onlibry #CurrentAffairs #DailyCurrentAffairs #ExamPreparation #UPSC #SSC'
  ];
  let caption=lines.filter(Boolean).join('\n\n');
  if(caption.length>2200){
    const short=[lines[0],lines[1],lines[2],`In this part: ${shown.slice(0,3).join(' \u2022 ')}`,
      'Read the full articles on Onlibry.',link,'Follow @onlibry.in',lines.at(-1)].filter(Boolean).join('\n\n');
    caption=short.length>2200?short.slice(0,2199)+'\u2026':short;
  }
  if(caption.length>2200)throw Error('Caption exceeds limit');
  return caption;
}

/**
 * Articles that may join a combined part: newly detected, unclaimed, not yet
 * transferred, inside the Current Affairs window and not yet published.
 */
export function eligibleRecords(records,cutoff,floor=0){
  return records.filter(record=>record.status==='detected'&&!record.deletionRequested&&!record.combinedSuppressed&&
    ['currentaffairs','blog'].includes(record.kind)&&
    !['archived','published'].includes(record.renderDisposition)&&!record.combined&&
    !Object.keys(record.transfers||{}).length&&isCurrentAffairs(record)&&
    publishedAt(record)>0&&publishedAt(record)>=(Number(floor)||0)&&publishedAt(record)<=cutoff)
    .sort((a,b)=>publishedAt(a)-publishedAt(b)||String(a.id).localeCompare(String(b.id)));
}

/**
 * Failure handling for one combined part. A part that may have reached
 * Instagram is never retried, and a published part is never republished.
 */
export function retryAction(job={}){
  if(!job.combined||job.status!=='failed'||job.combined.released===true)return 'none';
  const instagram=job.platforms?.instagram?.status;
  const facebook=job.platforms?.facebook?.status;
  if(['uncertain','publishing','published'].includes(instagram)||['uncertain','publishing'].includes(facebook))return 'none';
  if((job.combined.retries||0)<3)return 'retry';
  return facebook==='published'?'none':'release';
}

const PUBLISHED_STATES=new Set(['publishing','published','uncertain']);

/** A job created by the admin publish button is manual; everything else is automation. */
/** True when the job already reached, or may have reached, Instagram or Facebook. */
export function publicationEvidence(job){
  if(!job)return false;
  if(job.mediaId||job.permalink)return true;
  if(PUBLISHED_STATES.has(job.status))return true;
  return Object.values(job.platforms||{}).some(platform=>platform&&(platform.id||PUBLISHED_STATES.has(platform.status)));
}

/**
 * Pure decision shared by the scheduler and the admin publish action.
 * - An article claimed by a combined part may never be published individually.
 * - In combined mode Current Affairs articles use the daily batch.
 */
export function individualGuardDecision({mode,record}){
  if(!record||!isCurrentAffairs(record))return {allow:true};
  if(record.combinedSuppressed)return {allow:false,block:true,reason:'combined-deleted',message:'The combined Current Affairs post was deleted'};
  const claim=record.combined;
  if(claim||record.renderDisposition==='published'||record.publishedParts?.length)
    return {block:true,reason:'combined-claim',
      message:`Article is already assigned to or published by combined Current Affairs part ${Number(claim?.part)||1}.`};
  if(mode==='combined')
    return {block:true,reason:'combined-mode',
      message:'Combined Current Affairs mode is on. This article is eligible for the combined queue.'};
  return {allow:true};
}

/**
 * The mirrored gate for combined parts. Selecting Individual Post mode must stop
 * a part that never reached a platform, while a part that already reached
 * Instagram or Facebook keeps its history and is allowed to finish.
 */
export function combinedGuardDecision({mode,job}={}){
  if(!job?.combined)return {allow:true};
  if(publicationEvidence(job))return {allow:true};
  if(mode==='combined')return {allow:true};
  return {block:true,reason:'individual-mode',
    message:'Individual Post mode is on. This combined Current Affairs part was not published; save Combined Post to build a new batch.'};
}


