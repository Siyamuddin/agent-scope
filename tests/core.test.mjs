import test from 'node:test';
import assert from 'node:assert/strict';
import { Graph, Queue, Stack, ToolBST, bfs, dfs, topologicalSort, stronglyConnectedComponents } from '../public/core.mjs';

test('circular queue: FIFO, wraparound, overflow and underflow', () => {
  const q = new Queue(3);
  assert.throws(() => q.dequeue(), /underflow/);
  q.enqueue('a'); q.enqueue('b'); q.enqueue('c');
  assert.throws(() => q.enqueue('d'), /overflow/);
  assert.equal(q.dequeue(), 'a'); q.enqueue('d');
  assert.deepEqual(q.values(), ['b', 'c', 'd']);
  assert.equal(q.peek(), 'b');
  assert.deepEqual([q.dequeue(), q.dequeue(), q.dequeue()], ['b', 'c', 'd']);
  assert.equal(q.size, 0);
  assert.throws(() => new Queue(0), /capacity/);
});

test('custom stack: LIFO and capacity checks', () => {
  const stack = new Stack(2);
  stack.push(10); stack.push(20);
  assert.equal(stack.peek(), 20);
  assert.throws(() => stack.push(30), /overflow/);
  assert.deepEqual(stack.values(), [10, 20]);
  assert.deepEqual([stack.pop(), stack.pop()], [20, 10]);
  assert.throws(() => stack.pop(), /underflow/);
});

test('graph keeps directed adjacency, duplicate edges and transpose', () => {
  const g = new Graph(4, [[0, 1], [0, 1], [1, 2], [2, 2]]);
  assert.deepEqual(g.adj, [[1, 1], [2], [2], []]);
  assert.deepEqual(g.indegree(), [0, 2, 2, 0]);
  assert.deepEqual(g.transpose().adj, [[], [0, 0], [1, 2], []]);
  assert.throws(() => new Graph(-1), /Vertex count/);
  assert.throws(() => new Graph(2, [[0, 2]]), /outside/);
  assert.throws(() => new Graph(2, [[0.5, 1]]), /integer/);
});

test('BFS returns shortest unweighted distances and visits only reachable vertices', () => {
  const g = new Graph(7, [[0, 1], [0, 2], [1, 3], [2, 3], [3, 4], [4, 1], [5, 6]]);
  const result = bfs(g, 0);
  assert.deepEqual(result.order, [0, 1, 2, 3, 4]);
  assert.deepEqual(result.distances, [0, 1, 1, 2, 3, Infinity, Infinity]);
  assert.deepEqual(result.parents, [-1, 0, 0, 1, 3, -1, -1]);
  assert.equal(result.checks, 6);
  assert.deepEqual(result.events[0].queue, [0]);
  assert.deepEqual(result.events[0].visited, []);
  assert.deepEqual(result.events.at(-1).queue, []);
  assert.equal(bfs(g, 0, false).events.length, 0);
  assert.throws(() => bfs(g, 9), /outside/);
});

test('DFS covers disconnected components, classifies back edges, and tracks nested timestamps', () => {
  const graph = new Graph(6, [[0, 1], [1, 2], [2, 0], [1, 3], [4, 5]]);
  const r = dfs(graph);
  assert.equal(r.order.length, 6);
  assert.deepEqual(r.backEdges, [[2, 0]]);
  assert.equal(r.checks, graph.edges.length);
  for (let i = 0; i < graph.n; i++) {
    assert.ok(r.discovery[i] < r.finish[i]);
    if (r.parents[i] !== -1) {
      assert.ok(r.discovery[r.parents[i]] < r.discovery[i]);
      assert.ok(r.finish[i] < r.finish[r.parents[i]]);
    }
  }
  assert.ok(r.events.some(e => e.type === 'back-edge'));
  assert.deepEqual(r.events.at(-1).stack, []);
});

test('topological ordering respects all prerequisites and parallel edges', () => {
  const g = new Graph(6, [[0, 1], [0, 1], [0, 3], [1, 2], [2, 4], [3, 4], [4, 5]]);
  const r = topologicalSort(g);
  assert.equal(r.cyclic, false);
  assert.deepEqual(r.blocked, []);
  assert.deepEqual(r.order, [0, 1, 3, 2, 4, 5]);
  const position = new Array(g.n);
  for (let i = 0; i < r.order.length; i++) position[r.order[i]] = i;
  for (const [u, v] of g.edges) assert.ok(position[u] < position[v]);
  assert.deepEqual(r.events[0].indegree, [0, 2, 1, 1, 2, 1]);
  assert.deepEqual(r.events.at(-1).indegree, [0, 0, 0, 0, 0, 0]);
});

