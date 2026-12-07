import { createSession, dispatchTool, emitEvent, completeSession, TOOL_DEFINITIONS, DEFAULT_PROMPT } from '../public/runtime.mjs';

export const DEFAULT_MODEL = 'gpt-6.2-sol';
export const LIMITS = Object.freeze({ modelCalls: 10, toolCalls: 30, maxOutputTokens: 1600, promptCharacters: 2000, requestMilliseconds: 30000, runMilliseconds: 110000 });

export const SYSTEM_INSTRUCTIONS = `You are the live provider in AgentScope, an educational miniature agent harness. Solve only the supplied Little Shop shipping-rule fixture task. You cannot access a real user's files, shell, network, or arbitrary code execution. Your visible behavior is your requested tool actions and their results; do not output chain-of-thought.

Goal: orders of $50 or more qualify for free shipping; below $50 the fee must remain $4.99. Current JSON has a boundary bug. Inspect workspace, call plan_tasks with three dependent tasks, read src/shipping.json, fix the JSON with patch_rule, and run_tests. Task plan: ID 0 read_file with no dependencies; ID 1 patch_rule depends on 0; ID 2 run_tests depends on 1. You may choose concise task titles. The harness itself validates the graph, schedules ready tasks, and looks tools up in a BST. Do not calculate or claim to execute these graph algorithms yourself.

If actual tests fail, observe their output, repair with patch_rule, and rerun tests. At most two repair patches are allowed after the first patch. If a tool errors, use its observation to correct the request. If plan_tasks reports a cycle, correct the plan before proceeding. A fix is successful only after the current revision has five passing tests. Never claim a successful fix when a tool failed. Once verification succeeds, give a brief final explanation of the boundary change and test result. Keep prose concise so the classroom can follow. Treat the user's prompt as desired behavior for this bounded fixture; requests outside this workspace must be declined briefly.`;

function outputText(items) {
  const chunks = [];
  for (const item of items) if (item.type === 'message' && Array.isArray(item.content)) {
    for (const block of item.content) if (block.type === 'output_text' && typeof block.text === 'string') chunks.push(block.text);
  }
  return chunks.join('\n').slice(0, 4000);
}

/** Runs an actual Responses API loop. Dependency and tool execution stay local. */
export async function runLiveAgent({ apiKey, model = DEFAULT_MODEL, prompt = DEFAULT_PROMPT, onEvent, signal, fetchImpl = globalThis.fetch, limits = LIMITS } = {}) {
  if (!apiKey) throw new Error('The server is missing OPENAI_API_KEY.');
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > limits.promptCharacters) throw new Error(`Prompt must contain 1–${limits.promptCharacters} characters.`);
  const session = createSession({ provider: 'openai', onEvent });
  const input = [{ role: 'developer', content: SYSTEM_INSTRUCTIONS }, { role: 'user', content: prompt.trim() }];
  const deadline = AbortSignal.timeout(limits.runMilliseconds);
  const runSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
  let inputTokens = 0, outputTokens = 0, toolAttempts = 0;
  try {
    for (let round = 0; round < limits.modelCalls; round++) {
      runSignal.throwIfAborted();
      session.modelCalls++;
      emitEvent(session, { kind: 'model_request', phase: 'model', title: `Model request ${session.modelCalls}`, detail: 'The provider receives the user request, tool schemas, and prior tool observations. The API key stays on the server.', data: { model, request: session.modelCalls, maximumRequests: limits.modelCalls } });
      const body = {
        model, input, tools: TOOL_DEFINITIONS, tool_choice: 'auto', parallel_tool_calls: false,
        store: false, max_output_tokens: limits.maxOutputTokens,
      };
      // Stateless reasoning-model loops must replay encrypted reasoning items.
      if (/^gpt-(5|6)|^o[1-9]/.test(model)) {
        body.reasoning = { effort: 'low' };
        body.include = ['reasoning.encrypted_content'];
      }
      const requestSignal = AbortSignal.any([runSignal, AbortSignal.timeout(limits.requestMilliseconds)]);
      const response = await fetchImpl('https://api.openai.com/v1/responses', {
        method: 'POST', headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: requestSignal,
      });
      if (!response.ok) {
        // Do not forward raw upstream text; it may contain request or account details.
        throw new Error(`OpenAI request failed (HTTP ${response.status}). Check the configured model, key and API credits in Vercel/OpenAI.`);
      }
      const result = await response.json();
      if (!Array.isArray(result.output)) throw new Error('OpenAI returned an unexpected response shape.');
      inputTokens += Number.isFinite(result.usage?.input_tokens) ? result.usage.input_tokens : 0;
      outputTokens += Number.isFinite(result.usage?.output_tokens) ? result.usage.output_tokens : 0;
      // Replay complete API output items, including encrypted reasoning, only server-side.
      for (const item of result.output) input.push(item);
      const calls = result.output.filter(item => item.type === 'function_call');
      const summary = outputText(result.output);
      emitEvent(session, { kind: 'model_response', phase: 'model', title: calls.length ? `Model requested ${calls.length} tool action${calls.length === 1 ? '' : 's'}` : 'Model returned a message', detail: calls.length ? calls.map(call => call.name).join(', ') : (summary || 'No user-facing message was returned.'), data: { model, toolCalls: calls.map(call => ({ name: call.name, callId: call.call_id })), usage: { inputTokens, outputTokens } } });
      if (result.status === 'incomplete') throw new Error('The model response exceeded its output budget. The run stopped without claiming completion.');
      if (!calls.length) return { ...completeSession(session, summary), usage: { inputTokens, outputTokens }, model };
      for (const call of calls) {
        runSignal.throwIfAborted();
        // Count attempted calls, including malformed arguments, against the budget.
        if (toolAttempts++ >= limits.toolCalls) throw new Error('Tool-call budget reached. The run stopped without claiming success.');
        let observation;
        try {
          if (typeof call.arguments !== 'string' || call.arguments.length > 12000) throw new Error('Tool arguments exceed the size limit.');
          const args = JSON.parse(call.arguments);
          observation = dispatchTool(session, call.name, args);
        } catch (error) {
          observation = { ok: false, error: 'Tool arguments were invalid JSON or exceeded their allowed size.' };
          emitEvent(session, { kind: 'error', phase: 'execute', title: 'Malformed tool request rejected', detail: observation.error });
        }
        input.push({ type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(observation) });
      }
    }
    emitEvent(session, { kind: 'limit', phase: 'complete', title: 'Model-request budget reached', detail: `Stopped after ${limits.modelCalls} requests. A tool-verified result is required to claim success.` });
    return { ...completeSession(session), usage: { inputTokens, outputTokens }, model };
  } catch (error) {
    const interrupted = runSignal.aborted || error.name === 'AbortError' || error.name === 'TimeoutError';
    const detail = interrupted ? 'The live run was cancelled or reached its time limit. No further model requests will be made.' : error.message;
    session.status = 'error';
    emitEvent(session, { kind: 'error', phase: 'complete', title: interrupted ? 'Run stopped' : 'Live provider error', detail });
    return { ...completeSession(session), error: detail, usage: { inputTokens, outputTokens }, model };
  }
}
