import {BOOK_PLACEMENTS,PLACEMENTS} from '../config.js';
export async function fetchAdConfig(signal){
 const r=await fetch('/api/adsmanagerx',{cache:'no-store',signal});if(!r.ok)throw Error('Settings unavailable');
 const c=await r.json();
 const placements={...Object.fromEntries(BOOK_PLACEMENTS.map(p=>[p,false])), ...c.placements};
 if(typeof c.enabled!=='boolean'||![5,10,15,20].includes(c.pdfInterval)||!PLACEMENTS.every(p=>typeof placements[p]==='boolean'))throw Error('Invalid settings');
 return {...c,placements};
}
export async function saveAdConfig(user,config){
 if(!user)throw Error('Login required');const token=await user.getIdToken();
 const r=await fetch('/api/adsmanagerx',{method:'PUT',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(config)});if(!r.ok)throw Error('Save failed: '+r.status);return r.json();
}
