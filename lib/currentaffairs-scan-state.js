// Persisted, bounded scan state for combined Current Affairs planning.
// Pure helpers kept separate so cursor/resume behaviour can be regression
// tested without Firestore credentials or network access.

import {dayStart,shiftDate} from './currentaffairs-plan.js';

export const CANDIDATE_KINDS=['currentaffairs','blog'];
export const CANDIDATE_PAGE_SIZE=80;
export const SCAN_OP_BUDGET=4;
export const MAX_CANDIDATE_RECORDS=2000;

export function newBatchScan({batch,cutoff,floor,manual,activation,now}){
  const days=manual?[batch]:[shiftDate(batch,-1),batch]
    .filter(day=>day&&dayStart(shiftDate(day,1))>floor);
  return {
    version:1,batch,cutoff,floor,activation:Number(activation)||0,manualId:manual?.id||null,
    startedAt:now,phase:manual?'days':'candidates',
    candidateDone:Object.fromEntries(CANDIDATE_KINDS.map(kind=>[kind,Boolean(manual)])),
    candidateCursors:Object.fromEntries(CANDIDATE_KINDS.map(kind=>[kind,null])),
    deltaDone:Object.fromEntries(CANDIDATE_KINDS.map(kind=>[kind,Boolean(manual)])),
    deltaCursors:Object.fromEntries(CANDIDATE_KINDS.map(kind=>[kind,null])),
    days,dayDone:Object.fromEntries(days.map(day=>[day,false])),
    dayCursors:Object.fromEntries(days.map(day=>[day,null])),
    ids:[]
  };
}

export function matchesBatchScan(scan,{batch,cutoff,floor,manualId,activation}){
  return Boolean(scan&&scan.version===1&&scan.batch===batch&&
    Number(scan.cutoff)===Number(cutoff)&&Number(scan.floor)===Number(floor)&&
    (scan.manualId||null)===(manualId||null)&&Number(scan.activation||0)===Number(activation||0)&&
    Array.isArray(scan.ids)&&Array.isArray(scan.days)&&scan.candidateDone&&scan.deltaDone&&
    scan.dayDone&&scan.candidateCursors&&scan.deltaCursors&&scan.dayCursors);
}

export function addScanIds(scan,ids,limit=MAX_CANDIDATE_RECORDS){
  const seen=new Set(Array.isArray(scan.ids)?scan.ids:[]);
  for(const id of ids){
    if(!id||seen.has(id))continue;
    if(seen.size>=limit)
      throw Error('Too many eligible Current Affairs candidates for one combined batch');
    seen.add(id);
  }
  scan.ids=[...seen];
}

export function nextScanCursor(field,value,id){
  return {[field]:Number.isFinite(value)?value:0,id};
}