test('SCC separates cycle members from blocked downstream tasks', () => {
  const graph = new Graph(6, [[0, 1], [0, 3], [1, 2], [2, 4], [3, 4], [4, 5], [4, 1]]);
  const topo = topologicalSort(graph);
  const scc = stronglyConnectedComponents(graph);
  assert.equal(topo.cyclic, true);
  assert.deepEqual(topo.order, [0, 3]);
  assert.deepEqual(topo.blocked, [1, 2, 4, 5]);
  assert.equal(scc.cyclicComponents.length, 1);
  assert.equal(scc.cyclicComponents[0].length, 3);
  for (const v of [1, 2, 4]) assert.ok(scc.cyclicComponents[0].includes(v));
  assert.ok(!scc.cyclicComponents[0].includes(5));
  assert.equal(scc.componentOf[1], scc.componentOf[4]);
  assert.notEqual(scc.componentOf[4], scc.componentOf[5]);
});

test('self-loop, isolated vertex and disconnected cycle are correctly classified', () => {
  const graph = new Graph(5, [[0, 0], [1, 2], [2, 1], [2, 3]]);
  const scc = stronglyConnectedComponents(graph, false);
  assert.equal(scc.components.length, 4);
  assert.equal(scc.cyclicComponents.length, 2);
  assert.ok(scc.cyclicComponents.some(c => c.length === 1 && c[0] === 0));
  assert.equal(topologicalSort(graph).cyclic, true);
  assert.equal(scc.events.length, 0);
});

test('empty graph and singleton have valid, finite results', () => {
  const empty = new Graph(0);
  assert.deepEqual(bfs(empty).order, []);
  assert.deepEqual(dfs(empty).order, []);
  assert.equal(topologicalSort(empty).cyclic, false);
  assert.deepEqual(stronglyConnectedComponents(empty).components, []);
  const one = new Graph(1);
  assert.deepEqual(bfs(one, 0).distances, [0]);
  assert.deepEqual(topologicalSort(one).order, [0]);
  assert.deepEqual(stronglyConnectedComponents(one).components, [[0]]);
});

function assertBST(tree) {
  const snapshot = tree.snapshot();
  assert.equal(snapshot.nodes.length, tree.size);
  if (tree.root === -1) { assert.equal(tree.size, 0); return; }
  const visited = new Array(tree.nodes.length).fill(false);
  const stack = [{ id: tree.root, low: null, high: null, parent: -1 }];
  let count = 0;
  while (stack.length) {
    const f = stack.pop(), node = tree.nodes[f.id];
    assert.ok(node !== null);
    assert.equal(visited[f.id], false, 'BST links must not contain cycles');
    visited[f.id] = true; count++;
    assert.equal(node.parent, f.parent);
    if (f.low !== null) assert.ok(node.key > f.low);
    if (f.high !== null) assert.ok(node.key < f.high);
    if (node.left !== -1) stack.push({ id: node.left, low: f.low, high: node.key, parent: node.id });
    if (node.right !== -1) stack.push({ id: node.right, low: node.key, high: f.high, parent: node.id });
  }
  assert.equal(count, tree.size);
  const { keys } = tree.inorder(false);
  for (let i = 1; i < keys.length; i++) assert.ok(keys[i - 1] < keys[i]);
}

test('tool BST registers, looks up, updates duplicates, and reports a missing tool', () => {
  const registry = new ToolBST();
  registry.insert('read_file', { description: 'Read fixture' });
  registry.insert('inspect_dependencies', 1);
  registry.insert('write_file', 2);
  registry.insert('run_tests', 3);
  assertBST(registry);
  const r = registry.search('run_tests');
  assert.equal(r.found, true);
  assert.equal(r.value, 3);
  assert.deepEqual(r.path.map(id => registry.nodes[id].key), ['read_file', 'write_file', 'run_tests']);
  assert.equal(r.events.at(-1).type, 'found');
  assert.equal(r.events[0].nodes.length, 4);
  assert.equal(registry.search('delete_everything').found, false);
  assert.equal(registry.insert('run_tests', 4).updated, true);
  assert.equal(registry.size, 4);
  assert.equal(registry.search('run_tests', false).value, 4);
  assert.deepEqual(registry.search('run_tests', false).events, []);
  assert.deepEqual(registry.inorder(false).keys, ['inspect_dependencies', 'read_file', 'run_tests', 'write_file']);
  assert.throws(() => registry.insert('', 1), /nonempty/);
});

