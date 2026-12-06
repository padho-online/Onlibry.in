import katex from 'katex';
import 'katex/dist/katex.min.css';

const mathToken=/(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$[^$\n]+?\$)/g;
function safeImage(value){
  if(typeof value!=='string')return null;
  try{
    const url=new URL(value);
    return url.protocol==='https:'&&!url.username&&!url.password&&['res.cloudinary.com','cdn.onlibry.in'].includes(url.hostname)?url.href:null;
  }catch{return null;}
}
export default function ExamContent({text,sourceAsset}){
  const image=safeImage(sourceAsset);
  const fragments=String(text||'').split(mathToken);
  return <div className="min-w-0 overflow-x-auto whitespace-pre-wrap break-words">
    {fragments.map((fragment,index)=>{
      if(index%2===0)return <span key={index}>{fragment}</span>;
      const display=fragment.startsWith('$$')||fragment.startsWith('\\[');
      const width=fragment.startsWith('$$')||fragment.startsWith('\\')?2:1;
      try{
        const html=katex.renderToString(fragment.slice(width,-width),{displayMode:display,throwOnError:true,trust:false,maxExpand:100,maxSize:20});
        return <span key={index} dangerouslySetInnerHTML={{__html:html}}/>;
      }catch{return <span key={index}>{fragment}</span>;}
    })}
    {image&&<details className="mt-2">
      <summary className="cursor-zoom-in text-sm text-emerald-900">View source diagram</summary>
      <a href={image} target="_blank" rel="noopener noreferrer"><img src={image} alt="Original question diagram" loading="lazy" className="mt-2 max-h-[60vh] max-w-full object-contain"/></a>
    </details>}
  </div>;
}
