const endpoint='https://generativelanguage.googleapis.com/v1beta';

async function problem(response){
  const body=await response.json().catch(()=>null);
  const status=body?.error?.status;
  const detail=typeof status==='string'&&/^[A-Z_]{3,50}$/.test(status)?` (${status})`:'';
  return Error(`Gemini HTTP ${response.status}${detail}`);
}

export function readGroundedInteraction(value){
  if(value.status!=='completed')throw Error('Incomplete interaction');
  const steps=value.steps||[];
  const blocks=steps.filter(step=>step.type==='model_output').flatMap(step=>step.content||[])
    .filter(block=>block.type==='text'&&typeof block.text==='string');
  const usage=value.usage||{};
  const billed=(usage.grounding_tool_count||[]).filter(tool=>tool.type==='google_search')
    .reduce((sum,tool)=>sum+Number(tool.count||0),0);
  const queries=steps.filter(step=>step.type==='google_search_call')
    .flatMap(step=>step.arguments?.queries||[]).filter(query=>typeof query==='string'&&query.trim()).length;
  const hasResults=steps.some(step=>step.type==='google_search_result'&&step.result?.length>0);
  const hasCitations=blocks.some(block=>block.annotations?.some(note=>note.type==='url_citation'&&/^https:\/\//i.test(note.url||'')));
  return {text:blocks.map(block=>block.text).join('\n'), grounded:billed>0||hasResults||hasCitations,
    searches:billed||queries||Number(hasResults||hasCitations), inputTokens:Number(usage.total_input_tokens||0),
    outputTokens:Number(usage.total_output_tokens||0)+Number(usage.total_thought_tokens||0)};
}

export async function groundedGemini(env,input){
  const model=String(env.GEMINI_MODEL||'').trim().replace(/^models\//,'');
  if(!/^[a-z0-9.-]+$/i.test(model)||!env.GEMINI_API_KEY)throw Error('Gemini research configuration is missing');
  const headers={'x-goog-api-key':env.GEMINI_API_KEY,'Content-Type':'application/json'};
  const prompt='Run Google Search before answering. Check current official sources before reporting that no evidence is available.\n\n'+input;
  const response=await fetch(endpoint+'/interactions',{method:'POST',headers:{...headers,'Api-Revision':'2026-05-20'},
    body:JSON.stringify({model,tools:[{type:'google_search'}],input:prompt,generation_config:{tool_choice:'any'}}),
    signal:AbortSignal.timeout(65000)});
  let previous;
  if(response.ok){
    previous=readGroundedInteraction(await response.json());
    if(previous.grounded)return previous;
  }else{
    if(![400,404].includes(response.status))throw await problem(response);
    await response.body?.cancel();
  }

  // Some models or account configurations support the same search tool only on generateContent.
  const fallback=await fetch(`${endpoint}/models/${encodeURIComponent(model)}:generateContent`,{method:'POST',headers,
    body:JSON.stringify({contents:[{parts:[{text:prompt}]}],tools:[{googleSearch:{}}]}),signal:AbortSignal.timeout(45000)});
  if(!fallback.ok)throw await problem(fallback);
  const value=await fallback.json();
  const candidate=value.candidates?.[0];
  const grounding=candidate?.groundingMetadata;
  const searches=(grounding?.webSearchQueries||[]).filter(query=>typeof query==='string'&&query.trim()).length;
  const usage=value.usageMetadata||{};
  return {text:(candidate?.content?.parts||[]).filter(part=>!part.thought).map(part=>part.text||'').join('\n'),
    grounded:searches>0||Boolean(grounding?.groundingChunks?.length),searches:searches||Number(Boolean(grounding?.groundingChunks?.length)),
    inputTokens:(previous?.inputTokens||0)+Number(usage.promptTokenCount||0),
    outputTokens:(previous?.outputTokens||0)+Number(usage.candidatesTokenCount||0)+Number(usage.thoughtsTokenCount||0)};
}

export async function recordGroundedUsage(db,run,result){
  const {inputTokens:i,outputTokens:o,searches}=result;
  await db.prepare('UPDATE api_usage SET input_tokens=?,output_tokens=?,search_count=?,estimated_cost_inr=? WHERE run_id=?')
    .bind(i,o,searches,118*((i*.30+o*2.50)/1e6+searches*.014),run).run();
}

export async function researchIntervalReady(db,hours,now){
  const last=await db.prepare(`SELECT u.created_at,u.operation,s.message AS failure
    FROM api_usage u LEFT JOIN sync_logs s ON s.run_id=u.run_id AND s.engine='AutoBlogX V7.2' AND s.status='ERROR'
    WHERE u.operation LIKE 'autoblogx_auto_%' OR u.operation LIKE 'autoblogx_20%' OR u.operation LIKE 'autoblogx_manual_%'
    ORDER BY u.created_at DESC,u.rowid DESC LIMIT 1`).first();
  if(!last)return true;
  const age=now-Date.parse(last.created_at.replace(' ','T')+(last.created_at.endsWith('Z')?'':'Z'));
  // An attempt made before this client could read grounding may recover on the
  // next ordinary cron. The new operation marker restores the normal interval.
  const legacyFailure=!/autoblogx_(auto|manual)_grounded_/.test(last.operation)&&
    ['Missing grounded results','Gemini HTTP 400'].includes(last.failure);
  return age>=(legacyFailure?5*60000:hours*3600000);
}
