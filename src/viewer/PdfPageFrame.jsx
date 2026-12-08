import { useEffect, useState } from 'react';
import { readActiveBranding } from '../services/pdfBranding';
import { brandingText, fonts } from '../services/pdfBrandingDesign';
import logo from '../assets/logo.png';

const positions={left:'flex-start',center:'center',right:'flex-end'};
export function usePdfBranding(override){
  const [branding,setBranding]=useState(null);
  useEffect(()=>{
    if(override!==undefined)return;
    let current=true;
    readActiveBranding().then(value=>{if(current)setBranding(value);}).catch(()=>{});
    return ()=>{current=false;};
  },[override]);
  return override===undefined?branding:override;
}

function Band({design,band,context,scale}){
  const value=key=>design[band+key];
  if(!value('Enabled'))return null;
  const dimension=key=>value(key)*scale;
  const opacity=Math.round(value('Opacity')*2.55).toString(16).padStart(2,'0');
  const background=value('Gradient')
    ?`linear-gradient(90deg,${value('Color')}${opacity},${value('GradientColor')}${opacity})`
    :value('Color')+opacity;
  const border=value('Border')?`${dimension('BorderWidth')}px solid ${value('BorderColor')}`:undefined;
  const padding=Math.min(dimension('Padding'),dimension('Height')/4);
  const fontSize=Math.min(dimension('Size'),Math.max(0,(dimension('Height')-2*padding)*0.8));
  const logoPosition=value('LogoAlign');
  const centeredLogo=value('Logo')&&logoPosition==='center';
  const logoStyle={width:dimension('LogoSize'),maxHeight:centeredLogo?'48%':'100%'};
  const pageText=band==='footer'&&design.pageNumbers?brandingText(design.pageFormat,context):null;
  return <div className={"box-border flex min-w-0 items-center overflow-hidden "+(centeredLogo?"flex-col justify-center":"gap-1")}
    style={{width:value('Width')+'%',alignSelf:positions[value('Align')],height:dimension('Height'),background,
      padding,borderBottom:band==='header'?border:undefined,borderTop:band==='footer'?border:undefined,
      color:value('TextColor'),fontFamily:fonts[value('Font')],fontSize,fontWeight:value('Weight')}}>
    {value('Logo')&&logoPosition!=='right'&&<img src={logo} alt="" className="shrink-0 object-contain"
      style={logoStyle}/>}
    <span className={centeredLogo?'flex w-full min-w-0 gap-1':'contents'}>
      <span className="min-w-0 flex-1 truncate" style={{textAlign:value('TextAlign')}}>{brandingText(value('Text'),context)}</span>
      {pageText&&<span className="shrink-0 whitespace-nowrap">{pageText}</span>}
    </span>
    {value('Logo')&&logoPosition==='right'&&<img src={logo} alt="" className="shrink-0 object-contain"
      style={logoStyle}/>}
  </div>;
}

export default function PdfPageFrame({design,title,number,total,scale=1,children}){
  if(!design)return children;
  const context={title,number,total,url:design.websiteUrl};
  const padding=side=>(design['margin'+side]+design.contentSpacing)*scale;
  const strip=side=>design[side+'Strip']&&<div aria-hidden="true" className="shrink-0 self-stretch"
    style={{width:design[side+'StripWidth']*scale,background:design[side+'StripColor'],opacity:design[side+'StripOpacity']/100}}/>;
  return <div className="flex w-full flex-col" style={{background:design.pageBackground,
    border:design.pageBorder?`${design.pageBorderWidth*scale}px solid ${design.pageBorderColor}`:undefined}}>
    <Band {...{design,context,scale}} band="header"/>
    <div className="flex min-w-0">
      {strip('left')}
      <div className="min-w-0 flex-1" style={{padding:`${padding('Top')}px ${padding('Right')}px ${padding('Bottom')}px ${padding('Left')}px`}}>{children}</div>
      {strip('right')}
    </div>
    <Band {...{design,context,scale}} band="footer"/>
  </div>;
}
