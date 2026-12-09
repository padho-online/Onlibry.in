import assert from 'node:assert/strict';
import {
  articleSummary,combinedCaption,combinedSourceKey,coverLine,cutoffAt,dateLabel,dayStart,dueBatchDate,
  eligibleRecords,individualGuardDecision,isCurrentAffairs,istDate,partCount,partPlan,publicationEvidence,retryAction,shiftDate
} from './currentaffairs-plan.js';

const at=(date,time='00:00')=>Date.parse(`${date}T${time}:00+05:30`);
const article=(overrides={})=>({
  id:'a',kind:'currentaffairs',identity:'103',slug:'pib-story-c0f6b646',title:'PIB story',
  status:'detected',published:'2026-12-08T10:00:00Z',detectedAt:at('2026-12-08','10:05'),...overrides
});

// Detection uses metadata and source shape, never the title alone.
assert.equal(isCurrentAffairs({kind:'currentaffairs'}),true);
assert.equal(isCurrentAffairs({kind:'blog',url:'https://onlibry.in/current-affairs/article/x'}),true);
assert.equal(isCurrentAffairs({kind:'blog',url:'https://onlibry.in/blog/x',category:'Current Affairs'}),true);
assert.equal(isCurrentAffairs({kind:'blog',url:'https://onlibry.in/blog/x',labels:['Daily Current-Affairs']}),true);
assert.equal(isCurrentAffairs({kind:'blog',url:'https://onlibry.in/blog/x',category:'Recruitment',title:'Current affairs recruitment 2026'}),false);
assert.equal(isCurrentAffairs({kind:'exam',url:'https://onlibry.in/exam/x',title:'Current Affairs'}),false);

// Slide capacity 8 (cover + 8 articles + closing = 10). Every size reaches a
// complete, gap-free plan and the last part is never empty.
for (const [count,expected] of [[1,1],[8,1],[9,2],[16,2],[21,3]]) {
  assert.equal(partCount(count,8),expected,`part count for ${count}`);
  const parts=partPlan(count,8);
  assert.equal(parts.length,expected,`parts for ${count}`);
  assert.deepEqual(parts.map(part=>part.count),{1:[1],8:[8],9:[8,1],16:[8,8],21:[8,8,5]}[count],`sizes for ${count}`);
  assert.equal(parts.reduce((sum,part)=>sum+part.count,0),count,`coverage for ${count}`);
  assert.equal(parts.at(-1).count>0,true,`last part is not empty for ${count}`);
  assert.equal(parts.every((part,index)=>index===0||part.start===parts[index-1].end),true,`no gaps for ${count}`);
}

// Daily timing: after the configured IST time the current day is due, before
// it the previous day is due. A missed day is recovered once and never drops
// articles because unclaimed items carry into the next available batch.
assert.equal(dueBatchDate({now:at('2026-12-08','10:00'),time:'18:00',lastBatchDate:'2026-12-07'}),null);
assert.equal(dueBatchDate({now:at('2026-12-08','18:00'),time:'18:00',lastBatchDate:'2026-12-07'}),'2026-12-08');
assert.equal(dueBatchDate({now:at('2026-12-09','09:00'),time:'18:00',lastBatchDate:'2026-12-07'}),'2026-12-08');
assert.equal(dueBatchDate({now:at('2026-12-09','09:00'),time:'18:00',lastBatchDate:'2026-12-08'}),null);
assert.equal(dueBatchDate({now:at('2026-12-09','09:00'),time:'18:00',lastBatchDate:'2026-12-06'}),'2026-12-08');
assert.equal(istDate(at('2026-12-08','23:30')),'2026-12-08');
assert.equal(istDate(at('2026-12-09','00:30')),'2026-12-09');
assert.equal(shiftDate('2026-12-08',-1),'2026-12-07');
assert.equal(dateLabel('2026-12-08'),'08 December 2026');
assert.equal(cutoffAt('2026-12-08','18:00'),at('2026-12-08','18:00'));
assert.equal(dayStart('2026-12-08'),at('2026-12-08','00:00'));

