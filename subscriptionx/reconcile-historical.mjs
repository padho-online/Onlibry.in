import {firestore} from '../lib/firebase-admin.js';
import {legacyPurchases} from '../lib/legacy-commercial-access.js';

// Read-only reconciliation. Output contains counts only.
process.env.RAZORPAY_KEY_ID ||= process.env.VITE_RAZORPAY_KEY_ID;
const snapshot=await firestore.collection('entitlementGrants').select('uid').get();
const owners=new Set(snapshot.docs.map(doc=>doc.get('uid')).filter(Boolean));
let verified=0;
let unavailable=0;
for(const uid of owners){
  try { verified+=(await legacyPurchases(firestore,uid,null,{strict:true})).length; }
  catch { unavailable++; }
}
console.log(JSON.stringify({historicalGrants:snapshot.size,verified,unresolved:snapshot.size-verified,unavailableOwners:unavailable}));
if(verified!==snapshot.size) process.exitCode=1;
