import {createHash} from 'node:crypto';
export const hash=s=>createHash('sha256').update(s).digest('hex');
export const version=r=>hash(JSON.stringify([r.renderedAt,r.renderParts,r.title,r.url,r.slug,r.university,r.courses,r.semester]));
const stampWith=(r,drafts)=>hash(JSON.stringify([version(r),r.composeRevision,drafts]));
export const stamp=r=>stampWith(r,r.composeDrafts.map(draft=>[draft?.caption,draft?.suggestedAt]));

export function matchesApprovalStamp(record,expected){
  if(typeof expected!=='string'||!Array.isArray(record?.composeDrafts))return false;
  if(stamp(record)===expected)return true;
  if(record.approvalStampVersion===2)return false;
  const drafts=record.composeDrafts;
  if(stampWith(record,drafts)===expected)return true;
  // Legacy approvals used JSON map ordering, which can differ between Firestore
  // get, batchGet and transaction reads. Only the two original fields qualify.
  if(!drafts.every(draft=>draft&&Object.keys(draft).length===2&&
      typeof draft.caption==='string'&&Number.isSafeInteger(draft.suggestedAt)))return false;
  const captionFirst=drafts.map(({caption,suggestedAt})=>({caption,suggestedAt}));
  const timeFirst=drafts.map(({caption,suggestedAt})=>({suggestedAt,caption}));
  if(stampWith(record,captionFirst)===expected||stampWith(record,timeFirst)===expected)return true;
  // Some older multi-part documents returned different key orders per part.
  if(drafts.length>8)return false;
  const versionHash=version(record);
  for(let order=1;order<(1<<drafts.length)-1;order++){
    const ordered=captionFirst.map((draft,index)=>order&(1<<index)?timeFirst[index]:draft);
    if(hash(JSON.stringify([versionHash,record.composeRevision,ordered]))===expected)return true;
  }
  return false;
}
