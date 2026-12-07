/**
 * AgentScope's transparent educational harness.
 * The LLM chooses tool calls; this application owns validation, graph traversal,
 * dependency scheduling, dispatch, and verification. No generated code is run.
 */
import { Graph, Queue, ToolBST, bfs, dfs, topologicalSort, stronglyConnectedComponents } from './core.mjs';

export const DEFAULT_PROMPT = 'Orders of exactly $50 should qualify for free shipping. Find and fix the boundary bug, preserve the $4.99 fee below the threshold, and run the tests.';
export const SCENARIOS = [
  { id: 'success', title: 'Fix a checkout bug', description: 'Inspect, plan, patch the rule, and verify real test results.' },
  { id: 'cycle', title: 'Circular dependency', description: 'A task waits on its own prerequisites. DFS and SCC explain the deadlock.' },
  { id: 'missing_tool', title: 'Missing tool', description: 'The BST refuses dispatch when the requested tool is absent.' },
  { id: 'failed_test', title: 'Test, repair, verify', description: 'An incorrect edit fails a boundary test. The agent observes and repairs it.' },
];

// JSON has no infinity literal. Keep an explicit display value in serialized
// traces so an undiscovered BFS distance cannot be mistaken for zero or null.
const clone = value => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === 'number' && !Number.isFinite(item) ? (item === Infinity ? '∞' : item === -Infinity ? '−∞' : 'NaN') : item));
const TOOL_NAMES = ['plan_tasks', 'inspect_workspace', 'run_tests', 'patch_rule', 'read_file'];
const INITIAL_FILES = [
  { path: 'src/checkout.js', readOnly: true, content: "// Read-only demonstration logic. The harness implements the same rule.\nimport rule from './shipping.json';\nexport function shipping(subtotal) {\n  const qualifies = rule.inclusive\n    ? subtotal >= rule.freeThreshold\n    : subtotal > rule.freeThreshold;\n  return qualifies ? 0 : rule.baseFee;\n}\n" },
  { path: 'src/shipping.json', readOnly: false, content: JSON.stringify({ freeThreshold: 50, baseFee: 4.99, inclusive: false }, null, 2) + '\n' },
  { path: 'tests/shipping.test.js', readOnly: true, content: "// Contract: preserve below-threshold fee; include exact threshold.\nexpect(shipping(0)).toBe(4.99);\nexpect(shipping(49.99)).toBe(4.99);\nexpect(shipping(50)).toBe(0);\nexpect(shipping(50.01)).toBe(0);\nexpect(shipping(100)).toBe(0);\n" },
  { path: 'README.md', readOnly: true, content: '# Little Shop\nFree shipping for orders of $50 or more.\nBelow $50, shipping costs $4.99.\nThe editable rule lives in src/shipping.json.\n' },
];
// Related-file links are intentionally supplied as fixture metadata. They are
// not a claim that BFS parses imports or discovers source semantics itself.
const DISCOVERY_EDGES = [[0, 1], [0, 2], [0, 3]];

const emptyObject = { type: 'object', properties: {}, required: [], additionalProperties: false };
export const TOOL_DEFINITIONS = [
  { type: 'function', name: 'inspect_workspace', description: 'List the tiny demonstration workspace and discover related files with BFS. This is not the user’s real filesystem.', strict: true, parameters: emptyObject },
  { type: 'function', name: 'read_file', description: 'Read an allowlisted fixture file. Read src/shipping.json before patching. If a plan is present, complete the ready read_file task.', strict: true, parameters: { type: 'object', properties: { path: { type: 'string', enum: INITIAL_FILES.map(f => f.path) } }, required: ['path'], additionalProperties: false } },
  { type: 'function', name: 'plan_tasks', description: 'Propose three tasks with IDs 0,1,2 and tools read_file, patch_rule, run_tests (once each). Edges run from prerequisite to dependent. Use read -> patch -> tests. The application validates with DFS/SCC and computes topological order. Call before patching.', strict: true, parameters: { type: 'object', properties: { tasks: { type: 'array', minItems: 3, maxItems: 3, items: { type: 'object', properties: { id: { type: 'integer', minimum: 0, maximum: 2 }, title: { type: 'string', maxLength: 80 }, tool: { type: 'string', enum: ['read_file', 'patch_rule', 'run_tests'] }, dependsOn: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 2 }, maxItems: 3 } }, required: ['id', 'title', 'tool', 'dependsOn'], additionalProperties: false } } }, required: ['tasks'], additionalProperties: false } },
  { type: 'function', name: 'patch_rule', description: 'Replace the small shipping-rule JSON with validated values. No executable code is accepted. Requires a valid plan and a prior read of src/shipping.json. After failure, at most two repair patches are allowed.', strict: true, parameters: { type: 'object', properties: { freeThreshold: { type: 'number', minimum: 0, maximum: 1000 }, baseFee: { type: 'number', minimum: 0, maximum: 100 }, inclusive: { type: 'boolean' } }, required: ['freeThreshold', 'baseFee', 'inclusive'], additionalProperties: false } },
  { type: 'function', name: 'run_tests', description: 'Execute five actual deterministic cases against the current shipping rule. A passing result for the current revision is required for completion.', strict: true, parameters: emptyObject },
];

