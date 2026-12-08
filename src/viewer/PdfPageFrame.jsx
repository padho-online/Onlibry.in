import { useEffect, useState } from 'react';
import { readActiveBranding } from '../services/pdfBranding';
import { brandingForFile, brandingText, fonts, overlayRotationStyle } from '../services/pdfBrandingDesign';
import logo from '../assets/logo.png';

const positions={left:'flex-start',center:'center',right:'flex-end'};
export function usePdfBranding(override,fileId){
  const [branding,setBranding]=useState(null);
  useEffect(()=>{
    if(override!==undefined)return;
    let current=true;
    readActiveBranding().then(value=>{if(current)setBranding(value);}).catch(()=>{});
    return ()=>{current=false;};
  },[override]);
  return override===undefined?brandingForFile(branding,fileId):override;
}

function stripBackground(design,key){
  const opacity=Math.round(design[key+'Opacity']*255/100).toString(16).padStart(2,'0');
  const start=design[key+'Color']+opacity;
  return design[key+'Gradient']?`linear-gradient(90deg,${start},${design[key+'GradientColor']}${opacity})`:start;
}

function offset(design,key,scale){
  return `translate(${design[key+'OffsetX']*scale}px, ${design[key+'OffsetY']*scale}px)`;
}

function Band({design,band,context,scale,overlay=false}){
  const value=key=>design[band+key];
  if(!value('Enabled'))return null;
  const dimension=key=>value(key)*scale;
  const border=value('Border')?`${dimension('BorderWidth')}px solid ${value('BorderColor')}`:undefined;
  const padding=Math.min(dimension('Padding'),dimension('Height')/4);
  const fontSize=Math.min(dimension('Size'),Math.max(0,(dimension('Height')-2*padding)*0.8));
  const logoPosition=value('LogoAlign');
  const centeredLogo=value('Logo')&&logoPosition==='center';
  const logoStyle={width:dimension('LogoSize'),maxHeight:centeredLogo?'48%':'100%'};
  const pageText=band==='footer'&&design.pageNumbers?brandingText(design.pageFormat,context):null;
  return <div className={"box-border flex min-w-0 items-center overflow-hidden "+(centeredLogo?"flex-col justify-center":"gap-1")}
    style={{width:value('Width')+'%',alignSelf:positions[value('Align')],height:dimension('Height'),
      background:stripBackground(design,band),transform:overlay?offset(design,band,scale):undefined,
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

function Overlay({design,context,scale,rotation,pageRatio}){
  return <div className="pointer-events-none absolute left-1/2 top-1/2 z-10"
    style={overlayRotationStyle(rotation,pageRatio)}>
    {['left','right'].map(side=>{
      const key=side+'Strip';
      return design[key]&&<div key={side} aria-hidden="true" className="absolute inset-y-0"
        style={{[side]:0,width:design[key+'Width']*scale,
          background:stripBackground(design,key),transform:offset(design,key,scale)}}/>;
    })}
    {design.pageBorder&&<div aria-hidden="true" className="absolute inset-0 border-solid"
      style={{borderWidth:design.pageBorderWidth*scale,borderColor:design.pageBorderColor}}/>}
    <div className="absolute inset-x-0 top-0 flex flex-col"><Band {...{design,context,scale}} band="header" overlay/></div>
    <div className="absolute inset-x-0 bottom-0 flex flex-col"><Band {...{design,context,scale}} band="footer" overlay/></div>
  </div>;
}

export default function PdfPageFrame({design,title,number,total,scale=1,rotation=0,pageRatio=1,children}){
  if(!design)return children;
  const context={title,number,total,url:design.websiteUrl};
  if(design.renderingMode==='overlay')return <div className="relative isolate overflow-hidden">
    {children}
    <Overlay {...{design,context,scale,rotation,pageRatio}}/>
  </div>;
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
