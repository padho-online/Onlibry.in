/* eslint-disable react-refresh/only-export-components */
import {createContext,useContext,useEffect,useState} from 'react';
import {DEFAULT_CONFIG} from '../config.js';
import {fetchAdConfig} from '../services/adConfigService.js';
const AdsContext=createContext(DEFAULT_CONFIG);
export function AdsProvider({children}){
 const [config,setConfig]=useState(DEFAULT_CONFIG);
 useEffect(()=>{let stopped=false,controller;const refresh=async()=>{if(typeof document!=='undefined'&&document.visibilityState==='hidden')return;controller?.abort();const c=new AbortController();controller=c;const timer=setTimeout(()=>c.abort(),8000);try{const next=await fetchAdConfig(c.signal);if(!stopped&&controller===c)setConfig(next)}catch{if(!stopped&&controller===c)setConfig(DEFAULT_CONFIG)}finally{clearTimeout(timer)}};refresh();const id=setInterval(refresh,300000);return()=>{stopped=true;controller?.abort();clearInterval(id)}},[]);
 return <AdsContext.Provider value={config}>{children}</AdsContext.Provider>;
}
export const useAdsConfig=()=>useContext(AdsContext);
