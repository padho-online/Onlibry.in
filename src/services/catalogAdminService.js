import {auth} from '../config/firebase';
import { adminApiFetch } from './adminApiClient.js';

export async function catalogAdminFetch(path,options={}){
  const current=auth.currentUser;
  if(!current)return Response.json({error:'Sign in as an administrator'},{status:401});
  const headers=new Headers(options.headers);
  headers.delete('X-Admin-Key');
  headers.set('Authorization','Bearer '+await current.getIdToken());
  const route=new URL(path,window.location.origin);
  return adminApiFetch('/api/indexx?engine=catalog-admin&route='+encodeURIComponent(route.pathname+route.search),{...options,headers}, { module: 'Catalog Admin' });
}
