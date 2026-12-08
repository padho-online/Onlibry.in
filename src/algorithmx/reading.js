import { useCallback, useEffect, useRef, useState } from 'react';
import { sendToLoggerX } from '../services/loggerService';
import { useAuth } from '../contexts/AuthContext';
import { clearDiscovery, requestAlgorithm, useDiscovery } from './service';

export function useReadingCheckpoint(id, accessible) {
  const {user}=useAuth();
  const progress=useDiscovery('progress',id);
  const storageKey='algorithmx:guest-reading';
  const uid=user?.uid;
  const pending=useRef(null);
  const timer=useRef(null);
  const [initial,setInitial]=useState(null);
  useEffect(()=>{
    if (!progress?.enabled || !accessible || !id) return;
    let guestPage;
    if (!uid) {
      try { guestPage=JSON.parse(sessionStorage.getItem(storageKey)||'{}')[id]?.page; } catch {}
    }
    setInitial(previous=>previous?.id===id&&previous.uid===uid ? previous :
      {id,uid,page:progress.progress?.page || guestPage || 1});
  },[progress,accessible,id,uid]);
  const save=useCallback(()=>{
    const body=pending.current;
    pending.current=null;
    if (!body) return;
    sendToLoggerX('reading_progress','algorithmx',{resource_type:'file',resource_id:body.id,page:body.page,total:body.total});
    if (!uid) {
      try {
        const records=JSON.parse(sessionStorage.getItem(storageKey)||'{}');
        delete records[body.id];
        sessionStorage.setItem(storageKey,JSON.stringify(Object.fromEntries([...Object.entries(records).slice(-23),[body.id,body]])));
      } catch {}
      return;
    }
    requestAlgorithm('algorithm_progress',{method:'POST',requireAuth:true,body})
      .then(clearDiscovery).catch(()=>{});
  },[uid]);
  useEffect(()=>()=>{
    clearTimeout(timer.current);
    pending.current=null;
  },[id,uid]);
  const checkpoint=useCallback((page,total)=>{
    if (!accessible || !progress?.enabled) return;
    pending.current={id,page,total};
    clearTimeout(timer.current);
    timer.current=setTimeout(save,1600);
  },[accessible,uid,progress?.enabled,id,save]);
  return {initialPage:initial?.id===id&&initial.uid===uid ? initial.page : undefined,checkpoint,
    flush:()=>{clearTimeout(timer.current);save();}};
}
