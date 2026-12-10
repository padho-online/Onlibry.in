import {firestore} from './firebase-admin.js';
import {verifyAdsAdmin} from './adsmanagerx-auth.js';
import {validateConfig,safeConfig} from './adsmanagerx-config.js';
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(!['GET','PUT'].includes(req.method)) return res.status(405).json({error:'Method not allowed'});
 try{
 const ref=firestore.collection('adsmanagerx').doc('settings');
 if(req.method==='GET') return res.status(200).json(safeConfig((await ref.get()).data()));
 const status=await verifyAdsAdmin(req);if(status!==200)return res.status(status).json({error:'Unauthorized'});
 let config;try{config=validateConfig(typeof req.body==='string'?JSON.parse(req.body):req.body)}catch{return res.status(400).json({error:'Invalid configuration'})}
 await ref.set(config);return res.status(200).json(config);
 }catch(error){console.error('AdsManagerX error:',error.stack||error.message);return res.status(503).json({error:'Settings unavailable'})}
}
