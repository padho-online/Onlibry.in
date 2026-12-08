import { doc, getDocFromServer, runTransaction } from 'firebase/firestore';
import { db } from '../config/firebase';
import { brandingDefaults, normalizeDesign, starters } from './pdfBrandingDesign';

const reference = () => doc(db, 'config', 'pdfBranding');
const defaults = {
  headerHeight:20, headerWidth:100, headerAlign:'left', headerTextAlign:'left', headerOpacity:100,
  footerHeight:35, footerWidth:100, footerAlign:'center', footerTextAlign:'center', footerOpacity:100,
  headerEnabled:true, headerText:'File from Onlibry .in',
  footerEnabled:true, footerText:'Visit Onlibry .in for more educational resources, Books, Materials, Mock Tests & more!'
};

const read = async () => (await getDocFromServer(reference())).data() || {};
export async function readPdfBranding(){
  const {studio,...legacy}=await read();
  return {...defaults,...legacy};
}

function studioFrom(config){
  const {studio,...legacy}=config;
  return studio||{version:1,revision:0,active:null,templates:{
    existing:{name:'Existing branding',design:normalizeDesign({...brandingDefaults,...defaults,...legacy,
      headerColor:'#ffffff',headerTextColor:'#000000',headerLogo:false,
      footerColor:'#d9fad9',footerTextColor:'#000000',headerBorder:true,headerBorderColor:'#cccccc',
      footerBorder:true,footerBorderColor:'#99cc99',linkedMargins:false,
      marginTop:0,marginBottom:0,marginLeft:0,marginRight:0,contentSpacing:0})},
    ...starters
  }};
}

export async function readBrandingStudio(){return studioFrom(await read());}

export async function readActiveBranding(){
  const {studio}=await read();
  const active=studio?.templates?.[studio.active];
  return active?normalizeDesign(active.design):null;
}

export async function saveBrandingStudio(revision,{id,name,design,action}){
  return runTransaction(db,async tx=>{
    const ref=reference();
    const studio=studioFrom((await tx.get(ref)).data()||{});
    if(studio.revision!==revision)throw Error('Templates changed in another session. Reload before saving.');
    if(!/^[a-z0-9-]{1,64}$/.test(id)||!['save','apply','delete'].includes(action))throw Error('Invalid template action');
    const templates={...studio.templates};
    if(action==='delete'){
      if(studio.active===id||(!studio.active&&id==='existing'))throw Error('Apply another template before deleting the active one.');
      delete templates[id];
    }else{
      const label=name.trim().slice(0,80);
      if(!label)throw Error('Enter a template name');
      if(!templates[id]&&Object.keys(templates).length>=40)throw Error('Delete an unused template before adding another');
      templates[id]={name:label,design:normalizeDesign(design)};
    }
    const next={...studio,templates,active:action==='apply'?id:studio.active,revision:revision+1};
    tx.set(ref,{studio:next},{mergeFields:['studio']});
    return next;
  });
}
