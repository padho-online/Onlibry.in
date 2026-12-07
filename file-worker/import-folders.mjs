import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const worker = 'onlibry.mdhabibul12212141.workers.dev';
const catalog = 'https://onlibry-main-api.mdhabibul12212141.workers.dev';
const quote = text => "'" + String(text).replace(/'/g,"''") + "'";

function fileKey(link) {
  try {
    const url = new URL(link, 'https://onlibry.in');
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    let match;
    if (url.hostname === 'onlibry.in' || url.hostname === 'www.onlibry.in') {
      match = /^\/viewer\/([^/]+)\/?$/.exec(url.pathname);
    } else if (url.hostname === worker) {
      match = /^\/(?:(?:view|download)\/)?([^/]+)\/?$/.exec(url.pathname);
    }
    return match ? decodeURIComponent(match[1]).replace(/\.pdf$/i,'') : '';
  } catch {
    return '';
  }
}

export function buildFolderImport(rows, files, reviewed = []) {
  const aliases = new Map();
  for (const file of files) {
    for (const key of new Set([file.id,file.cloudflare_key].filter(Boolean))) {
      if (!aliases.has(key)) aliases.set(key,new Set());
      aliases.get(key).add(file.id);
    }
  }
  const folders = new Map();
  const memberships = new Map();
  const unresolved = [];
  for (const row of rows) {
    const levels = [];
    for (let i=1;i<=10;i++) {
      const level = String(row['level'+i] || '').trim().normalize('NFC');
      if (!level) break;
      levels.push(level);
    }
    const link = String(row.link||'').trim();
    const key = fileKey(link);
    const ids = aliases.get(key);
    const contentShortcut = /^https:\/\/(?:www\.)?onlibry\.in\/(?:mock-tests|quizzes)(?:[/?#]|$)/i.test(link);
    if (link && !contentShortcut && (!ids || ids.size!==1)) {
      unresolved.push({path:levels,reason:ids?'ambiguous file':'unmatched link'});
    }
    const path = link ? levels.slice(0,-1) : levels;
    let parent = null;
    for (const [index,name] of path.entries()) {
      const sourcePath = JSON.stringify(path.slice(0,index+1));
      const id = 'folder_' + createHash('sha256').update(sourcePath).digest('hex').slice(0,32);
      if (!folders.has(id)) folders.set(id,{id,parent,name,sourcePath});
      parent=id;
    }
    if (parent && ids?.size===1) {
      const [fileId]=ids;
      memberships.set(JSON.stringify([fileId,parent]),{fileId,folderId:parent});
    } else if (ids?.size===1) unresolved.push({path:levels,reason:'file has no parent folder'});
  }
  const byPath = new Map([...folders.values()].map(folder=>[folder.sourcePath,folder.id]));
  const fileIds = new Set(files.map(file=>file.id));
  for (const row of reviewed) {
    const folderId = byPath.get(JSON.stringify(row.folderPath));
    if (!folderId || !fileIds.has(row.fileId)) throw Error('Reviewed membership references an unknown folder or file');
    memberships.set(JSON.stringify([row.fileId,folderId]),{fileId:row.fileId,folderId});
  }
  return {folders:[...folders.values()],memberships:[...memberships.values()],unresolved};
}

async function read(url) {
  const response=await fetch(url,{signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error('Catalog request failed: '+response.status);
  const result=await response.json();
  if(result.success!==true)throw Error('Invalid catalog response');
  return result;
}

async function run(output, reviewedPath) {
  const foldersUrl=new URL(process.env.VITE_SHEET_API_URL || '');
  if(foldersUrl.protocol!=='https:' || !['script.google.com','script.googleusercontent.com'].includes(foldersUrl.hostname)) {
    throw Error('Set VITE_SHEET_API_URL to the existing Google Apps Script folder feed');
  }
  foldersUrl.searchParams.set('action','getFolders');
  const filesUrl=new URL('/api/files?page=1&limit=200',catalog);
  const [source,first]=await Promise.all([read(foldersUrl),read(filesUrl)]);
  const files=[...first.files];
  const count=first.pagination.totalPages;
  if(!Number.isInteger(count)||count<0||count>50)throw Error('Invalid file catalog page count');
  for(let page=2;page<=count;page++){
    filesUrl.searchParams.set('page',page);
    files.push(...(await read(filesUrl)).files);
  }
  const reviewed=reviewedPath?JSON.parse(await readFile(reviewedPath,'utf8')):[];
  const planned=buildFolderImport(source.folders,files,reviewed);
  console.log({sourceRows:source.folders.length,folders:planned.folders.length,memberships:planned.memberships.length,unresolved:planned.unresolved.length});
  if(!output)return;
  const sql=[
    ...planned.folders.map(row=>'INSERT INTO content_folders (id,parent_id,name,source_path) VALUES ('+
      [quote(row.id),row.parent?quote(row.parent):'NULL',quote(row.name),quote(row.sourcePath)].join(',')+
      ') ON CONFLICT(id) DO NOTHING;'),
    ...planned.memberships.map(row=>'INSERT INTO file_folder_membership (file_id,folder_id) VALUES ('+
      [quote(row.fileId),quote(row.folderId)].join(',')+') ON CONFLICT DO NOTHING;')
  ].join('\n');
  await writeFile(output,sql+'\n',{flag:'wx'});
  await writeFile(output+'.unresolved.json',JSON.stringify(planned.unresolved,null,2)+'\n',{flag:'wx'});
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) await run(process.argv[2],process.argv[3]);
