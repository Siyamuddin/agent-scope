import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { createRunHandler } from '../api/run.js';
import { runLiveAgent, LIMITS } from '../lib/live-agent.mjs';
import { initialTasks } from '../public/runtime.mjs';

const env = { OPENAI_API_KEY: 'test-key-not-a-real-secret', AGENTSCOPE_DEMO_TOKEN: 'presenter-test-token' };
function request(body = { prompt: 'Fix the shipping boundary.' }, token = env.AGENTSCOPE_DEMO_TOKEN) {
  return Object.assign(new EventEmitter(), { method: 'POST', headers: { 'content-type': 'application/json', 'x-demo-token': token }, body });
}
function response() {
  return Object.assign(new EventEmitter(), { statusCode: 0, headers: {}, chunks: [], writableEnded: false, destroyed: false,
    setHeader(k, v) { this.headers[k] = v; }, status(code) { this.statusCode = code; return this; },
    json(value) { this.jsonValue = value; this.writableEnded = true; return this; },
    write(text) { this.chunks.push(text); }, end() { this.writableEnded = true; }, flushHeaders() {},
  });
}
const tool = (name, args, id) => ({ type: 'function_call', name, arguments: JSON.stringify(args), call_id: id });
const message = text => ({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
function successfulProvider(seen = []) {
  const replies = [
    [tool('inspect_workspace', {}, 'c1')],
    [tool('plan_tasks', { tasks: initialTasks() }, 'c2')],
    [tool('read_file', { path: 'src/shipping.json' }, 'c3')],
    [tool('patch_rule', { freeThreshold: 50, baseFee: 4.99, inclusive: true }, 'c4')],
    [tool('run_tests', {}, 'c5')],
    [message('Changed > to >= at the $50 boundary; five tests passed.')],
  ];
  let index = 0;
  return async (url, options) => { seen.push({ url, options, body: JSON.parse(options.body) }); return { ok: true, json: async () => ({ status: 'completed', output: replies[index++] || [message('Finished.')], usage: { input_tokens: 100, output_tokens: 20 } }) }; };
}

test('missing configuration fails clearly without making a paid request', async () => {
  const res = response();
  await createRunHandler({ env: {}, fetchImpl: () => { throw new Error('must not fetch'); } })(request(), res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.jsonValue.code, 'LIVE_NOT_CONFIGURED');
});

test('incorrect presenter token is rejected before OpenAI call', async () => {
  const res = response();
  await createRunHandler({ env, fetchImpl: () => { throw new Error('must not fetch'); } })(request(undefined, 'wrong'), res);
  assert.equal(res.statusCode, 401);
});

test('request validation rejects huge prompts, API keys and controlled offline cases', async () => {
  for (const body of [{ prompt: 'x'.repeat(2001) }, { prompt: '' }, { apiKey: 'do-not-send-this' }, { scenario: 'cycle' }]) {
    const res = response();
    await createRunHandler({ env, fetchImpl: () => { throw new Error('must not fetch'); } })(request(body), res);
    assert.equal(res.statusCode, 400);
  }
});

test('live mock executes actual tools, streams full trace, keeps provider key server-side', async () => {
  const seen = [], res = response();
  await createRunHandler({ env, fetchImpl: successfulProvider(seen) })(request(), res);
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['Content-Type'], /ndjson/);
  const serialized = res.chunks.join('');
  const events = serialized.trim().split('\n').map(s => JSON.parse(s));
  assert.equal(events.at(-1).kind, 'complete');
  assert.equal(events.at(-1).data.verified, true);
  assert.equal(events.at(-1).state.modelCalls, 6);
  assert.equal(events.at(-1).state.tests.length, 5);
  assert.ok(!serialized.includes(env.OPENAI_API_KEY));
  assert.ok(!serialized.includes(env.AGENTSCOPE_DEMO_TOKEN));
  assert.ok(seen.every(s => s.body.store === false));
  assert.ok(seen.every(s => s.body.parallel_tool_calls === false));
  assert.ok(seen[1].body.input.some(item => item.type === 'function_call_output'));
});

test('a model claiming success without tests produces incomplete result', async () => {
  const result = await runLiveAgent({ apiKey: 'test', fetchImpl: async () => ({ ok: true, json: async () => ({ output: [message('I fixed it and all tests passed.')] }) }) });
  assert.equal(result.verified, false);
  assert.equal(result.finalState.status, 'incomplete');
  assert.ok(!result.summary.includes('I fixed'));
});

test('full encrypted reasoning API items are replayed but not exposed to browser events', async () => {
  const seen = [], events = [];
  let n = 0;
  const fetchImpl = async (_, options) => {
    seen.push(JSON.parse(options.body));
    return { ok: true, json: async () => ({ output: n++ ? [message('Cannot complete.')] : [{ type: 'reasoning', id: 'r1', encrypted_content: 'opaque-secret-reasoning' }, tool('inspect_workspace', {}, 'call1')] }) };
  };
  await runLiveAgent({ apiKey: 'test', onEvent: e => events.push(e), fetchImpl });
  assert.ok(seen[1].input.some(item => item.encrypted_content === 'opaque-secret-reasoning'));
  assert.ok(!JSON.stringify(events).includes('opaque-secret-reasoning'));
});

test('provider failures return an explicit error, never a simulated success', async () => {
  const result = await runLiveAgent({ apiKey: 'test', fetchImpl: async () => ({ ok: false, status: 429 }) });
  assert.equal(result.verified, false);
  assert.match(result.error, /HTTP 429/);
  assert.equal(result.finalState.provider, 'openai');
});

test('model request bound ends repeated tool calls', async () => {
  let calls = 0;
  const result = await runLiveAgent({ apiKey: 'test', limits: { ...LIMITS, modelCalls: 2 }, fetchImpl: async () => ({ ok: true, json: async () => ({ output: [tool('inspect_workspace', {}, `c${calls++}`)] }) }) });
  assert.equal(calls, 2);
  assert.equal(result.verified, false);
  assert.equal(result.finalState.modelCalls, 2);
  assert.ok(result.events.some(e => e.kind === 'limit'));
});

test('an already aborted client makes no provider request', async () => {
  const controller = new AbortController(); controller.abort();
  const result = await runLiveAgent({ apiKey: 'test', signal: controller.signal, fetchImpl: async () => { throw new Error('must not fetch'); } });
  assert.equal(result.finalState.modelCalls, 0);
  assert.equal(result.verified, false);
  assert.match(result.error, /cancelled/);
});

test('raw local HTTP requests are parsed and stream a verified run', async () => {
  const handler = createRunHandler({ env, fetchImpl: successfulProvider() });
  const server = createServer((req, res) => {
    res.status = code => { res.statusCode = code; return res; };
    res.json = value => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(value)); };
    handler(req, res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const result = await fetch(`http://127.0.0.1:${server.address().port}/api/run`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-demo-token': env.AGENTSCOPE_DEMO_TOKEN },
      body: JSON.stringify({ prompt: 'Fix the shipping boundary.' }),
    });
    assert.equal(result.status, 200);
    const events = (await result.text()).trim().split('\n').map(line => JSON.parse(line));
    assert.equal(events.at(-1).kind, 'complete');
    assert.equal(events.at(-1).data.verified, true);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('malformed tool requests also count against the tool-call budget', async () => {
  const result = await runLiveAgent({ apiKey: 'test', limits: { ...LIMITS, toolCalls: 2 }, fetchImpl: async () => ({ ok: true, json: async () => ({ output: [
    { type: 'function_call', name: 'read_file', arguments: '{', call_id: 'bad1' },
    { type: 'function_call', name: 'read_file', arguments: '{', call_id: 'bad2' },
    { type: 'function_call', name: 'read_file', arguments: '{', call_id: 'bad3' },
  ] }) }) });
  assert.equal(result.verified, false);
  assert.match(result.error, /Tool-call budget/);
  assert.equal(result.events.filter(e => e.title === 'Malformed tool request rejected').length, 2);
});
