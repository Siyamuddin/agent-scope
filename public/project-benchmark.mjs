import {Graph, bfs} from './core.mjs';

/**
 * Tiny empirical check of the same from-scratch BFS used by the workbench.
 * Build a directed chain outside the timed region, then traverse it repeatedly.
 * Tracing is disabled: copying UI snapshots is not part of the O(V + E) bound.
 * Timing is an average per traversal, not a proof of asymptotic complexity.
 */
export function measureBFS() {
  const sizes = [32, 64, 128, 256, 512];
  const repetitions = 160;
  const rows = [];
  for (const vertices of sizes) {
    const edges = [];
    for (let i = 1; i < vertices; i++) edges[edges.length] = [i - 1, i];
    const graph = new Graph(vertices, edges);
    for (let warmup = 0; warmup < 16; warmup++) bfs(graph, 0, false);
    let result;
    const started = performance.now();
    for (let repetition = 0; repetition < repetitions; repetition++) result = bfs(graph, 0, false);
    const elapsed = performance.now() - started;
    rows[rows.length] = {
      vertices,
      edges: edges.length,
      edgeChecks: result.checks,
      visited: result.order.length,
      microseconds: elapsed * 1000 / repetitions,
      repetitions,
    };
  }
  return rows;
}
