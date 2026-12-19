import fs from 'node:fs';
import { parse } from '@babel/parser';
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(import.meta.url);
const scripts = [
  'src/booksenginex/BookAdmin.jsx',
  'src/booksenginex/ChapterWorkspace.jsx',
  'src/booksenginex/SourceWorkspace.jsx',
  'src/booksenginex/ImportWorkspace.jsx',
  'src/booksenginex/ValidationPanel.jsx',
  'src/booksenginex/BookRichEditor.jsx',
  'src/booksenginex/ModuleSettings.jsx',
  'src/booksenginex/BookDialogs.jsx',
  'src/booksenginex/BookLinksEditor.jsx',
  'src/booksenginex/BookAnalytics.jsx',
  'src/booksenginex/MediaLibrary.jsx',
  'src/booksenginex/BulkImport.jsx',
  ...fs.readdirSync('src/homesliderx').filter(file=>file.endsWith('.jsx') && file!=='Banner.jsx').map(file=>'src/homesliderx/'+file),
  ...fs.readdirSync('src/pages/admin').filter(file=>file.endsWith('.jsx')).map(file=>'src/pages/admin/'+file),
  ...['BlogDashboard','CreatePost','EditPost'].map(file=>'src/blogger/pages/'+file+'.jsx'),
  ...['BlogEditor','EditPost','PublishPanel','BlockRenderer','HtmlEditor','BlogPreview','BlogMediaPicker','PostSettings','SEOSettings','CategoryManager'].map(file=>'src/blogger/components/'+file+'.jsx').filter(fs.existsSync)
];
const types = new Set(['button','input','select','textarea','summary','option','label','h1','h2','h3','h4','legend','Button','Input','Select','Textarea','Field','Toggle','Check','Panel','Link','Control','BandControls','Section','IconPicker','PdfTemplatePicker']);
const clean = text=>String(text??'').replace(/\s+/g,' ').trim();
const safe = text=>clean(text).replace(/\b[A-Za-z0-9_-]{37,}\b/g,'[redacted]').replace(/\b(?:https?:\/\/)[^\s<>'"]+/g,url=>url.startsWith('https://onlibry.in')?url:'[service URL]').slice(0,175);
const raw=(node,code)=>node?code.slice(node.start,node.end):'';
const ident=(node,code)=>node?.type==='JSXIdentifier'?node.name:raw(node,code);
const readable = (node,code) => {
  if (!node) return '';
  if (node.type==='JSXText') return node.value;
  if (node.type==='StringLiteral'||node.type==='NumericLiteral') return String(node.value);
  if (node.type==='JSXExpressionContainer') {
    const v=node.expression;
    if (v.type==='StringLiteral'||v.type==='NumericLiteral') return String(v.value);
    if (v.type==='TemplateLiteral') return v.quasis.map((q,i)=>q.value.cooked+(i<v.expressions.length?' [...]':'')).join('');
    if (v.type==='ConditionalExpression') return [readable({type:'JSXExpressionContainer',expression:v.consequent},code),readable({type:'JSXExpressionContainer',expression:v.alternate},code)].filter(Boolean).join(' / ');
    return '';
  }
  return (node.children||[]).map(child=>child.openingElement && ['input','select','textarea','svg','option','a'].includes(ident(child.openingElement.name,code))?'':readable(child,code)).join(' ');
};
const attrNode=(el,key)=>el.attributes.find(a=>a.type==='JSXAttribute'&&a.name.name===key);
const attrs=(el,code,keys)=>Object.fromEntries(keys.map(key=>{
  const attr=attrNode(el,key);
  const val = attr?.value;
  let value = val?.type==='StringLiteral'?val.value:val?.type==='JSXExpressionContainer'?raw(val.expression,code):attr?'true':'';
  return [key,safe(value)];
}).filter(pair=>pair[1]));
const shallow=(node,fn)=>{
  if(!node||typeof node!=='object')return;
  if(Array.isArray(node)){node.forEach(e=>shallow(e,fn));return;}
  if(!node.type)return;
  fn(node);
  for(const [key,val] of Object.entries(node))if(!['loc','extra','tokens','comments'].includes(key))shallow(val,fn);
};
const output={};
for(const file of scripts){
  const code=fs.readFileSync(file,'utf8');
  const tree=parse(code,{sourceType:'module',plugins:['jsx']});
  const controls=[];
  const mappings=[];
  const seen=new Set();
  function walk(node,parents=[]){
    if(!node||typeof node!=='object')return;
    if(Array.isArray(node)){node.forEach(e=>walk(e,parents));return;}
    if(!node.type)return;
    if(node.type==='JSXElement'){
      const el=node.openingElement;
      let type=ident(el.name,code);
      if(types.has(type)){
        const fields=attrs(el,code,['id','name','type','min','max','step','minLength','maxLength','required','readOnly','multiple','accept','value','checked','defaultValue','placeholder','aria-label','disabled','onClick','onChange','to','title','label']);
        const parent=parents.findLast(p=>p.type==='JSXElement'&&p.openingElement.name.name==='label');
        let label=safe(readable(node,code))||fields['aria-label']||fields.label||fields.title;
        if(['input','textarea','select','Input','Select','Textarea'].includes(type)){
          label=safe(readable(parent,code))||fields['aria-label']||fields.label||fields.placeholder||fields.name||fields.id||fields.value||fields.checked||'';
        }
        if(type==='Link'&&!fields.to?.startsWith('/'))label='';
        if(type==='label')label='';
        if(type==='option')label=safe(readable(node,code))||fields.value;
        if(!label&&fields.onClick&&['button','Button'].includes(type))label='['+fields.onClick.match(/[a-zA-Z_$][\w$]*(?=\()/g)?.filter(v=>v!=='confirm').slice(0,3).join(', ')+']';
        if(label && label!=='[undefined]' && !/\.env|api[_ -]?key|bearer |secret|password|access[_ -]?token/i.test(label)){
          if(type==='input'&&fields.type==='checkbox')type='toggle';
          if(['input','select','textarea','toggle','Input','Select','Textarea','Field','Toggle','Check','Control'].includes(type))delete fields.onClick;
          const key=JSON.stringify([type,label,fields.type,fields.name,fields.value,fields.to,fields.id]);
          if(!seen.has(key)){
            seen.add(key);
            let confirm='';
            if(fields.onClick?.includes('confirm'))shallow(attrNode(el,'onClick'),item=>{
              if(item.type==='CallExpression'&&(item.callee.name==='confirm'||item.callee.property?.name==='confirm')){
                const candidate=item.arguments[0];
                if(candidate?.type==='StringLiteral')confirm=safe(candidate.value);
              }
            });
            const options=(node.children||[]).filter(e=>e.openingElement?.name?.name==='option').map(e=>safe(readable(e,code))).filter(Boolean);
            controls.push({type,label,line:node.loc.start.line,fields,options,confirm});
          }
        }
      }
    }
    if(node.type==='VariableDeclarator'&&/^(?:TABS|tabs|features|sectionLabels|profiles|PLACES*|.*Defaults|INITIAL|.*Fields)$/i.test(node.id?.name||'')&&node.init){
      const entries=[];
      shallow(node.init,item=>{
        if(item.type==='StringLiteral'&&item.value.length<=100&&!/secret|password|access[_ -]?token|https?:/i.test(item.value))entries.push(safe(item.value));
      });
      if(entries.length) mappings.push({key:node.id.name,line:node.loc.start.line,entries:[...new Set(entries)]});
    }
    const next=[...parents,node];
    for(const [key,val] of Object.entries(node))if(!['loc','extra','tokens','comments'].includes(key))walk(val,next);
  }
  walk(tree);
  output[path.basename(file,'.jsx')]={file,controls,mappings};
}
fs.writeFileSync('docs/manuals/source/control-inventory.json',JSON.stringify(output,null,2));
for(const [name, info] of Object.entries(output)){
  console.log(name,info.controls.length, info.controls.filter(x=>['h1','h2','h3','Panel'].includes(x.type)).map(x=>x.label).slice(0,24).join(' | '),info.mappings.filter(m=>/tabs/i.test(m.key)).map(m=>m.entries.join(', ')).join(' '));
}
