import {useEffect,useState} from 'react';
import {useAuth} from '../../contexts/AuthContext';
import {useAdsConfig} from '../context/AdsContext';
import {useHomepageAdAccess} from '../hooks/useHomepageAdAccess';
import {isPlacementEnabled} from '../config.js';
import DisplayAd from './DisplayAd';

export default function SurfaceAd({placement,desktopMin=0,blocked=false}){
 const {user,loading,isSubscribed}=useAuth();const config=useAdsConfig();
 const [desktop,setDesktop]=useState(()=>!desktopMin||(typeof window!=='undefined'&&window.innerWidth>=desktopMin));
 useEffect(()=>{if(!desktopMin)return;const q=window.matchMedia('(min-width: '+desktopMin+'px)');const update=()=>setDesktop(q.matches);update();q.addEventListener('change',update);return()=>q.removeEventListener('change',update)},[desktopMin]);
 const allowed=!blocked&&(!desktopMin||desktop)&&isPlacementEnabled(config,placement);
 const access=useHomepageAdAccess({user,loading,isSubscribed,enabled:allowed});
 return allowed?<DisplayAd placement={placement} config={config} access={access}/>:null;
}
