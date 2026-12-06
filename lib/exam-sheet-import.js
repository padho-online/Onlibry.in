import {readNamedXlsxSheets} from '../src/utils/examImportParser.js';
import {randomUUID} from 'node:crypto';
import {buildTrustedSheet,validateExamDraft} from '../examenginex/trusted-import.js';

const tabs=['config','exam data'];
export function spreadsheetId(input) {
  if(typeof input!=='string')return null;
  const value=input.trim();
  if(/^[\w-]{15,120}$/.test(value))return value;
  try{
    const url=new URL(value);
    if(url.origin!=='https://docs.google.com'||url.username||url.password)return null;
    return /^\/spreadsheets\/d\/([\w-]{15,120})(?:\/|$)/.exec(url.pathname)?.[1]||null;
  }catch{return null;}
}

function normalizeGrid(cell){
  if(!cell)return '';
  if(cell.effectiveValue?.errorValue)return '#INVALID_SHEET_CELL';
  const format=cell.effectiveFormat?.numberFormat?.type;
  if(['DATE','DATE_TIME','TIME'].includes(format)&&cell.effectiveValue?.numberValue!==undefined)return '#SHEET_DATE_CHECK';
  const formula=cell.userEnteredValue?.formulaValue;
  if(/^=IMAGE\(/i.test(formula||''))return formula;
  return cell.userEnteredValue?.stringValue??cell.formattedValue??'';
}

async function loadGrid(id,{GOOGLE_SHEETS_API_KEY:key,GOOGLE_SHEETS_ACCESS_TOKEN:token}){
  const url=new URL('https://sheets.googleapis.com/v4/spreadsheets/'+id);
  for(const tab of tabs)url.searchParams.append('ranges',"'"+tab+"'!A1:Z503");
  url.searchParams.set('fields','sheets(properties(title),data(rowData(values(formattedValue,userEnteredValue,effectiveValue,effectiveFormat(numberFormat)))) )'.replaceAll(' ',''));
  if(key&&!token)url.searchParams.set('key',key);
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000),headers:token?{Authorization:'Bearer '+token}:{}});
  if(!response.ok)throw Error('Google Sheets could not read this spreadsheet. Verify sharing and both tab names.');
  const data=await response.json();
  return tabs.map(title=>{
    const sheet=data.sheets?.find(item=>item.properties?.title===title);
    if(!sheet)throw Error('Missing tab '+title);
    return (sheet.data?.[0]?.rowData||[]).map(row=>(row.values||[]).map(normalizeGrid));
  });
}

async function loadSharedWorkbook(id){
  const url=new URL('https://docs.google.com/spreadsheets/d/'+id+'/export?format=xlsx');
  const options={redirect:'manual',signal:AbortSignal.timeout(15000)};
  let response=await fetch(url,options);
  if(response.status>=300&&response.status<400&&response.headers.has('Location')){
    const target=new URL(response.headers.get('Location'),url);
    if(target.protocol!=='https:'||target.port||target.username||target.password||
        !/^doc-[a-z0-9-]+-sheets\.googleusercontent\.com$/.test(target.hostname)||!target.pathname.startsWith('/export/')){
      throw Error('Cannot open the Google workbook export. Verify link sharing.');
    }
    response=await fetch(target,options);
  }
  if(!response.ok||!response.body||!response.headers.get('Content-Type')?.includes('spreadsheetml')){
    throw Error('Cannot read this spreadsheet. Verify link sharing or use authorized Google Sheets access.');
  }
  const reader=response.body.getReader();
  const chunks=[];
  let size=0;
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    size+=value.byteLength;
    if(size>8*1024*1024){await reader.cancel();throw Error('Google Sheet export exceeds 8 MB');}
    chunks.push(value);
  }
  return readNamedXlsxSheets(new Uint8Array(Buffer.concat(chunks)).buffer,tabs);
}

export async function importExamSheet(input,env=process.env){
  const id=spreadsheetId(input);
  if(!id)throw Error('Enter a Google Sheet link or spreadsheet ID');
  const [config,data]=env.GOOGLE_SHEETS_API_KEY||env.GOOGLE_SHEETS_ACCESS_TOKEN?
    await loadGrid(id,env):await loadSharedWorkbook(id);
  const result=buildTrustedSheet(config,data,'exam-'+randomUUID());
  const validation=validateExamDraft(result.draft);
  return {...result,validation};
}
