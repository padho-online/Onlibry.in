import {useEffect,useState} from 'react';
import {useAuth} from '../../contexts/AuthContext';
import {useAdsConfig} from '../context/AdsContext';
import {useHomepageAdAccess} from '../hooks/useHomepageAdAccess';
import DisplayAd from './DisplayAd';
export default function SurfaceAd({placement,desktopMin=0,blocked=false}){
 const {user,loading,isSubscribed}=useAuth();const config=useAdsConfig();
 const [desktop,setDesktop]=useState(false);
 useEffect(()=>{if(!desktopMin)return;const q=window.matchMedia('(min-width: '+desktopMin+'px)');const update=()=>setDesktop(q.matches);update();q.addEventListener('change',update);return()=>q.removeEventListener('change',update)},[desktopMin]);
 const allowed=!blocked&&(!desktopMin||desktop)&&config.enabled&&config.placements?.[placement]===true;
 const access=useHomepageAdAccess({user,loading,isSubscribed,enabled:allowed});
 return allowed?<DisplayAd placement={placement} config={config} access={access}/>:null;
}
