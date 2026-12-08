export const overlayFileLimit = 50;
export const overlayOffsetLimit = 180;

export const brandingDefaults = {
  renderingMode:'frame', overlayFileIds:[],
  headerOffsetX:0, headerOffsetY:0, footerOffsetX:0, footerOffsetY:0,
  leftStripOffsetX:0, leftStripOffsetY:0, rightStripOffsetX:0, rightStripOffsetY:0,
  leftStripGradient:false, leftStripGradientColor:'#065f46',
  rightStripGradient:false, rightStripGradientColor:'#065f46',
  headerEnabled:true, headerHeight:28, headerWidth:100, headerAlign:'left',
  headerTextAlign:'left', headerOpacity:100, headerText:'{title}',
  headerColor:'#047857', headerGradient:false, headerGradientColor:'#065f46',
  headerTextColor:'#ffffff', headerFont:'Sans serif', headerSize:12, headerWeight:'bold',
  headerLogo:true, headerLogoSize:17, headerLogoAlign:'left', headerPadding:8,
  headerBorder:false, headerBorderColor:'#34d399', headerBorderWidth:1,
  footerEnabled:true, footerHeight:24, footerWidth:100, footerAlign:'center',
  footerTextAlign:'center', footerOpacity:100, footerText:'{website}',
  footerColor:'#065f46', footerGradient:false, footerGradientColor:'#047857',
  footerTextColor:'#ffffff', footerFont:'Sans serif', footerSize:9, footerWeight:'normal',
  footerLogo:false, footerLogoSize:15, footerLogoAlign:'left', footerPadding:6,
  footerBorder:false, footerBorderColor:'#34d399', footerBorderWidth:1,
  websiteUrl:'https://onlibry.in', pageNumbers:true, pageFormat:'{page} / {pages}',
  linkedMargins:true, marginTop:12, marginRight:12, marginBottom:12, marginLeft:12,
  leftStrip:false, leftStripWidth:4, leftStripColor:'#047857', leftStripOpacity:100,
  rightStrip:false, rightStripWidth:4, rightStripColor:'#047857', rightStripOpacity:100,
  pageBorder:false, pageBorderColor:'#cbd5e1', pageBorderWidth:1,
  pageBackground:'#ffffff', contentSpacing:4
};

export const starters = {
  classic:{name:'Onlibry Classic',design:{...brandingDefaults}},
  academic:{name:'Academic Professional',design:{...brandingDefaults,headerColor:'#172554',footerColor:'#f1f5f9',footerTextColor:'#172554',headerFont:'Serif',pageBorder:true}},
  emerald:{name:'Emerald Modern',design:{...brandingDefaults,headerGradient:true,headerGradientColor:'#059669',leftStrip:true,rightStrip:true}},
  minimal:{name:'Minimal White',design:{...brandingDefaults,headerColor:'#ffffff',headerTextColor:'#1e293b',footerColor:'#ffffff',footerTextColor:'#334155',headerBorder:true,footerBorder:true,headerLogo:false,contentSpacing:0}},
  royal:{name:'Royal Premium',design:{...brandingDefaults,headerColor:'#10182c',footerColor:'#10182c',headerTextColor:'#f5d88a',footerTextColor:'#f5d88a',headerFont:'Serif',footerFont:'Serif',pageBorder:true,pageBorderColor:'#c09538',pageBorderWidth:2,leftStrip:true,rightStrip:true,leftStripColor:'#c09538',rightStripColor:'#c09538'}},
  exam:{name:'Exam Preparation',design:{...brandingDefaults,headerColor:'#14532d',headerSize:15,headerHeight:36,headerText:'{title}',footerText:'{url}',pageFormat:'Page {page} of {pages}'}}
};

export const fonts={'Sans serif':'Arial, sans-serif',Serif:'Georgia, serif',Monospace:'monospace'};
export const placeholders='{title}, {website}, {url}, {page}, {pages}';

export function brandingText(text, {title,number,total,url}){
  const values={title,website:'Onlibry.in',url,page:number,pages:total};
  return text.replace(/\{(title|website|url|page|pages)\}/g,(_,key)=>String(values[key]??''));
}

export function normalizeDesign(input={}){
  return Object.fromEntries(Object.entries(brandingDefaults).map(([key,fallback])=>{
    const value=input[key];
    if(key==='renderingMode')return [key,value==='overlay'?'overlay':'frame'];
    if(key==='overlayFileIds')return [key,Array.isArray(value)?
      [...new Set(value.filter(id=>typeof id==='string'&&id.length>0&&id.length<=120))].slice(0,overlayFileLimit):[]];
    if(typeof fallback==='boolean')return [key,typeof value==='boolean'?value:fallback];
    if(typeof fallback==='number'){
      if(/Offset[XY]$/.test(key))return [key,Number.isFinite(value)?
        Math.min(overlayOffsetLimit,Math.max(-overlayOffsetLimit,value)):fallback];
      const max=key.endsWith('Opacity')||key.endsWith('Width')&&['headerWidth','footerWidth'].includes(key)?100:180;
      return [key,typeof value==='number'&&Number.isFinite(value)?Math.min(max,Math.max(0,value)):fallback];
    }
    if(key.endsWith('Color')||key==='pageBackground')return [key,/^#[a-f\d]{6}$/i.test(value)?value:fallback];
    if(key.endsWith('Align'))return [key,['left','center','right'].includes(value)?value:fallback];
    if(key.endsWith('Font'))return [key,Object.hasOwn(fonts,value)?value:fallback];
    if(key.endsWith('Weight'))return [key,value==='bold'?'bold':'normal'];
    return [key,typeof value==='string'?value.slice(0,180):fallback];
  }));
}

export function brandingForFile(design,fileId){
  if(design?.renderingMode!=='overlay'||(fileId&&design.overlayFileIds?.includes(String(fileId))))return design;
  return {...design,renderingMode:'frame'};
}

export function overlayRotationStyle(rotation,pageRatio){
  const sideways=rotation%180!==0;
  return {
    width:sideways?100/pageRatio+'%':'100%',
    height:sideways?100*pageRatio+'%':'100%',
    transform:`translate(-50%, -50%) rotate(${rotation}deg)`
  };
}
