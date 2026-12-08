import {useEffect,useState} from 'react';
import {useAuth} from '../../contexts/AuthContext';
import {useAdsConfig} from '../context/AdsContext';
import {useHomepageAdAccess} from '../hooks/useHomepageAdAccess';
import {canShowAd} from '../config.js';
import {requestExamInterstitial} from '../services/examInterstitial.js';
import {doc,getDocFromServer} from 'firebase/firestore';
import {db} from '../../config/firebase';
import {checkPurchasedInD1} from '../../services/d1Service';
export default function ExamTransition({paper,placement,href,onSkip,kind}) {
 const config=useAdsConfig();const {user,loading,isSubscribed}=useAuth();
 const access=useHomepageAdAccess({resourceType:kind,resourceId:paper?.id,user,loading,isSubscribed,enabled:config.enabled});
 const [verified,setVerified]=useState(null);
 const uid=user?.uid;
 useEffect(()=>{let live=true;setVerified(null);if(!uid||!paper?.id||!config.enabled)return;
 (async()=>{try{const [d,s]=await Promise.all([checkPurchasedInD1(uid,paper.id),getDocFromServer(doc(db,'users',uid))]);
 const old=s.data()?.[kind==='mock'?'purchasedMockTests':'purchasedQuizzes'];
 if(live&&d.success===true&&d.purchased===false&&s.exists()&&old!=='all'&&(!old||(Array.isArray(old)&&!old.includes(paper.id))))setVerified(uid);
 }catch{}})();return()=>{live=false;};},[uid,paper?.id,kind,config.enabled]);
 const eligible=paper?.isFree===true&&!!uid&&verified===uid&&canShowAd(config,placement,access)&&location.hostname==='onlibry.in';
 useEffect(()=>{if(!eligible)return;return requestExamInterstitial({placement,config,access});},[eligible,placement]);
 // Never delay navigation waiting for an ad. A genuine anchor lets GPT manage the transition.
 return <div className="max-w-xl mx-auto text-center py-12 px-4"><h2 className="text-xl font-semibold mb-4">{placement.endsWith('_start')?'Ready to start?':'Your result is saved'}</h2><a href={href} className="inline-block px-6 py-3 bg-green-600 text-white rounded-lg">{placement.endsWith('_start')?'Start test':'View result'}</a></div>;
}
