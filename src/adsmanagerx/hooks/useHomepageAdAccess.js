import {useEffect,useState} from 'react';
import {doc,onSnapshot} from 'firebase/firestore';
import {db} from '../../config/firebase';
import {evaluateAccess} from '../../services/subscriptionService';

const freshEntitlements = import.meta.env.VITE_ONLIBRY_FRESH_COMMERCIAL === 'true';

// Fail closed for signed-in users until a server-confirmed subscription status arrives.
export function useHomepageAdAccess({user,loading,isSubscribed,enabled}) {
  const uid=user?.uid ?? null;
  const [verified,setVerified]=useState(null);
  const [adFreeGrant,setAdFreeGrant]=useState(null);
  useEffect(()=>{
    if(!enabled || loading || !uid || (!freshEntitlements && isSubscribed)) return;
    let live=true;
    let timer;
    const refresh = async () => {
      const decision = await evaluateAccess({resourceType:'ad_free',resourceId:'*',isFreeResource:true});
      if (!live) return;
      setAdFreeGrant({uid,adFree:decision.adFree===true,checked:decision.reason!=='service_unavailable'});
      const remaining = decision.expiresAt == null ? 30000 : decision.expiresAt - Date.now();
      timer = setTimeout(refresh, Math.max(500, Math.min(30000, remaining)));
    };
    refresh();
    return ()=>{live=false;clearTimeout(timer);};
  },[uid,loading,isSubscribed,enabled]);
  useEffect(()=>{
    setVerified(null);
    if(freshEntitlements || !enabled || loading || !uid || isSubscribed) return;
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
  const adFree=(!freshEntitlements && !!isSubscribed) || (!!uid && adFreeGrant?.uid===uid && adFreeGrant.adFree);
  const subscriptionChecked=adFreeGrant?.uid===uid && adFreeGrant.checked;
  return {
    loading:loading || !enabled || (!!uid && !adFree && (!subscriptionChecked || (!freshEntitlements && !(verified?.uid===uid && verified.free)))),
    isSubscribed:adFree
  };
}