export function initialTasks(cycle = false) {
  return [
    { id: 0, title: 'Read shipping rule', tool: 'read_file', dependsOn: cycle ? [2] : [] },
    { id: 1, title: 'Fix inclusive threshold', tool: 'patch_rule', dependsOn: [0] },
    { id: 2, title: 'Run boundary tests', tool: 'run_tests', dependsOn: [1] },
  ];
}

function registrySnapshot(session) {
  const snap = session.registry.snapshot();
  // Numeric tool IDs, not executable functions, are the BST values.
  return clone(snap);
}

export function snapshot(session) {
  return {
    provider: session.provider, tasks: clone(session.tasks), edges: clone(session.edges),
    queue: session.ready.slice(), toolTree: registrySnapshot(session),
    files: clone(session.files), tests: clone(session.tests), status: session.status,
    activeTool: session.activeTool, currentTask: session.currentTask,
    revision: session.revision, testRevision: session.testRevision,
    modelCalls: session.modelCalls, toolCalls: session.toolCalls,
    patchCount: session.patchCount, completed: session.completed.slice(),
    workspaceGraph: { nodes: session.files.map((f, id) => ({ id, label: f.path })), edges: clone(DISCOVERY_EDGES) },
  };
}

export function emitEvent(session, fields) {
  const event = { id: session.events.length, kind: 'algorithm', phase: 'inspect', algorithm: '', title: '', detail: '', graph: null, data: {}, ...fields, state: snapshot(session) };
  session.events.push(event);
  if (session.onEvent) session.onEvent(event);
  return event;
}

export function createSession({ provider = 'offline', scenario = 'success', onEvent = null } = {}) {
  const registry = new ToolBST();
  for (let i = 0; i < TOOL_NAMES.length; i++) registry.insert(TOOL_NAMES[i], i, false);
  const session = { provider, scenario, onEvent, registry, events: [], files: clone(INITIAL_FILES), tasks: [], edges: [], ready: [], completed: [], tests: [], status: 'ready', activeTool: null, currentTask: null, revision: 0, testRevision: -1, modelCalls: 0, toolCalls: 0, patchCount: 0, ruleRead: false, planValid: false, inspected: false };
  if (scenario === 'missing_tool') registry.delete('patch_rule', false);
  emitEvent(session, { kind: 'session', phase: 'request', title: provider === 'offline' ? 'Recorded decisions · real algorithms' : provider === 'local-rules' ? 'Local agent · real tools' : 'Live OpenAI agent', detail: provider === 'offline' ? 'The provider’s decisions are scripted for a reliable demo. Every traversal, lookup, edit and test executes in the shared harness.' : provider === 'local-rules' ? 'A deterministic policy chooses from observed tool results and runs in this browser.' : 'Model tool requests are executed by the same bounded educational harness. This trace shows application events, not private model reasoning.' });
  return session;
}