// Eligibility: only fresh, unclaimed Current Affairs items inside the batch.
const cutoff=cutoffAt('2026-12-08','18:00');
const floor=dayStart('2026-12-08');
const rows=[
  article({id:'ok-1',published:'2026-12-08T10:00:00Z'}),
  article({id:'ok-2',kind:'blog',url:'https://onlibry.in/current-affairs/article/ok-2',published:'2026-12-08T09:00:00Z'}),
  article({id:'ok-3',kind:'blog',category:'Current Affairs',url:'https://onlibry.in/blog/ok-3',published:'2026-12-08T11:00:00Z'}),
  article({id:'published',renderDisposition:'published'}),
  article({id:'archived',renderDisposition:'archived'}),
  article({id:'claimed',combined:{batch:'2026-12-08',part:1}}),
  article({id:'transferred',transfers:{0:{jobId:'x'}}}),
  article({id:'late',published:'2026-12-08T19:00:00Z'}),
  article({id:'old',published:'2026-12-07T10:00:00Z'}),
  article({id:'not-ca',kind:'blog',url:'https://onlibry.in/blog/x',title:'Current affairs for exams',published:'2026-12-08T12:00:00Z'}),
  article({id:'exam',kind:'exam',url:'https://onlibry.in/exam/x',published:'2026-12-08T12:00:00Z'}),
  article({id:'queued',status:'queued'})
];
const eligible=eligibleRecords(rows,cutoff,floor);
assert.deepEqual(eligible.map(record=>record.id),['ok-2','ok-1','ok-3']);
assert.equal(eligible.some(record=>record.id==='not-ca'),false,'title alone must not classify an article');

// Claiming a part removes those records from the next run, so retries cannot
// duplicate them and a second tick cannot build the same part twice.
const claimIds=new Set(['ok-1','ok-2']);
const afterClaim=rows.map(row=>claimIds.has(row.id)?{...row,combined:{batch:'2026-12-08',part:1,sourceKey:combinedSourceKey('2026-12-08',1)}}:row);
assert.deepEqual(eligibleRecords(afterClaim,cutoff,floor).map(record=>record.id),['ok-3']);

// Part source keys are deterministic and unique per date and part.
const keys=[1,2,3].map(part=>combinedSourceKey('2026-12-08',part));
assert.equal(new Set(keys).size,3);
assert.equal(combinedSourceKey('2026-12-08',2),'currentaffairs-combined:2026-12-08:part:2');
assert.notEqual(combinedSourceKey('2026-12-08',2),combinedSourceKey('2026-12-09',2));

// Retry policy: retry only a definitely failed part; never touch a part that
// may have reached Instagram or one already published.
const failed=(overrides={})=>({status:'failed',combined:{retries:0,...(overrides.combined||{})},platforms:{instagram:{status:'failed'}},...overrides});
assert.equal(retryAction(failed()),'retry');
assert.equal(retryAction(failed({combined:{retries:2}})),'retry');
assert.equal(retryAction(failed({combined:{retries:3}})),'release');
assert.equal(retryAction(failed({platforms:{instagram:{status:'uncertain'}}})),'none');
assert.equal(retryAction(failed({platforms:{instagram:{status:'published'}}})),'none');
assert.equal(retryAction(failed({combined:{released:true}})),'none');
assert.equal(retryAction({status:'published',combined:{retries:0},platforms:{instagram:{status:'published'}}}),'none');
assert.equal(retryAction({status:'failed'}),'none');

