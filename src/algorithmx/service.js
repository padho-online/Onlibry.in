import { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { requestAlgorithm } from '../services/subscriptionService';
export { requestAlgorithm };

const memo = new Map();
export function clearDiscovery() { memo.clear(); }
export function useDiscovery(scope,id,windowDays,category) {
  const {user,loading}=useAuth();
  const uid=user?.uid;
  const key=JSON.stringify([uid,scope,id,windowDays,category]);
  const [entry,setEntry]=useState(null);
  useEffect(()=>{
    if (loading || scope==='idle') return;
    let active=true;
    let cached=memo.get(key);
    if (!cached || cached.until<Date.now()) {
      if (memo.size>=32) memo.delete(memo.keys().next().value);
      const promise=requestAlgorithm('algorithm_discover',{params:{scope,id,window:windowDays,category}})
        .catch(()=>{memo.delete(key);return null;});
      cached={promise,until:Date.now()+30000};
      memo.set(key,cached);
    }
    cached.promise.then(data=>{if(active)setEntry({key,data});});
    return ()=>{active=false;};
  },[key,scope,id,windowDays,category,loading]);
  return entry?.key===key ? entry.data : null;
}
