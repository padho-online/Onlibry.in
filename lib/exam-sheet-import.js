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

async function loadSharedTab(id,tab){
  const url=new URL('https://docs.google.com/spreadsheets/d/'+id+'/gviz/tq');
  url.searchParams.set('sheet',tab);
  url.searchParams.set('headers','0');
  url.searchParams.set('range','A1:Z503');
  url.searchParams.set('tqx','out:json');
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000)});
  const raw=await response.text();
  const match=/google\.visualization\.Query\.setResponse\(([\s\S]+)\);?\s*$/.exec(raw);
  if(!response.ok||!match)throw Error('Cannot read '+tab+'. Share the sheet with link access or configure authorized Google Sheets access.');
  const data=JSON.parse(match[1]);
  if(data.status!=='ok'||!Array.isArray(data.table?.rows))throw Error('Cannot read tab '+tab);
  return data.table.rows.map(row=>row.c.map((cell,index)=>{
    if(!cell)return '';
    if(/date|timeofday/.test(data.table.cols?.[index]?.type||'')&&cell.v!==null)return '#SHEET_DATE_CHECK';
    return cell.f??cell.v??'';
  }));
}

export async function importExamSheet(input,env=process.env){
  const id=spreadsheetId(input);
  if(!id)throw Error('Enter a Google Sheet link or spreadsheet ID');
  const [config,data]=env.GOOGLE_SHEETS_API_KEY||env.GOOGLE_SHEETS_ACCESS_TOKEN?
    await loadGrid(id,env):await Promise.all(tabs.map(tab=>loadSharedTab(id,tab)));
  const result=buildTrustedSheet(config,data,'exam-'+randomUUID());
  const validation=validateExamDraft(result.draft);
  return {...result,validation};
}