// Cover labels and captions stay inside Instagram limits.
assert.equal(coverLine({dateLabel:'08 December 2026',part:2,total:3}),'08 December 2026\nPart 2 of 3');
assert.equal(coverLine({dateLabel:'08 December 2026',part:1,total:1}),'08 December 2026');
const titles=Array.from({length:30},(_,index)=>`Important government scheme number ${index+1} approved for farmers and students across India`);
const caption=combinedCaption({dateLabel:'08 December 2026',part:2,total:3,titles});
assert.equal(caption.length<=2200,true);
assert.equal(caption.includes('08 December 2026'),true);
assert.equal(caption.includes('Part 2 of 3'),true);
assert.equal(caption.includes('https://onlibry.in/current-affairs'),true);
assert.equal(caption.includes('#Onlibry #CurrentAffairs'),true);
assert.equal(caption.includes('and more'),true);

const summary=articleSummary({
  description:'The Union Cabinet approved the scheme for eligible farmers.',
  body:'The Union Cabinet approved a new scheme for farmers.\n\nThe scheme provides 6000 rupees per year to every eligible family. It will be implemented from April 2027 across all states.\n\n## Background\n\nThis is a background heading that should not be chosen as a fact line.'
});
assert.equal(summary.startsWith('The Union Cabinet approved the scheme'),true);
assert.equal(summary.length<=642,true);
assert.equal(articleSummary({description:''}),'');

// Server-side final publishing guard tests
const caRecord = { kind: 'currentaffairs', title: 'Daily CA', identity: '101' };
const blogRecord = { kind: 'blog', title: 'Normal Blog', slug: 'blog-post' };
const claimedRecord = { kind: 'currentaffairs', title: 'Daily CA', identity: '102', combined: { batch: '2026-12-08', part: 1 } };

// In Individual mode:
assert.equal(individualGuardDecision({ mode: 'individual', record: caRecord, manual: false }).allow, true);
assert.equal(individualGuardDecision({ mode: 'individual', record: caRecord, manual: true }).allow, true);

// In Combined mode:
// Automatic CA publishing is BLOCKED
const blockedAuto = individualGuardDecision({ mode: 'combined', record: caRecord, manual: false });
assert.equal(blockedAuto.block, true);
assert.equal(blockedAuto.reason, 'combined-mode');

// Manual actions respect the same active publishing mode.
assert.equal(individualGuardDecision({ mode: 'combined', record: caRecord, manual: true }).block, true);
assert.equal(individualGuardDecision({ mode: 'combined', record: { ...caRecord, renderDisposition:'published' } }).block, true);

// Claimed CA article is blocked for BOTH manual and auto
const blockedClaimed = individualGuardDecision({ mode: 'combined', record: claimedRecord, manual: true });
assert.equal(blockedClaimed.block, true);
assert.equal(blockedClaimed.reason, 'combined-claim');
assert.equal(individualGuardDecision({ mode: 'individual', record: claimedRecord, manual: false }).block, true);

// Non-CA records are allowed in both modes
assert.equal(individualGuardDecision({ mode: 'combined', record: blogRecord, manual: false }).allow, true);
assert.equal(individualGuardDecision({ mode: 'combined', record: blogRecord, manual: true }).allow, true);

// Publication evidence checks
assert.equal(publicationEvidence({ status: 'scheduled' }), false);
assert.equal(publicationEvidence({ status: 'failed' }), false);
assert.equal(publicationEvidence({ status: 'blocked' }), false);
assert.equal(publicationEvidence({ status: 'published' }), true);
assert.equal(publicationEvidence({ status: 'publishing' }), true);
assert.equal(publicationEvidence({ status: 'uncertain' }), true);
assert.equal(publicationEvidence({ status: 'scheduled', mediaId: '12345' }), true);
assert.equal(publicationEvidence({ status: 'scheduled', permalink: 'https://instagram.com/p/123' }), true);
assert.equal(publicationEvidence({ status: 'scheduled', platforms: { instagram: { status: 'published' } } }), true);
assert.equal(publicationEvidence({ status: 'scheduled', platforms: { facebook: { id: 'fb123' } } }), true);

console.log('Current Affairs combined publishing tests passed');