function taskGraph(session) { return { kind: 'tasks', nodes: session.tasks.map(t => ({ id: t.id, label: t.title, tool: t.tool })), edges: clone(session.edges) }; }
function fileGraph(session) { return { kind: 'files', nodes: session.files.map((f, id) => ({ id, label: f.path })), edges: clone(DISCOVERY_EDGES) }; }
function coreEvents(session, result, phase, graph, label) {
  for (const data of result.events || []) {
    // Kosaraju's second pass traverses the transposed graph. Its visible
    // arrows must agree with the edges actually visited by the algorithm.
    const eventGraph = data.algorithm === 'SCC' && data.phase === 'transpose'
      ? { ...graph, transposed: true, edges: graph.edges.map(([from, to]) => [to, from]) }
      : graph;
    emitEvent(session, { phase, algorithm: data.algorithm || label, title: label, detail: data.message || `${label}: ${data.type}`, graph: eventGraph, data: clone(data) });
  }
}

function recomputeReady(session, emit = false) {
  session.ready = [];
  const queue = new Queue(Math.max(1, session.tasks.length));
  for (let i = 0; i < session.tasks.length; i++) {
    const t = session.tasks[i];
    if (t.status !== 'pending' && t.status !== 'ready') continue;
    let ready = true;
    for (const dep of t.dependsOn) if (session.tasks[dep].status !== 'completed') ready = false;
    t.status = ready ? 'ready' : 'pending';
    if (ready) queue.enqueue(i);
  }
  while (!queue.isEmpty()) session.ready.push(queue.dequeue());
  if (emit) emitEvent(session, { phase: 'schedule', algorithm: 'Queue', title: 'Ready queue updated', detail: session.ready.length ? `Prerequisites satisfied: ${session.ready.map(id => session.tasks[id].title).join(', ')}.` : 'No pending task currently has all prerequisites completed.', graph: taskGraph(session), data: { queue: session.ready.slice(), order: session.completed.slice() } });
}

function startTask(session, tool) {
  if (!session.planValid) return null;
  let id = -1;
  for (let i = 0; i < session.tasks.length; i++) if (session.tasks[i].tool === tool) { id = i; break; }
  if (id < 0) throw new Error('The requested action is absent from the validated task plan.');
  const t = session.tasks[id];
  if (t.status === 'completed') {
    if (tool === 'read_file') return null;
    if (tool === 'patch_rule' && session.tests.length && session.tests.some(test => !test.passed)) {
      // Retry means a new execution attempt. Only dependent verification is invalidated.
      t.status = 'pending';
      for (const dependent of session.tasks) if (dependent.tool === 'run_tests') dependent.status = 'pending';
      session.completed = session.completed.filter(done => session.tasks[done].tool === 'read_file');
      session.status = 'repairing';
      recomputeReady(session, true);
    } else throw new Error('This task is already completed; it cannot be executed again without a failed verification.');
  }
  if (t.status === 'failed' && tool === 'run_tests') t.status = 'ready';
  if (t.status !== 'ready') throw new Error('Task blocked: its prerequisites have not completed.');
  for (const dep of t.dependsOn) if (session.tasks[dep].status !== 'completed') throw new Error('Task blocked: a prerequisite has not completed.');
  t.status = 'running'; session.currentTask = id;
  session.ready = session.ready.filter(v => v !== id);
  emitEvent(session, { kind: 'task', phase: 'execute', algorithm: 'Queue', title: `Execute: ${t.title}`, detail: 'The ready task is removed from the ready list. Its tool runs only after prerequisites complete.', graph: taskGraph(session), data: { queue: session.ready.slice(), node: id } });
  return id;
}

function finishTask(session, id, ok = true) {
  if (id === null) return;
  session.tasks[id].status = ok ? 'completed' : 'failed';
  if (ok) session.completed.push(id);
  session.currentTask = null;
  recomputeReady(session, true);
}

