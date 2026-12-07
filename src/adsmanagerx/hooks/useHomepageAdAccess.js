import {useEffect,useState} from 'react';
import {doc,onSnapshot} from 'firebase/firestore';
import {db} from '../../config/firebase';
import {evaluateAccess} from '../../services/subscriptionService';

// Fail closed for signed-in users until a server-confirmed subscription status arrives.
export function useHomepageAdAccess({user,loading,isSubscribed,enabled}) {
  const uid=user?.uid ?? null;
  const [verified,setVerified]=useState(null);
  const [adFreeGrant,setAdFreeGrant]=useState(null);
  useEffect(()=>{
    if(!enabled || loading || !uid || isSubscribed) return;
    let live=true;
    evaluateAccess({resourceType:'ad_free',resourceId:'*',isFreeResource:true}).then(decision=>{
      if(live) setAdFreeGrant({uid,adFree:decision.adFree===true});
    });
    return ()=>{live=false;};
  },[uid,loading,isSubscribed,enabled]);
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
  const adFree=!!isSubscribed || (!!uid && adFreeGrant?.uid===uid && adFreeGrant.adFree);
  const subscriptionChecked=adFreeGrant?.uid===uid;
  return {
    loading:loading || !enabled || (!!uid && !adFree && (!subscriptionChecked || !(verified?.uid===uid && verified.free))),
    isSubscribed:adFree
  };
}
