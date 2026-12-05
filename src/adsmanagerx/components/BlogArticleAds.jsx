import {useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import {useAuth} from '../../contexts/AuthContext';
import {useAdsConfig} from '../context/AdsContext.jsx';
import {useHomepageAdAccess} from '../hooks/useHomepageAdAccess.js';
import DisplayAd from './DisplayAd.jsx';
import {canShowAd} from '../config.js';

const words=t=>(t.trim().match(/\S+/g)||[]).length;
const risky=e=>!e || e.matches('a,button,form,table,ul,ol,iframe,pre') || !!e.querySelector('a,button,form,table,iframe,input,[role="button"]') || /apply|download|registration|official link|click here|payment/i.test(e.textContent||'');
export default function BlogArticleAds({post,prefix="blog"}) {
 const config=useAdsConfig();
 const {user,loading,isSubscribed}=useAuth();
 const access=useHomepageAdAccess({user,loading,isSubscribed,enabled:config.enabled});
 const protectedPost=!!(post.isPremium||post.isPaid||post.isPurchased||post.premium||post.paid||post.price>0);
 const allowed=!protectedPost && [prefix+'_top',prefix+'_inline',prefix+'_bottom'].some(p=>canShowAd(config,p,access));
 const [slots,setSlots]=useState([]);
 useEffect(()=>{
   setSlots([]);
   if(!allowed) return;
   const root=document.getElementById('onlibry-article-body');
   if(!root) return;
   const total=words(root.textContent||'');
   if(total<300) return;
   const children=Array.from(root.children);
   let count=0;
   const candidates=[];
   children.forEach((el,i)=>{
     count+=words(el.textContent||'');
     if(el.tagName==='P' && words(el.textContent||'')>=25 && !risky(el) && !risky(children[i-1]) && !risky(children[i+1])) candidates.push({el,count});
   });
   const chosen=[];
   const add=(placement,target,min,max)=>{
     if(!config.placements?.[placement]) return;
     const c=candidates.filter(c=>c.count>=min && c.count<=max && chosen.every(x=>Math.abs(x.count-c.count)>=180)).sort((a,b)=>Math.abs(a.count-target)-Math.abs(b.count-target))[0];
     if(c) chosen.push({...c,placement});
   };
   add(prefix+'_top',total*.25,80,total*.45);
   if(total>=600) add(prefix+'_inline',total*.55,total*.4,total*.75);
   if(total>=900 && config.placements?.[prefix+'_bottom'] && children.length>=2 && !risky(children.at(-1)) && !risky(children.at(-2)) && chosen.every(x=>total-x.count>=180)) chosen.push({el:children.at(-1),count:total,placement:prefix+'_bottom'});
   const mounted=chosen.map(({el,placement})=>{const host=document.createElement('div');host.dataset.adsmanagerx=placement;el.after(host);return {host,placement};});
   setSlots(mounted);
   return ()=>mounted.forEach(({host})=>host.remove());
 },[allowed,post,prefix,config.placements?.[prefix+'_top'],config.placements?.[prefix+'_inline'],config.placements?.[prefix+'_bottom']]);
 if(!allowed) return null;
 return slots.filter(s=>s.host.isConnected).map(({host,placement})=>createPortal(<DisplayAd placement={placement} config={config} access={access}/>,host,placement));
}