function validatePlan(tasks) {
  if (!Array.isArray(tasks) || tasks.length !== 3) throw new Error('Use exactly three tasks: read_file, patch_rule and run_tests.');
  const ordered = new Array(3), allowed = ['read_file', 'patch_rule', 'run_tests'], counts = [0, 0, 0];
  for (const t of tasks) {
    if (!t || !Number.isInteger(t.id) || t.id < 0 || t.id >= 3 || ordered[t.id]) throw new Error('Task IDs must be unique integers 0, 1 and 2.');
    let index = -1; for (let i = 0; i < allowed.length; i++) if (allowed[i] === t.tool) index = i;
    if (index < 0 || ++counts[index] !== 1) throw new Error('Each required tool must appear exactly once.');
    if (typeof t.title !== 'string' || !t.title.trim() || t.title.length > 80) throw new Error('Task titles must contain 1–80 characters.');
    if (!Array.isArray(t.dependsOn) || t.dependsOn.length > 3) throw new Error('Invalid prerequisite list.');
    const deps = [];
    for (const dep of t.dependsOn) {
      if (!Number.isInteger(dep) || dep < 0 || dep >= 3 || deps.includes(dep)) throw new Error('Dependencies must be unique IDs within the plan.');
      deps.push(dep);
    }
    ordered[t.id] = { id: t.id, title: t.title, tool: t.tool, dependsOn: deps, status: 'pending' };
  }
  return ordered;
}

export function shippingCharge(rule, subtotal) {
  return (rule.inclusive ? subtotal >= rule.freeThreshold : subtotal > rule.freeThreshold) ? 0 : rule.baseFee;
}

function runActualTests(session) {
  const rule = JSON.parse(session.files[1].content);
  const subtotals = [0, 49.99, 50, 50.01, 100], expected = [4.99, 4.99, 0, 0, 0];
  session.tests = [];
  for (let i = 0; i < subtotals.length; i++) {
    const subtotal = subtotals[i];
    const actual = shippingCharge(rule, subtotal);
    session.tests.push({ name: subtotal === 50 ? 'Exact $50 boundary' : `Subtotal $${subtotal.toFixed(2)}`, subtotal, expected: expected[i], actual, passed: Math.abs(actual - expected[i]) < 1e-9 });
    emitEvent(session, { kind: 'test', phase: 'verify', title: session.tests[i].passed ? `PASS · ${session.tests[i].name}` : `FAIL · ${session.tests[i].name}`, detail: `Expected $${expected[i].toFixed(2)} shipping; actual $${actual.toFixed(2)}.`, data: { test: clone(session.tests[i]), revision: session.revision } });
  }
  session.testRevision = session.revision;
  return { passed: session.tests.every(t => t.passed), tests: clone(session.tests), revision: session.revision };
}

