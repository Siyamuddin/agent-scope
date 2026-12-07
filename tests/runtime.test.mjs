import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession, dispatchTool, runDemo, initialTasks, completeSession, snapshot } from '../public/runtime.mjs';

function prepare() {
  const s = createSession();
  dispatchTool(s, 'plan_tasks', { tasks: initialTasks() });
  dispatchTool(s, 'read_file', { path: 'src/shipping.json' });
  return s;
}

test('successful demo changes actual rule and all actual shipping cases pass', () => {
  const result = runDemo('success');
  assert.equal(result.verified, true);
  assert.equal(result.finalState.status, 'complete');
  assert.equal(JSON.parse(result.finalState.files[1].content).inclusive, true);
  assert.equal(result.finalState.tests.length, 5);
  assert.ok(result.finalState.tests.every(t => t.passed));
  assert.equal(result.finalState.revision, result.finalState.testRevision);
  const types = result.events.map(e => e.algorithm);
  for (const algorithm of ['BFS', 'DFS', 'SCC', 'Topological Sort', 'BST']) {
    assert.ok(types.some(a => a.toLowerCase().includes(algorithm.toLowerCase())) || result.events.some(e => e.title.toLowerCase().includes(algorithm.toLowerCase())), algorithm);
  }
});

test('trace snapshots remain immutable and events refer to genuine state changes', () => {
  const result = runDemo('success');
  assert.equal(JSON.parse(result.events[0].state.files[1].content).inclusive, false);
  const patch = result.events.find(e => e.kind === 'patch');
  assert.equal(JSON.parse(patch.data.before).inclusive, false);
  assert.equal(JSON.parse(patch.data.after).inclusive, true);
  assert.equal(patch.state.revision, 1);
  assert.ok(result.events.every((e, i) => e.id === i));
});

test('serialized traversal traces preserve undiscovered distances and transposed edges', () => {
  const result = runDemo('success');
  const bfsStart = result.events.find(e => e.algorithm === 'BFS' && e.data.distances?.some(d => d === '∞'));
  assert.ok(bfsStart, 'Undiscovered BFS distances must remain explicit in JSON traces');
  for (const event of result.events) {
    if (event.algorithm !== 'SCC' || event.data.phase !== 'transpose') continue;
    assert.deepEqual(event.graph.edges, event.state.edges.map(([u, v]) => [v, u]));
    if (event.data.edge) assert.ok(event.graph.edges.some(([u, v]) => u === event.data.edge[0] && v === event.data.edge[1]));
  }
});

test('cycle is detected by graph algorithms and no edit or test runs', () => {
  const r = runDemo('cycle');
  assert.equal(r.verified, false);
  assert.equal(r.finalState.status, 'blocked');
  assert.equal(r.finalState.revision, 0);
  assert.equal(r.finalState.tests.length, 0);
  assert.ok(r.events.some(e => e.kind === 'blocked' && e.data.components.some(c => c.length === 3)));
});

test('missing registry tool does not execute the patch', () => {
  const r = runDemo('missing_tool');
  assert.equal(r.finalState.status, 'blocked');
  assert.equal(r.finalState.patchCount, 0);
  assert.ok(r.events.some(e => e.kind === 'error' && e.detail.includes('not registered')));
  assert.ok(!r.finalState.toolTree.nodes.some(n => n.key === 'patch_rule'));
});

test('failed-test scenario records real failure then bounded verified repair', () => {
  const r = runDemo('failed_test');
  assert.equal(r.verified, true);
  assert.equal(r.finalState.patchCount, 2);
  const failure = r.events.find(e => e.kind === 'test' && !e.data.test.passed);
  assert.equal(failure.data.test.subtotal, 50);
  assert.equal(failure.data.test.actual, 4.99);
  assert.equal(r.finalState.tests.find(t => t.subtotal === 50).actual, 0);
});

test('scheduler rejects execution before prerequisites complete', () => {
  const s = createSession();
  assert.equal(dispatchTool(s, 'patch_rule', { freeThreshold: 50, baseFee: 4.99, inclusive: true }).ok, false);
  dispatchTool(s, 'plan_tasks', { tasks: initialTasks() });
  const result = dispatchTool(s, 'run_tests', {});
  assert.equal(result.ok, false);
  assert.equal(s.patchCount, 0);
});

test('acyclic but semantically invalid plan is rejected', () => {
  const s = createSession(); const tasks = initialTasks(); tasks[1].dependsOn = [];
  assert.equal(dispatchTool(s, 'plan_tasks', { tasks }).ok, false);
  assert.equal(s.planValid, false);
});

test('invalid inputs cannot access arbitrary paths or inject executable text', () => {
  const s = prepare();
  assert.equal(dispatchTool(s, 'read_file', { path: '../../.env' }).ok, false);
  assert.equal(dispatchTool(s, 'patch_rule', { freeThreshold: 'process.exit()', baseFee: 4.99, inclusive: true }).ok, false);
  assert.equal(s.patchCount, 0);
  assert.equal(JSON.parse(s.files[1].content).inclusive, false);
});

test('three failed patches exhaust repair budget and cannot be claimed successful', () => {
  const s = prepare();
  for (let i = 0; i < 3; i++) {
    assert.equal(dispatchTool(s, 'patch_rule', { freeThreshold: 50, baseFee: 4.99, inclusive: false }).revision, i + 1);
    assert.equal(dispatchTool(s, 'run_tests', {}).passed, false);
  }
  assert.equal(dispatchTool(s, 'patch_rule', { freeThreshold: 50, baseFee: 4.99, inclusive: true }).ok, false);
  assert.equal(completeSession(s, 'Everything works!').verified, false);
});

test('completion cannot be asserted before verification', () => {
  const s = prepare();
  dispatchTool(s, 'patch_rule', { freeThreshold: 50, baseFee: 4.99, inclusive: true });
  const r = completeSession(s, 'All tests passed!');
  assert.equal(r.verified, false);
  assert.equal(r.finalState.status, 'incomplete');
  assert.ok(!r.summary.includes('All tests passed'));
});

test('invalid plan IDs, duplicate tools and malformed dependencies are rejected', () => {
  for (const mutation of [t => t[1].id = 0, t => t[1].tool = 'read_file', t => t[1].dependsOn = [0, 0], t => t[1].dependsOn = [9]]) {
    const s = createSession(), tasks = initialTasks(); mutation(tasks);
    assert.equal(dispatchTool(s, 'plan_tasks', { tasks }).ok, false);
    assert.equal(s.planValid, false);
  }
});

test('empty ready queue appears after successful completion', () => {
  const r = runDemo('success');
  assert.deepEqual(r.finalState.queue, []);
  assert.deepEqual(r.finalState.tasks.map(t => t.status), ['completed', 'completed', 'completed']);
});
