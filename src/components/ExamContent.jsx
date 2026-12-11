import {useEffect,useState} from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import ExamDiagram from './ExamDiagram';

const mathToken=/(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$[^$\n]+?\$)/g;
const scriptToken=/(\^\^[^^\n]+\^\^|\^[^^\n]+\^)/g;
const svgToken=/(<svg\b[\s\S]*?<\/svg\s*>)/gi;

function renderFormattedText(text){
  return String(text||'').split(scriptToken).map((part,i)=>{
    if(part.startsWith('^^')&&part.endsWith('^^')&&part.length>4){
      return <sub key={i}>{part.slice(2,-2)}</sub>;
    }
    if(part.startsWith('^')&&part.endsWith('^')&&part.length>2){
      return <sup key={i}>{part.slice(1,-1)}</sup>;
    }
    return <span key={i}>{part}</span>;
  });
}

function renderMathText(text){
  return String(text||'').split(mathToken).map((fragment,index)=>{
    if(index%2===0){
      return <span key={index}>{renderFormattedText(fragment)}</span>;
    }

    const display=fragment.startsWith('$$')||fragment.startsWith('\\[');
    const width=fragment.startsWith('$$')||fragment.startsWith('\\')?2:1;

    try{
      const html=katex.renderToString(fragment.slice(width,-width),{
        displayMode:display,
        throwOnError:true,
        trust:false,
        maxExpand:100,
        maxSize:20
      });

      return <span
        key={index}
        className={display
          ?'block max-w-full overflow-x-auto overflow-y-hidden py-1'
          :'inline-block max-w-full overflow-x-auto overflow-y-hidden py-0.5 align-middle'}
        dangerouslySetInnerHTML={{__html:html}}
      />;
    }catch{
      return <span key={index}>{fragment}</span>;
    }
  });
}

function safeImage(value){
  if(typeof value!=='string')return null;
  try{
    const url=new URL(value);
    return url.protocol==='https:'&&
      !url.username&&
      !url.password&&
      ['res.cloudinary.com','cdn.onlibry.in'].includes(url.hostname)
      ?url.href:null;
  }catch{
    return null;
  }
}

export default function ExamContent({text,sourceAsset,loadCrop,className=''}){
  const [crop,setCrop]=useState(null);
  const [cropError,setCropError]=useState(false);
  const [zoom,setZoom]=useState(false);

  const privateCrop=typeof sourceAsset==='string'&&
    /^crop\/[a-f0-9]{64}\/[a-f0-9]{64}$/.test(sourceAsset);

  useEffect(()=>{
    if(!privateCrop||!loadCrop)return;

    let current=true;

    loadCrop(sourceAsset).then(value=>{
      if(current){
        setCrop({
          id:sourceAsset,
          url:'data:image/png;base64,'+value.base64
        });
        setCropError(false);
      }
    }).catch(()=>{
      if(current)setCropError(true);
    });

    return ()=>{
      current=false;
    };
  },[sourceAsset,loadCrop,privateCrop]);

  const image=privateCrop
    ?(crop?.id===sourceAsset?crop.url:null)
    :safeImage(sourceAsset);

  const fragments=String(text||'').split(svgToken);

  return <div className={`min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] ${className}`}>

    {fragments.map((fragment,index)=>{
      if(index%2===1){
        return <ExamDiagram key={index} svg={fragment}/>;
      }

      return <span key={index}>
        {renderMathText(fragment)}
      </span>;
    })}

    {privateCrop&&cropError&&!image&&
      <p role="status">Source crop unavailable</p>
    }

    {image&&<details className="mt-2">
      <summary className="cursor-zoom-in text-sm text-emerald-900">
        View source diagram
      </summary>

      {privateCrop
        ?<div className="mt-2 overflow-x-auto">
          <button
            type="button"
            className="my-1 rounded border px-2 py-1 text-sm"
            onClick={()=>setZoom(value=>!value)}
            aria-pressed={zoom}
          >
            {zoom?'Fit to panel':'Zoom source crop'}
          </button>

          <img
            src={image}
            alt="Original source crop"
            loading="lazy"
            className={zoom?'max-w-none':'max-w-full'}
            style={zoom?{width:'200%'}:undefined}
          />
        </div>
        :<a
          href={image}
          target="_blank"
          rel="noopener noreferrer"
        >
          <img
            src={image}
            alt="Original question diagram"
            loading="lazy"
            className="mt-2 max-h-[60vh] max-w-full object-contain"
          />
        </a>
      }
    </details>}

  </div>;
}