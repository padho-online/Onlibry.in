import {readFile} from 'node:fs/promises';
import {getDocument,OPS} from 'pdfjs-dist/legacy/build/pdf.mjs';

export async function inspectMarkedPdf(bytes){
  const data=new Uint8Array(bytes);
  const doc=await getDocument({data,isEvalSupported:false}).promise;
  try{
    let stream='';
    for(let page=1;page<=doc.numPages;page++){
      let color;
      const {fnArray,argsArray}=await (await doc.getPage(page)).getOperatorList();
      for(const [index,operation] of fnArray.entries()){
        const args=argsArray[index];
        if([OPS.setFillRGBColor,OPS.setFillGray,OPS.setFillColor].includes(operation)){color=args[0];continue;}
        if(operation!==OPS.showText)continue;
        const text=args[0].map(glyph=>glyph?.unicode||'').join('');
        const option=/^([1-4])\.$/.exec(text.trim());
        stream+=option&&['#008000','#ff0000'].includes(color)
          ?' {option:'+option[1]+':'+(color==='#008000'?'correct':'incorrect')+'} ':text;
      }
    }
    const declaredCount=Number(stream.match(/Number of Questions\s*:\s*(\d+)/i)?.[1]);
    const durationMinutes=Number(stream.match(/Duration\s*:\s*(\d+)/i)?.[1]);
    const declaredMax=Number(stream.match(/Total Marks\s*:\s*(\d+)/i)?.[1]);
    if(!/Options shown in\s*green\s*color/i.test(stream)||!/Mandatory or Optional\s*:\s*Mandatory/i.test(stream))throw Error('Unsupported answer-key format');
    const chunks=stream.split(/Question Number\s*:\s*(\d+)\s*Question Id\s*:\s*(\d+)/i);
    const ids=new Set(),questions=[];
    for(let i=1;i<chunks.length;i+=3){
      const number=Number(chunks[i]),id=chunks[i+1],body=chunks[i+2];
      const points=body.match(/Correct Marks\s*:\s*(\d+(?:\.\d+)?)\s*Wrong Marks\s*:\s*(-?\d+(?:\.\d+)?)/i);
      const labels=[...body.matchAll(/\{option:([1-4]):(correct|incorrect)\}/g)];
      const answers=labels.filter(label=>label[2]==='correct');
      if(number!==questions.length+1||ids.has(id)||!points||labels.map(label=>label[1]).join('')!=='1234'||answers.length!==1)throw Error('Source metadata or answer marker missing at question '+number);
      ids.add(id);
      questions.push({number,id,correct:Number(points[1]),incorrect:Math.abs(Number(points[2])),options:labels.map(label=>label[1]),answer:answers[0][1]});
    }
    if(questions.length!==declaredCount||!declaredCount||!durationMinutes||questions.reduce((sum,q)=>sum+q.correct,0)!==declaredMax)throw Error('Source counts, duration or marks do not reconcile');
    return {questions,durationSeconds:durationMinutes*60,maxMarks:declaredMax};
  }finally{await doc.destroy();}
}

if(process.argv[2]){
  const {createHash}=await import('node:crypto');
  const bytes=await readFile(process.argv[2]);
  const manifest=await inspectMarkedPdf(bytes);
  const id=createHash('sha256').update(bytes).digest('hex');
  if(process.argv[3]){
    const {default:dotenv}=await import('dotenv');
    dotenv.config({path:'examenginex/.env.local',quiet:true});
    const target=new URL(process.argv[3]);
    if(target.protocol!=='https:'||target.username||target.password||target.port||!/^examenginex-staging\.[a-z0-9-]+\.workers\.dev$/.test(target.hostname))throw Error('Use the ExamEngineX staging Worker');
    const response=await fetch(new URL('/admin/jobs/'+id+'/source-audit',target),{
      method:'PUT',headers:{Authorization:'Bearer '+process.env.EXAM_GATEWAY_SECRET,'Content-Type':'application/json'},body:JSON.stringify(manifest),signal:AbortSignal.timeout(20000)
    });
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'Source audit rejected');
    console.log(JSON.stringify(result));
  }else console.log(JSON.stringify({id,questions:manifest.questions.length,durationSeconds:manifest.durationSeconds,maxMarks:manifest.maxMarks}));
}
