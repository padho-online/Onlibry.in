import { PDF_INTERVALS, normalizeConfig } from '../config.js';

function assertReadable(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.enabled !== 'boolean' || !PDF_INTERVALS.includes(Number(raw.pdfInterval))) {
    throw Error('Invalid settings');
  }
  return normalizeConfig(raw);
}

export async function fetchAdConfig(signal){
 const r=await fetch('/api/adsmanagerx',{cache:'no-store',signal});if(!r.ok)throw Error('Settings unavailable');
 return assertReadable(await r.json());
}
export async function saveAdConfig(user,config,secrets){
 if(!user)throw Error('Login required');const token=await user.getIdToken();
 const payload=secrets?{config,secrets}:config;
 const r=await fetch('/api/adsmanagerx',{method:'PUT',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(payload)});
 if(!r.ok){let message='Save failed: '+r.status;try{const body=await r.json();if(body?.error)message=body.error+' ('+r.status+')'}catch{/* ignore error body */}throw Error(message)}
 return normalizeConfig(await r.json());
}
async function adminRequest(user,url,options={}){
 if(!user)throw Error('Login required');
 const token=await user.getIdToken();
 const r=await fetch(url,{...options,headers:{...(options.headers||{}),Authorization:'Bearer '+token}});
 if(!r.ok){let message='Request failed: '+r.status;try{const body=await r.json();if(body?.error)message=body.error+' ('+r.status+')'}catch{/* ignore error body */}throw Error(message)}
 return r.json();
}
export async function fetchAdConfigHistory(user,signal){
 const data=await adminRequest(user,'/api/adsmanagerx?action=history',{cache:'no-store',signal});
 return Array.isArray(data?.versions)?data.versions:[];
}
export async function rollbackAdConfig(user,version){
 const data=await adminRequest(user,'/api/adsmanagerx?action=rollback',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({version})});
 return normalizeConfig(data?.config||data);
}
export async function clearAdsterraToken(user){
 const data=await adminRequest(user,'/api/adsmanagerx?action=clear-adsterra-token',{method:'POST'});
 return data;
}
export async function syncAdsterra(user){
 return adminRequest(user,'/api/adsmanagerx?action=sync-adsterra',{method:'POST'});
}
export async function fetchAdsterraStatus(user,signal){
 return adminRequest(user,'/api/adsmanagerx?action=adsterra-status',{cache:'no-store',signal});
}
export async function fetchAdsterraStats(user,{days=7,domain='',group_by='',country='',placement=''}={},signal){
 const params=new URLSearchParams({action:'adsterra-stats',days:String(days)});
 if(domain)params.set('domain',domain);
 if(group_by)params.set('group_by',group_by);
 if(country)params.set('country',country);
 if(placement)params.set('placement',placement);
 return adminRequest(user,'/api/adsmanagerx?'+params.toString(),{cache:'no-store',signal});
}
export async function fetchAdAnalytics(user,days=7){
 const token=await user.getIdToken();
 const r=await fetch('/api/subscriptionx?action=admin_analytics&section=ads&days='+encodeURIComponent(days),{cache:'no-store',headers:{Authorization:'Bearer '+token}});
 if(!r.ok){let message='Analytics unavailable: '+r.status;try{const body=await r.json();if(body?.error)message=body.error}catch{/* ignore error body */}throw Error(message)}
 return r.json();
}
