import {createHash} from 'node:crypto';
export const hash=s=>createHash('sha256').update(s).digest('hex');
export const version=r=>hash(JSON.stringify([r.renderedAt,r.renderParts,r.title,r.url,r.slug,r.university,r.courses,r.semester]));
export const stamp=r=>hash(JSON.stringify([version(r),r.composeRevision,r.approvalStampVersion===2?r.composeDrafts.map(d=>[d.caption,d.suggestedAt]):r.composeDrafts]));
