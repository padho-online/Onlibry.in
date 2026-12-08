import { useEffect } from 'react';
import { sendToLoggerX } from '../services/loggerService';

export function categoryActivity(category,event='category_explored') {
  if (!category || typeof category!=='string' || /[@\x00-\x1f]/.test(category)) return;
  sendToLoggerX(event,'algorithmx',{resource_type:'category',resource_id:category.slice(0,80)});
}

export function useMeaningfulActivity(type,id,event='article_read') {
  useEffect(()=>{
    if (!id) return;
    let visible=0;
    const timer=setInterval(()=>{
      if (document.visibilityState!=='visible' || !document.hasFocus()) return;
      visible+=5;
      if (visible<30) return;
      sendToLoggerX(event,'algorithmx',{resource_type:type,resource_id:id,time_spent:visible});
      clearInterval(timer);
    },5000);
    return ()=>clearInterval(timer);
  },[id,type,event]);
}

export const useMeaningfulArticle=useMeaningfulActivity;