test('BST delete handles leaf, one child, two children, root and absent key', () => {
  const tree = new ToolBST();
  for (const key of ['m', 'f', 't', 'b', 'h', 'p', 'z', 'n', 'o', 'r']) tree.insert(key, key, false);
  assertBST(tree);
  assert.equal(tree.delete('b').deleted, true); assertBST(tree); // leaf
  assert.equal(tree.delete('n').deleted, true); assertBST(tree); // one right child
  assert.equal(tree.delete('t').deleted, true); assertBST(tree); // successor is right child
  assert.equal(tree.delete('m').deleted, true); assertBST(tree); // deep successor with children
  assert.equal(tree.delete('missing').deleted, false);
  const remaining = tree.inorder(false).keys;
  for (const key of remaining) { tree.delete(key, false); assertBST(tree); }
  assert.equal(tree.root, -1);
});

test('BST sorted insertion exposes the honest linear-height worst case', () => {
  const tree = new ToolBST();
  for (let i = 0; i < 100; i++) tree.insert(`tool_${String(i).padStart(3, '0')}`, null, false);
  assert.equal(tree.search('tool_099', false).path.length, 100);
  assertBST(tree);
});

let seed = 82713;
function random() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }

test('100 seeded random graphs agree with independent all-pairs reachability and distance reference', () => {
  for (let trial = 0; trial < 100; trial++) {
    const n = 1 + Math.floor(random() * 9), edges = [];
    const distance = new Array(n);
    for (let i = 0; i < n; i++) {
      distance[i] = new Array(n).fill(Infinity);
      distance[i][i] = 0;
      for (let j = 0; j < n; j++) if (random() < 0.22) {
        edges.push([i, j]);
        if (i !== j) distance[i][j] = 1;
      }
    }
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const through = distance[i][k] + distance[k][j];
      if (through < distance[i][j]) distance[i][j] = through;
    }
    const g = new Graph(n, edges), scc = stronglyConnectedComponents(g, false), topo = topologicalSort(g, false), d = dfs(g, false);
    assert.deepEqual(bfs(g, 0, false).distances, distance[0]);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      assert.equal(scc.componentOf[i] === scc.componentOf[j], distance[i][j] < Infinity && distance[j][i] < Infinity);
    }
    assert.equal(topo.cyclic, scc.cyclicComponents.length > 0);
    assert.equal(topo.cyclic, d.backEdges.length > 0);
    if (!topo.cyclic) {
      const positions = new Array(n);
      for (let i = 0; i < n; i++) positions[topo.order[i]] = i;
      for (const [u, v] of edges) assert.ok(positions[u] < positions[v]);
    }
  }
});

test('10,000-vertex chain runs without recursion or trace storage', () => {
  const n = 10000, edges = new Array(n - 1);
  for (let i = 0; i < n - 1; i++) edges[i] = [i, i + 1];
  const graph = new Graph(n, edges);
  assert.equal(bfs(graph, 0, false).distances[n - 1], n - 1);
  const d = dfs(graph, false);
  assert.equal(d.finish[0], n * 2);
  assert.equal(d.events.length, 0);
  assert.equal(topologicalSort(graph, false).order.length, n);
  assert.equal(stronglyConnectedComponents(graph, false).components.length, n);
});

test('traces are immutable snapshots, not references to final arrays', () => {
  const graph = new Graph(3, [[0, 1], [1, 2]]);
  const r = topologicalSort(graph);
  assert.deepEqual(r.events[0].queue, [0]);
  assert.deepEqual(r.events[0].indegree, [0, 1, 1]);
  assert.deepEqual(r.events.at(-1).indegree, [0, 0, 0]);
  r.indegree[1] = 88;
  assert.deepEqual(r.events.at(-1).indegree, [0, 0, 0]);
  const registry = new ToolBST(); registry.insert('read', null, false);
  const search = registry.search('read');
  registry.insert('write', null, false);
  assert.equal(search.events[0].nodes.length, 1);
  assert.equal(search.events[0].nodes[0].right, -1);
});
