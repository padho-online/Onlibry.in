import {useEffect,useState} from 'react';
import {doc,onSnapshot} from 'firebase/firestore';
import {db} from '../../config/firebase';

// Fail closed for signed-in users until a server-confirmed subscription status arrives.
export function useHomepageAdAccess({user,loading,isSubscribed,enabled}) {
  const uid=user?.uid ?? null;
  const [verified,setVerified]=useState(null);
  useEffect(()=>{
    setVerified(null);
    if(!enabled || loading || !uid || isSubscribed) return;
    let live=true;
    const unsubscribe=onSnapshot(doc(db,'users',uid),{includeMetadataChanges:true},snapshot=>{
      if(!live) return;
      if(snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites || !snapshot.exists()) {setVerified(null);return;}
      const sub=snapshot.data().subscription;
      let free=!sub || sub.isActive===false;
      if(sub?.isActive===true && sub.endDate){
        const end=sub.endDate.toDate?.() ?? new Date(sub.endDate);
        free=Number.isFinite(end.getTime()) && end.getTime()<=Date.now();
      }
      setVerified({uid,free});
    },()=>{if(live)setVerified(null);});
    return ()=>{live=false;unsubscribe();};
  },[uid,loading,isSubscribed,enabled]);
  return {loading:loading || !enabled || (!!uid && !isSubscribed && !(verified?.uid===uid && verified.free)),isSubscribed:!!isSubscribed};
}
