// MasterCronX production automation, consolidated into SchedulerX.
// The former standalone mastercronx Worker is retired after this handler is
// deployed. It dispatches the existing Vercel automation endpoints and the
// scheduler tick with the same credentials and timeout behaviour.
const CONFIG = Object.freeze({ VERSION: "1.3.0", SCHEDULER_ATTEMPTS: 4, REQUEST_TIMEOUT: 330000 });
const PIPELINE = [['AutoComposeX','compose-tick'],['AutoApproveX','approval-tick'],['AutoPublishX','transfer-tick']];
const INDEPENDENT = [['Combined Current Affairs','combined-tick'],['Combined history','combined-reconcile-tick'],
  ['Individual reconciliation','individual-reconcile-tick'],['Media cleanup','cleanup-tick']];

function getConfig(env) {
  const baseUrl = String(env.SCHEDULERX_URL || "").trim().replace(/\/+$/, "");
  if (baseUrl !== "https://onlibry.in") throw new Error("Invalid production SCHEDULERX_URL");
  if (!env.SCHEDULERX_SECRET) throw new Error("Missing SCHEDULERX_SECRET");
  const headers = { "x-scheduler-secret": env.SCHEDULERX_SECRET, "accept": "application/json" };
  if (env.VERCEL_BYPASS_SECRET) headers["x-vercel-protection-bypass"] = env.VERCEL_BYPASS_SECRET;
  const renderQueueUrl = env.RENDER_QUEUE_URL || '';
  const renderQueueSecret = env.RENDER_QUEUE_SECRET || '';
  if (renderQueueUrl && (!['https://onlibry.in/api/render-queue',
    'https://onlibry-web.mdhabibul12212141.workers.dev/api/render-queue'].includes(renderQueueUrl) || renderQueueSecret.length < 32)) {
    throw new Error('Invalid rendering callback configuration');
  }
  return { baseUrl, headers, renderQueueUrl, renderQueueSecret };
}

async function drainRendering(config) {
  const response = await fetch(config.renderQueueUrl, {
    method: 'POST',
    headers: { 'X-Render-Queue-Secret': config.renderQueueSecret },
    signal: AbortSignal.timeout(60_000),
    redirect: 'error',
  });
  if (!response.ok) throw new Error(`Render queue HTTP ${response.status}`);
  return response.json();
}

async function callAPI(config, engine, path) {
  const started = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CONFIG.REQUEST_TIMEOUT);
  try {
    const response = await fetch(`${config.baseUrl}${path}`, {
      method: "POST", headers: config.headers, signal: controller.signal, redirect: "manual"
    });
    console.log(`[${engine}] HTTP:`, response.status);
    const result = await response.json().catch(()=>null);
    if (!response.ok) {
      const detail=typeof result?.error==='string'?`: ${result.error.slice(0,200)}`:'';
      throw new Error(`HTTP ${response.status}${detail}`);
    }
    if (!result || typeof result!=='object') throw new Error('Invalid scheduler response');
    if (typeof result?.data?.error === 'string') throw new Error(result.data.error);
    console.log(`[${engine}] Result:`, JSON.stringify(result));
    console.log(`[${engine}] Duration:`, `${Date.now() - started}ms`);
    return result;
  } catch (error) {
    if (controller.signal.aborted) throw new Error(`${engine} request timed out`);
    throw error;
  } finally { clearTimeout(timeout); }
}

async function detectExam(config) { return callAPI(config, "AutoDetectX:Exam", "/api/instagram-autodetect?action=tick&kind=exam"); }
async function detectBlog(config) { return callAPI(config, "AutoDetectX:Blog", "/api/instagram-autodetect?action=tick&kind=blog"); }
async function detectCurrentAffairs(config) { return callAPI(config, "AutoDetectX:CurrentAffairs", "/api/instagram-autodetect?action=tick&kind=currentaffairs"); }
async function autoRender(config) { return callAPI(config, "AutoRenderX", "/api/instagram-autorender?action=tick"); }
const stage=(config,[name,action])=>runTask(name,()=>callAPI(config,name,`/api/instagram-autorender?action=${action}`));

async function approvalPipeline(config) {
  const results=[];
  for(const item of PIPELINE)results.push(await stage(config,item));
  return results;
}

async function scheduler(config) {
  let attempts = 0;
  let lastResult = null;
  for (let i = 0; i < CONFIG.SCHEDULER_ATTEMPTS; i++) {
    attempts++;
    console.log(`[SchedulerX] Attempt ${attempts}`);
    lastResult = await callAPI(config, "SchedulerX", "/api/instagram-scheduler?action=tick");
    const data = lastResult?.data;
    if (data?.idle || data?.failed || data?.skipped || data?.blocked) break;
  }
  console.log("[SchedulerX] Execution completed", JSON.stringify({ attempts }));
  return { attempts, lastResult };
}

async function runTask(name, task) {
  const started = Date.now();
  console.log(`[${name}] Started`);
  try {
    const result = await task();
    return { engine: name, status: "completed", durationMs: Date.now() - started, result };
  } catch (error) {
    console.error(`[${name}] Error:`, error?.message || String(error));
    return { engine: name, status: "error", durationMs: Date.now() - started, error: error?.message || String(error) };
  }
}

export async function executeMaster(event, env) {
  const started = Date.now();
  const config = getConfig(env);
  const executionId = crypto.randomUUID();
  console.log("[SchedulerX] Master execution started", JSON.stringify({
    version: CONFIG.VERSION, executionId, cron: event.cron,
    scheduledTime: new Date(event.scheduledTime).toISOString()
  }));
  const results = (await Promise.all([
    runTask("AutoDetectX:Exam", () => detectExam(config)),
    runTask("AutoDetectX:Blog", () => detectBlog(config)),
    runTask("AutoDetectX:CurrentAffairs", () => detectCurrentAffairs(config)),
    runTask("AutoRenderX", () => autoRender(config)),
    approvalPipeline(config),
    ...INDEPENDENT.map(item=>stage(config,item)),
    runTask("SchedulerX", () => scheduler(config)),
    ...(config.renderQueueUrl ? [runTask('Render queue', () => drainRendering(config))] : []),
  ])).flat();
  const completed = results.filter(item => item.status === "completed").length;
  const failed = results.filter(item => item.status === "error").length;
  const summary = {
    executionId, version: CONFIG.VERSION, totalTasks: results.length, completed, failed,
    durationMs: Date.now() - started,
    engines: results.map(item => ({
      engine: item.engine, status: item.status, durationMs: item.durationMs,
      ...(item.error ? { error: item.error } : {})
    }))
  };
  console.log("[SchedulerX] Execution summary:", JSON.stringify(summary));
  if (failed > 0) throw new Error(`SchedulerX: ${failed} task(s) failed`);
  console.log("[SchedulerX] Execution completed");
}

export const masterHealth = () => ({
  name: "SchedulerX",
  version: CONFIG.VERSION,
  environment: "production",
  status: "online",
  engines: ["AutoDetectX:Exam", "AutoDetectX:Blog", "AutoDetectX:CurrentAffairs", "AutoRenderX", ...PIPELINE.map(([name])=>name),
    ...INDEPENDENT.map(([name])=>name), "SchedulerX"]
});