export function dispatchTool(session, name, args = {}) {
  session.toolCalls++; session.activeTool = name;
  const lookup = session.registry.search(name, true);
  const tree = registrySnapshot(session);
  coreEvents(session, lookup, 'dispatch', { kind: 'tools', nodes: tree.nodes.map(n => ({ ...n, label: n.key })), edges: tree.nodes.flatMap(n => [n.left >= 0 ? [n.id, n.left] : null, n.right >= 0 ? [n.id, n.right] : null].filter(Boolean)) }, 'BST lookup');
  let taskId = null;
  try {
    if (!lookup.found) throw new Error(`Tool '${name}' is not registered. No action was executed.`);
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Tool arguments must be a JSON object.');
    emitEvent(session, { kind: 'tool_call', phase: 'execute', title: name, detail: 'Validated tool request enters the application harness.', data: { name, arguments: clone(args) } });
    let result;
    if (name === 'inspect_workspace') {
      const graph = new Graph(session.files.length, DISCOVERY_EDGES);
      const traversal = bfs(graph, 0, true);
      coreEvents(session, traversal, 'context', fileGraph(session), 'BFS context discovery');
      session.inspected = true;
      result = { files: session.files.map(f => ({ path: f.path, readOnly: f.readOnly })), discovered: traversal.order.map(id => session.files[id].path), note: 'Fixture references are known in advance; BFS traverses that indexed graph. It does not parse arbitrary source code.' };
    } else if (name === 'plan_tasks') {
      if (session.patchCount) throw new Error('Cannot replace the task plan after a patch. Repair the current failed task instead.');
      session.tasks = validatePlan(args.tasks); session.edges = []; session.completed = []; session.ready = []; session.planValid = false;
      for (const t of session.tasks) for (const dep of t.dependsOn) session.edges.push([dep, t.id]);
      const graph = new Graph(session.tasks.length, session.edges), view = taskGraph(session);
      emitEvent(session, { kind: 'plan', phase: 'plan', title: 'Model-proposed dependency graph', detail: 'Edges point from prerequisites to dependent tasks. The harness validates this proposal before any edit.', graph: view });
      const depth = dfs(graph, true); coreEvents(session, depth, 'validate', view, 'DFS cycle check');
      const scc = stronglyConnectedComponents(graph, true); coreEvents(session, scc, 'validate', view, 'Strongly connected components');
      const topo = topologicalSort(graph, true); coreEvents(session, topo, 'schedule', view, 'Topological sort');
      if (topo.cyclic) {
        session.status = 'blocked'; for (const t of session.tasks) t.status = 'blocked';
        result = { ok: false, error: 'Circular dependency: there is no valid task order.', components: scc.components, cyclicComponents: scc.cyclicComponents, blocked: topo.blocked };
        emitEvent(session, { kind: 'blocked', phase: 'validate', algorithm: 'SCC', title: 'Plan rejected · circular dependency', detail: 'Tasks in a cycle cannot satisfy one another’s prerequisites. No patch was executed.', graph: view, data: result });
      } else {
        // A DAG alone is insufficient: verification must depend on the patch and the patch on the read.
        let readId, patchId, testId;
        for (const t of session.tasks) { if (t.tool === 'read_file') readId = t.id; if (t.tool === 'patch_rule') patchId = t.id; if (t.tool === 'run_tests') testId = t.id; }
        if (!session.tasks[patchId].dependsOn.includes(readId) || !session.tasks[testId].dependsOn.includes(patchId)) throw new Error('Plan must require reading before patching and patching before testing.');
        session.planValid = true; session.status = 'running';
        recomputeReady(session, true);
        result = { ok: true, order: topo.order, ready: session.ready.slice(), tasks: clone(session.tasks) };
      }
    } else if (name === 'read_file') {
      let index = -1; for (let i = 0; i < session.files.length; i++) if (session.files[i].path === args.path) index = i;
      if (index < 0) throw new Error('File is outside the allowlisted demonstration workspace.');
      // Reading another contextual file does not satisfy the planned rule-read task.
      if (index === 1) { taskId = startTask(session, name); session.ruleRead = true; }
      result = clone(session.files[index]);
      emitEvent(session, { kind: 'file', phase: 'context', title: `Read ${args.path}`, detail: 'The real file contents become a tool observation for the model.', data: { file: result } });
      finishTask(session, taskId); taskId = null;
    } else if (name === 'patch_rule') {
      if (!session.planValid || !session.ruleRead) throw new Error('A valid task plan and a read of src/shipping.json are required before patching.');
      if (session.patchCount >= 3) throw new Error('Repair budget exhausted: at most three patches per run.');
      const { freeThreshold, baseFee, inclusive } = args;
      if (!Number.isFinite(freeThreshold) || freeThreshold < 0 || freeThreshold > 1000 || !Number.isFinite(baseFee) || baseFee < 0 || baseFee > 100 || typeof inclusive !== 'boolean') throw new Error('Invalid rule: numeric amounts must be bounded and inclusive must be a boolean.');
      taskId = startTask(session, name);
      const before = session.files[1].content;
      session.files[1].content = JSON.stringify({ freeThreshold, baseFee, inclusive }, null, 2) + '\n';
      session.revision++; session.patchCount++; session.status = 'running';
      result = { path: session.files[1].path, before, after: session.files[1].content, revision: session.revision };
      emitEvent(session, { kind: 'patch', phase: 'execute', title: 'Rule changed in the workspace', detail: 'Only allowlisted JSON fields change. No model-generated code or shell command executes.', data: result });
      finishTask(session, taskId); taskId = null;
    } else if (name === 'run_tests') {
      if (!session.planValid || !session.patchCount) throw new Error('A validated plan and patch are required before verification.');
      taskId = startTask(session, name);
      result = runActualTests(session); finishTask(session, taskId, result.passed); taskId = null;
      session.status = result.passed ? 'verified' : 'needs_repair';
      emitEvent(session, { kind: 'verification', phase: 'verify', title: result.passed ? 'All five checks passed' : 'Verification failed · repair required', detail: result.passed ? 'The current workspace revision satisfies the shipping contract.' : 'The harness returns the actual failing cases to the provider. Completion is blocked until the current revision passes.', data: result });
    } else throw new Error('Unknown implementation.');
    emitEvent(session, { kind: 'tool_result', phase: 'observe', title: `${name} returned`, detail: 'The observation is returned to the provider for its next decision.', data: { name, result } });
    session.activeTool = null;
    return result;
  } catch (error) {
    if (taskId !== null) { session.tasks[taskId].status = 'failed'; session.currentTask = null; }
    session.status = name === 'patch_rule' && !lookup.found ? 'blocked' : 'error';
    const result = { ok: false, error: error.message };
    emitEvent(session, { kind: 'error', phase: 'execute', title: 'Tool request rejected', detail: error.message, data: { name, ...result } });
    session.activeTool = null;
    return result;
  }
}

