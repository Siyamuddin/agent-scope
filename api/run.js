import { createHash, timingSafeEqual } from 'node:crypto';
import { DEFAULT_MODEL, LIMITS, runLiveAgent } from '../lib/live-agent.mjs';
import { runProjectAgent } from '../lib/project-agent.mjs';
import { cleanProject, PROJECT_GOAL } from '../public/project-core.mjs';
import { DEFAULT_PROMPT } from '../public/runtime.mjs';

export const config = { maxDuration: 120 };
// JSON escaping can expand a valid 10 KB upload up to sixfold. The file
// contents still have their independent 10 KB validation after parsing.
const MAX_REQUEST_BYTES = 80000;

function authorized(given, expected) {
  if (typeof given !== 'string' || !given || !expected || given.length > 256) return false;
  const hash = text => createHash('sha256').update(text).digest();
  return timingSafeEqual(hash(given), hash(expected));
}

/** Vercel supplies req.body; the dependency-free local server supplies a stream. */
async function requestBody(req) {
  if (req.body !== undefined) return req.body;
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const chunks = [];
    const cleanup = () => {
      clearTimeout(timeout);
      req.off('data', onData); req.off('end', onEnd);
      req.off('aborted', onAbort); req.off('error', onError);
    };
    const fail = (status, message) => {
      cleanup(); req.resume?.();
      reject(Object.assign(new Error(message), { status }));
    };
    const onData = chunk => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buffer.length;
      if (bytes > MAX_REQUEST_BYTES) return fail(413, 'Request body is too large.');
      chunks.push(buffer);
    };
    const onEnd = () => { cleanup(); resolve(Buffer.concat(chunks).toString('utf8')); };
    const onAbort = () => fail(400, 'Request body was interrupted.');
    const onError = () => fail(400, 'Request body could not be read.');
    const timeout = setTimeout(() => fail(408, 'Request body timed out.'), 5000);
    timeout.unref?.();
    req.on('data', onData); req.on('end', onEnd);
    req.on('aborted', onAbort); req.on('error', onError);
  });
}

export function createRunHandler({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed.' }); }
    if (!env.OPENAI_API_KEY || !env.AGENTSCOPE_DEMO_TOKEN) return res.status(503).json({ error: 'Live mode is not configured. Set OPENAI_API_KEY and AGENTSCOPE_DEMO_TOKEN as server-only Vercel environment variables, then redeploy. Offline mode remains available.', code: 'LIVE_NOT_CONFIGURED' });
    if (!authorized(req.headers['x-demo-token'], env.AGENTSCOPE_DEMO_TOKEN)) return res.status(401).json({ error: 'A valid presenter access token is required for paid live requests.', code: 'TOKEN_REQUIRED' });
    const contentType = req.headers['content-type'] || '';
    if (!contentType.includes('application/json')) return res.status(415).json({ error: 'Use application/json.' });
    if (Number(req.headers['content-length'] || 0) > MAX_REQUEST_BYTES) return res.status(413).json({ error: 'Request body is too large.' });
    let body;
    try { body = await requestBody(req); } catch (error) { return res.status(error.status || 400).json({ error: error.message }); }
    try { if (typeof body === 'string') body = JSON.parse(body); } catch { return res.status(400).json({ error: 'Invalid JSON body.' }); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(400).json({ error: 'Expected a JSON object.' });
    if (Buffer.byteLength(JSON.stringify(body), 'utf8') > MAX_REQUEST_BYTES) return res.status(413).json({ error: 'Request body is too large.' });
    const prompt = body.prompt === undefined ? (body.projectFiles === undefined ? DEFAULT_PROMPT : PROJECT_GOAL) : body.prompt;
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > LIMITS.promptCharacters) return res.status(400).json({ error: `Prompt must contain 1–${LIMITS.promptCharacters} characters.` });
    let projectFiles;
    if (body.projectFiles!==undefined) {
      try {projectFiles=cleanProject(body.projectFiles);} catch(error) {return res.status(400).json({error:error.message});}
    }
    // Live model runs use the genuine fixture. Edge-case provider decisions belong to labelled offline demos.
    if (body.scenario && body.scenario !== 'success') return res.status(400).json({ error: 'Live mode supports the shipping-rule task. Use offline mode for controlled failure scenarios.' });
    if (body.apiKey || body.openaiKey) return res.status(400).json({ error: 'Do not send provider API keys from the browser. Configure the key in Vercel.' });

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    const controller = new AbortController();
    const disconnect = () => { if (!res.writableEnded) controller.abort(); };
    req.on?.('aborted', disconnect);
    res.on?.('close', disconnect);
    try {
      if(projectFiles) await runProjectAgent({files:projectFiles,prompt,apiKey:env.OPENAI_API_KEY,model:env.OPENAI_MODEL||DEFAULT_MODEL,signal:controller.signal,fetchImpl,
        onEvent:event=>{if(!res.writableEnded&&!res.destroyed)res.write(JSON.stringify(event)+'\n');},
      });
      else await runLiveAgent({ apiKey: env.OPENAI_API_KEY, model: env.OPENAI_MODEL || DEFAULT_MODEL, prompt, signal: controller.signal, fetchImpl,
        onEvent: event => { if (!res.writableEnded && !res.destroyed) res.write(JSON.stringify(event) + '\n'); },
      });
    } catch {
      if (!res.writableEnded && !res.destroyed) res.write(JSON.stringify({ id: -1, kind: 'error', phase: 'complete', title: 'Run failed', detail: 'The server could not start the agent. Check deployment configuration.' }) + '\n');
    } finally {
      req.off?.('aborted', disconnect); res.off?.('close', disconnect);
      if (!res.writableEnded && !res.destroyed) res.end();
    }
  };
}

export default createRunHandler();
