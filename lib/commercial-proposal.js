const normalize = value => typeof value==='string' ? value.trim().normalize('NFKC').toLowerCase() : '';

export function validateProposal(kind, draft, options) {
  if (!draft || typeof draft!=='object' || Array.isArray(draft)) throw Error('Invalid proposal');
  const patch = {};
  for (const [field,limit] of [['name',120],['description',800]]) {
    if(typeof draft[field]==='string') patch[field]=draft[field].trim().slice(0,limit);
  }
  for (const field of ['selling_price','original_price','validity_duration']) {
    const value=draft[field];
    if(typeof value==='number' && Number.isFinite(value) && value>=0 && value<=1000000 &&
       (field!=='validity_duration' || (Number.isInteger(value)&&value>=1&&value<=3650))) patch[field]=value;
  }
  if(['days','months','years','lifetime'].includes(draft.validity_unit)) patch.validity_unit=draft.validity_unit;
  const unresolved = [];
  const find = (items,name) => {
    const match=items.filter(item=>normalize(item.name)===normalize(name));
    if(match.length===1) return match[0];
    if(typeof name==='string' && name.trim()) unresolved.push(name.trim().slice(0,120));
    return null;
  };
  const items = (input, candidates, map) => {
    if(!Array.isArray(input) || input.length>100) return undefined;
    const matches=input.map(name=>find(candidates,name));
    return matches.every(Boolean)?[...new Set(matches)].map(map):undefined;
  };
  if(kind==='plan') {
    if(['custom','category','complete','all_website'].includes(draft.plan_type)) patch.plan_type=draft.plan_type;
    if(typeof draft.category==='string') {
      const category=find(options.categories.map(name=>({name})),draft.category);
      if(category) patch.category=category.name;
    }
    const ids=items(draft.packageNames,options.packages,item=>item.id);
    if(ids) patch.packageIds=ids;
  } else {
    for(const field of ['ad_free_benefits','download_permissions']) {
      if(typeof draft[field]==='boolean') patch[field]=draft[field];
    }
    const selected=items(draft.contentNames,options.content,({type,id})=>({type,id}));
    if(selected) patch.included_content=selected;
  }
  return {
    patch,
    unresolved,
    clarification:typeof draft.clarification==='string'?draft.clarification.trim().slice(0,300):''
  };
}

export async function fetchProposal(kind, prompt) {
  const apiKey=process.env.GEMINI_API_KEY;
  const model=process.env.GEMINI_MODEL;
  if(!apiKey || !/^gemini-[a-z0-9.-]+$/.test(model||'')) {
    throw Object.assign(Error('Gemini proposals are unavailable'),{status:503});
  }
  const response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent',{
    method:'POST',
    headers:{'Content-Type':'application/json','x-goog-api-key':apiKey},
    redirect:'error',
    signal:AbortSignal.timeout(15000),
    body:JSON.stringify({
      systemInstruction:{parts:[{text:'Translate the supplied '+kind+' instruction in English, Hindi or Hinglish into a JSON draft. Include only fields explicitly requested. Common fields: name, description, selling_price, original_price, validity_duration, validity_unit (days, months, years, lifetime). Plan fields: plan_type (custom, category, complete, all_website), category, packageNames (names quoted from the instruction). Package fields: contentNames (exact names quoted from the instruction), ad_free_benefits, download_permissions. Never invent content identifiers. When necessary return clarification in the language of the instruction. Never output user actions, access grants, or payment actions.'}]},
      contents:[{parts:[{text:prompt}]}],
      generationConfig:{responseMimeType:'application/json'}
    })
  });
  if(!response.ok) throw Object.assign(Error('Gemini could not generate a proposal'),{status:502});
  const output=(await response.json()).candidates?.[0]?.content?.parts?.map(part=>part.text||'').join('');
  if(!output) throw Object.assign(Error('Gemini returned an empty proposal'),{status:502});
  return JSON.parse(output);
}