export function completeSession(session, summary = '') {
  const verified = session.status === 'verified' && session.testRevision === session.revision && session.tests.length === 5 && session.tests.every(t => t.passed);
  if (verified) session.status = 'complete';
  else if (session.status !== 'blocked') session.status = 'incomplete';
  const finalSummary = verified ? (summary || 'The shipping boundary is fixed and all five verification cases passed.') : (session.status === 'blocked' ? 'The harness stopped a blocked workflow. No successful fix is claimed.' : 'The agent stopped without verified success. Review the recorded tool results.');
  emitEvent(session, { kind: 'complete', phase: 'complete', title: verified ? 'Verified result' : 'Run stopped without success', detail: finalSummary, data: { verified } });
  return { events: session.events, finalState: snapshot(session), summary: finalSummary, verified };
}

export function runDemo(scenario = 'success') {
  if (!SCENARIOS.some(s => s.id === scenario)) scenario = 'success';
  const session = createSession({ scenario });
  const decision = (title, tool, args) => {
    emitEvent(session, { kind: 'decision', phase: 'model', title, detail: 'Scripted provider decision for offline demonstration; tool execution is real.', data: { tool, arguments: args } });
    return dispatchTool(session, tool, args);
  };
  decision('Discover the project', 'inspect_workspace', {});
  decision('Propose dependent tasks', 'plan_tasks', { tasks: initialTasks(scenario === 'cycle') });
  if (scenario === 'cycle') return completeSession(session);
  decision('Read the current rule', 'read_file', { path: 'src/shipping.json' });
  decision('Edit the shipping rule', 'patch_rule', { freeThreshold: 50, baseFee: 4.99, inclusive: scenario !== 'failed_test' });
  if (scenario === 'missing_tool') return completeSession(session);
  decision('Check the result', 'run_tests', {});
  if (scenario === 'failed_test') {
    decision('Repair after observing the failing boundary test', 'patch_rule', { freeThreshold: 50, baseFee: 4.99, inclusive: true });
    decision('Verify the repaired revision', 'run_tests', {});
  }
  return completeSession(session);
}

/** A bounded local controller. Each step executes a tool and observes its result
 * before deciding the next action. No model, network, or precomputed trace. */
export function createClassroomRun({ circular = false, repair = false } = {}) {
  const session = createSession({ provider: 'local-rules' });
  let discovery, rule, finished = false;
  return { session, step() {
    if (finished) return { done: true };
    let tool, args = {};
    if (['blocked', 'verified', 'error'].includes(session.status)) {
      finished = true;
      return { done: true, result: completeSession(session) };
    }
    if (!discovery) tool = 'inspect_workspace';
    else if (!session.planValid) {
      tool = 'plan_tasks'; args.tasks = initialTasks(circular);
    } else if (!rule) {
      tool = 'read_file';
      args.path = discovery.discovered.find(path => path === 'src/shipping.json');
    } else if (!session.patchCount || session.status === 'needs_repair') {
      tool = 'patch_rule';
      const passesBoundary = shippingCharge(rule, 50) === 0;
      args = { ...rule, inclusive: passesBoundary || !repair || session.status === 'needs_repair' };
    } else tool = 'run_tests';
    emitEvent(session, { kind: 'decision', phase: 'model', title: 'Local agent chose ' + tool,
      detail: 'A deterministic policy chooses the next bounded action from observed state.', data: { tool, arguments: args } });
    const result = dispatchTool(session, tool, args);
    if (tool === 'inspect_workspace') discovery = result;
    if (tool === 'read_file' && result.content) rule = JSON.parse(result.content);
    return { done: false, tool, result };
  }};
}
