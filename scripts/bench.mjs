/**
 * Tiny reproducible empirical check for the actual AgentScope core.
 * Run: node scripts/bench.mjs
 * No model calls, animation, trace snapshots, or built-in sorting.
 */
import { performance } from 'node:perf_hooks';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Graph, bfs, dfs, topologicalSort, stronglyConnectedComponents, ToolBST } from '../public/core.mjs';

const WARMUPS = 8;
const REPEATS = 30;
const outputURL = new URL('../public/benchmarks.json', import.meta.url);
let consumed = 0;
function sparseDAG(n) {
  const edges = [];
  for (let u = 0; u < n; u++) {
    // A chain makes every vertex reachable from 0. Additional forward edges
    // make traversal interesting without introducing cycles or duplicates.
    for (const delta of [1, 7, 31]) {
      if (u + delta < n) edges.push([u, u + delta]);
    }
  }
  return new Graph(n, edges);
}
function meanTime(run, validate) {
  for (let i = 0; i < WARMUPS; i++) run();
  let total = 0, last;
  for (let i = 0; i < REPEATS; i++) {
    const start = performance.now();
    last = run();
    total += performance.now() - start;
    consumed += last.checks ?? last.path?.length ?? 0;
  }
  validate(last);
  return { meanMs: Number((total / REPEATS).toFixed(6)), checks: last.checks };
}
function checkOrder(graph, order) {
  if (order.length !== graph.n) throw new Error('Incomplete topological result.');
  const position = new Array(graph.n).fill(-1);
  for (let i = 0; i < order.length; i++) {
    if (position[order[i]] !== -1) throw new Error('Duplicate task in ordering.');
    position[order[i]] = i;
  }
  for (const [u, v] of graph.edges) {
    if (position[u] >= position[v]) throw new Error('Invalid prerequisite order.');
  }
}
const graphRows = [];
for (const n of [100, 500, 1000, 5000]) {
  const graph = sparseDAG(n);
  const row = { vertices: n, edges: graph.edges.length };
  row.bfs = meanTime(() => bfs(graph, 0, false), r => {
    if (r.order.length !== n || r.events.length) throw new Error('BFS validation failed.');
  });
  row.dfs = meanTime(() => dfs(graph, false), r => {
    if (r.order.length !== n || r.backEdges.length || r.events.length) throw new Error('DFS validation failed.');
  });
  row.topologicalSort = meanTime(() => topologicalSort(graph, false), r => {
    checkOrder(graph, r.order);
    if (r.cyclic || r.events.length) throw new Error('Topological validation failed.');
  });
  row.scc = meanTime(() => stronglyConnectedComponents(graph, false), r => {
    if (r.components.length !== n || r.cyclicComponents.length || r.events.length) throw new Error('SCC validation failed.');
  });
  graphRows.push(row);
}
function key(i) { return `tool_${String(i).padStart(5, '0')}`; }
function balancedInsert(tree, lo, hi) {
  // This generator is separate from the tested BST and does not rebalance it.
  if (lo > hi) return;
  const middle = Math.floor((lo + hi) / 2);
  tree.insert(key(middle), middle, false);
  balancedInsert(tree, lo, middle - 1);
  balancedInsert(tree, middle + 1, hi);
}
function height(tree) {
  if (tree.root === -1) return -1;
  const ids = [tree.root], depths = [0];
  let head = 0, maximum = 0;
  while (head < ids.length) {
    const node = tree.nodes[ids[head]], depth = depths[head++];
    if (depth > maximum) maximum = depth;
    for (const child of [node.left, node.right]) {
      if (child !== -1) { ids.push(child); depths.push(depth + 1); }
    }
  }
  return maximum;
}
function measureSearch(tree, n) {
  const query = key(n - 1);
  const batch = 100;
  // Batching avoids pretending one microsecond-scale lookup is a stable timing.
  for (let i = 0; i < WARMUPS * batch; i++) tree.search(query, false);
  let last, total = 0;
  for (let sample = 0; sample < REPEATS; sample++) {
    const start = performance.now();
    for (let j = 0; j < batch; j++) last = tree.search(query, false);
    total += performance.now() - start;
    consumed += last.path.length;
  }
  if (!last.found || last.value !== n - 1 || last.events.length) throw new Error('BST search validation failed.');
  return { meanMs: Number((total / (REPEATS * batch)).toFixed(6)), comparisons: last.path.length, height: height(tree) };
}
const bstRows = [];
for (const n of [100, 1000, 5000]) {
  const balanced = new ToolBST(), ascending = new ToolBST();
  balancedInsert(balanced, 0, n - 1);
  for (let i = 0; i < n; i++) ascending.insert(key(i), i, false);
  bstRows.push({ nodes: n, balanced: measureSearch(balanced, n), ascending: measureSearch(ascending, n) });
}
const report = {
  generatedAt: new Date().toISOString(),
  environment: { runtime: process.version, platform: process.platform, architecture: process.arch },
  method: {
    warmups: WARMUPS,
    repetitions: REPEATS,
    statistic: 'arithmetic mean in milliseconds',
    graph: 'Deterministic directed acyclic graph: edges u → u+1, u+7, u+31 when the target exists. Graph construction excluded.',
    trace: false,
    timingExcludes: ['LLM/API calls', 'network', 'graph construction', 'visualization', 'playback delays'],
    checks: 'Actual instrumented edge inspections. Different algorithms perform different numbers of passes; counters are not equal-cost CPU instructions.',
    bst: 'Search greatest key after balanced midpoint insertion or ascending insertion. Tree construction excluded. 100 lookups per timed batch, 30 batches, 8 warm-up batches. Recorded mean is per lookup.',
    caveat: 'Timings vary with runtime warm-up, garbage collection and machine load. These samples illustrate the implementation; they do not prove asymptotic bounds.'
  },
  graphRows,
  bstRows,
  validation: 'Full traversal, topological-edge ordering, singleton DAG SCCs, and BST returned values verified outside timing.',
  consumed
};
await mkdir(new URL('../public/', import.meta.url), { recursive: true });
await writeFile(outputURL, JSON.stringify(report, null, 2) + '\n');
console.log(`Saved ${fileURLToPath(outputURL)}`);
console.log('V\tE\tBFS ms\tDFS ms\tTopo ms\tSCC ms');
for (const row of graphRows) console.log(`${row.vertices}\t${row.edges}\t${row.bfs.meanMs}\t${row.dfs.meanMs}\t${row.topologicalSort.meanMs}\t${row.scc.meanMs}`);
console.log('BST nodes\tBalanced comparisons\tAscending comparisons');
for (const row of bstRows) console.log(`${row.nodes}\t${row.balanced.comparisons}\t${row.ascending.comparisons}`);
