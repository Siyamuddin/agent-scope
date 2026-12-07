/**
 * AgentScope — independently implemented course algorithms.
 *
 * All graph vertices have numeric IDs 0..n-1. Graph adjacency is stored as
 * arrays of neighbor IDs, never Map/Set/dictionary lookups. Object records
 * describe nodes/results; they are not associative indexes. No built-in sort
 * or graph/heap libraries are used.
 *
 * trace=false disables all snapshots. Bounds below exclude trace snapshots,
 * which deliberately copy O(V) display state per event on the tiny demo graphs.
 */

function integer(value, name, minimum = 0) {
  if (!Number.isInteger(value) || value < minimum) {
    throw new RangeError(`${name} must be an integer >= ${minimum}.`);
  }
}

/** Fixed-capacity circular queue. Enqueue/dequeue O(1), storage O(capacity). */
export class Queue {
  constructor(capacity = 16) {
    integer(capacity, 'Queue capacity', 1);
    this.capacity = capacity;
    this.data = new Array(capacity);
    this.head = 0;
    this.tail = 0;
    this.size = 0;
  }
  enqueue(value) {
    if (this.size === this.capacity) throw new RangeError('Queue overflow.');
    this.data[this.tail] = value;
    this.tail = (this.tail + 1) % this.capacity;
    this.size++;
  }
  dequeue() {
    if (!this.size) throw new RangeError('Queue underflow.');
    const value = this.data[this.head];
    this.data[this.head] = undefined;
    this.head = (this.head + 1) % this.capacity;
    this.size--;
    return value;
  }
  peek() {
    if (!this.size) throw new RangeError('Queue underflow.');
    return this.data[this.head];
  }
  push(value) { this.enqueue(value); }
  pop() { return this.dequeue(); }
  isEmpty() { return this.size === 0; }
  values() {
    const values = new Array(this.size);
    for (let i = 0; i < this.size; i++) values[i] = this.data[(this.head + i) % this.capacity];
    return values;
  }
}

/** Fixed-capacity array stack. Push/pop/peek O(1), storage O(capacity). */
export class Stack {
  constructor(capacity = 1024) {
    integer(capacity, 'Stack capacity', 1);
    this.capacity = capacity;
    this.data = new Array(capacity);
    this.size = 0;
  }
  push(value) {
    if (this.size === this.capacity) throw new RangeError('Stack overflow.');
    this.data[this.size++] = value;
  }
  pop() {
    if (!this.size) throw new RangeError('Stack underflow.');
    const value = this.data[--this.size];
    this.data[this.size] = undefined;
    return value;
  }
  peek() {
    if (!this.size) throw new RangeError('Stack underflow.');
    return this.data[this.size - 1];
  }
  isEmpty() { return this.size === 0; }
  values() {
    const values = new Array(this.size);
    for (let i = 0; i < this.size; i++) values[i] = this.data[i];
    return values;
  }
}

/** Directed adjacency-list graph. Construction/storage O(V+E). Parallel edges are allowed. */
export class Graph {
  constructor(n, edges = []) {
    integer(n, 'Vertex count');
    if (!Array.isArray(edges)) throw new TypeError('Edges must be an array.');
    this.n = n;
    this.adj = new Array(n);
    this.edges = new Array(edges.length);
    for (let i = 0; i < n; i++) this.adj[i] = [];
    for (let i = 0; i < edges.length; i++) {
      const edge = edges[i];
      if (!Array.isArray(edge) || edge.length < 2) throw new TypeError('Each edge must contain [from, to].');
      const u = edge[0], v = edge[1];
      this.validateVertex(u);
      this.validateVertex(v);
      this.edges[i] = [u, v];
      this.adj[u][this.adj[u].length] = v;
    }
  }
  validateVertex(v) {
    integer(v, 'Vertex');
    if (v >= this.n) throw new RangeError(`Vertex ${v} is outside this graph.`);
  }
  indegree() {
    const result = new Array(this.n).fill(0);
    for (let i = 0; i < this.edges.length; i++) result[this.edges[i][1]]++;
    return result;
  }
  transpose() {
    const edges = new Array(this.edges.length);
    for (let i = 0; i < edges.length; i++) edges[i] = [this.edges[i][1], this.edges[i][0]];
    return new Graph(this.n, edges);
  }
}

function emit(events, trace, algorithm, type, message, detail = {}) {
  if (!trace) return;
  events[events.length] = { algorithm, type, message, node: -1, edge: null, ...detail };
}

function stackVertices(stack) {
  const result = new Array(stack.size);
  for (let i = 0; i < stack.size; i++) {
    const value = stack.data[i];
    result[i] = typeof value === 'number' ? value : value.node;
  }
  return result;
}

/**
 * BFS: O(V+E) time, O(V) auxiliary storage. Returns
 * {order, distances, parents, events, checks}; unreachable distances are Infinity.
 */
export function bfs(graph, source = 0, trace = true) {
  if (!(graph instanceof Graph)) throw new TypeError('Expected a Graph.');
  const distances = new Array(graph.n).fill(Infinity);
  const parents = new Array(graph.n).fill(-1);
  const discovered = new Array(graph.n).fill(false);
  const order = [], events = [];
  if (graph.n === 0) {
    emit(events, trace, 'BFS', 'done', 'Empty graph: there is nothing to explore.', { queue: [], visited: [], order: [] });
    return { order, distances, parents, events, checks: 0 };
  }
  graph.validateVertex(source);
  const queue = new Queue(graph.n);
  let checks = 0;
  distances[source] = 0;
  discovered[source] = true;
  queue.enqueue(source);
  const record = (type, message, node = -1, edge = null) => {
    if (trace) emit(events, true, 'BFS', type, message, { node, edge, queue: queue.values(), visited: order.slice(), order: order.slice(), distances: distances.slice(), parents: parents.slice(), active: node < 0 ? [] : [node] });
  };
  record('enqueue', `Discover vertex ${source} and enqueue it at distance 0.`, source);
  while (queue.size) {
    const u = queue.dequeue();
    order[order.length] = u;
    record('visit', `Dequeue vertex ${u}; inspect its outgoing dependencies.`, u);
    for (let j = 0; j < graph.adj[u].length; j++) {
      const v = graph.adj[u][j];
      checks++;
      if (!discovered[v]) {
        discovered[v] = true;
        parents[v] = u;
        distances[v] = distances[u] + 1;
        queue.enqueue(v);
        record('enqueue', `Discover vertex ${v} through ${u}; distance ${distances[v]}.`, v, [u, v]);
      } else record('skip', `Vertex ${v} is already discovered; do not enqueue it again.`, u, [u, v]);
    }
  }
  record('done', `Exploration complete: ${order.length} of ${graph.n} vertices reachable.`);
  return { order, distances, parents, events, checks };
}

/**
 * Iterative full DFS forest: O(V+E) time, O(V) auxiliary storage. Colors are
 * 0=white, 1=gray, 2=black. A back edge goes to a gray ancestor (including self).
 * Returns {order,finishOrder,discovery,finish,parents,backEdges,events,checks}.
 */
export function dfs(graph, trace = true) {
  if (!(graph instanceof Graph)) throw new TypeError('Expected a Graph.');
  const colors = new Array(graph.n).fill(0);
  const discovery = new Array(graph.n).fill(0), finish = new Array(graph.n).fill(0);
  const parents = new Array(graph.n).fill(-1);
  const stack = new Stack(Math.max(1, graph.n));
  const order = [], finishOrder = [], backEdges = [], events = [];
  let clock = 0, checks = 0;
  const record = (type, message, node = -1, edge = null) => {
    if (trace) emit(events, true, 'DFS', type, message, { node, edge, stack: stackVertices(stack), visited: order.slice(), order: order.slice(), colors: colors.slice(), discovery: discovery.slice(), finish: finish.slice(), active: stackVertices(stack) });
  };
  record('start', 'Visit every component; keep unfinished vertices on a custom stack.');
  for (let root = 0; root < graph.n; root++) {
    if (colors[root] !== 0) continue;
    colors[root] = 1;
    discovery[root] = ++clock;
    order[order.length] = root;
    stack.push({ node: root, next: 0 });
    record('discover', `Start a new DFS tree at vertex ${root}.`, root);
    while (stack.size) {
      const frame = stack.peek(), u = frame.node;
      if (frame.next < graph.adj[u].length) {
        const v = graph.adj[u][frame.next++];
        checks++;
        if (colors[v] === 0) {
          parents[v] = u;
          colors[v] = 1;
          discovery[v] = ++clock;
          order[order.length] = v;
          stack.push({ node: v, next: 0 });
          record('discover', `Tree edge ${u} → ${v}; descend into vertex ${v}.`, v, [u, v]);
        } else if (colors[v] === 1) {
          backEdges[backEdges.length] = [u, v];
          record('back-edge', `Back edge ${u} → ${v}: an unfinished ancestor proves a directed cycle.`, v, [u, v]);
        } else record('skip', `Vertex ${v} is finished; continue exploring vertex ${u}.`, u, [u, v]);
      } else {
        stack.pop();
        colors[u] = 2;
        finish[u] = ++clock;
        finishOrder[finishOrder.length] = u;
        record('finish', `Finish vertex ${u} at time ${finish[u]} and pop its frame.`, u);
      }
    }
  }
  record('done', `DFS complete: ${backEdges.length} back edge(s) found.`);
  return { order, finishOrder, discovery, finish, parents, backEdges, events, checks };
}

/**
 * Kahn topological sort: O(V+E) time, O(V) auxiliary storage. 'blocked' is the
 * unscheduled remainder, which can include downstream tasks outside any cycle.
 * Use SCC to distinguish actual cycle members from merely blocked dependents.
 */
export function topologicalSort(graph, trace = true) {
  if (!(graph instanceof Graph)) throw new TypeError('Expected a Graph.');
  const indegree = graph.indegree();
  const queue = new Queue(Math.max(1, graph.n));
  const order = [], events = [];
  let checks = graph.edges.length;
  for (let v = 0; v < graph.n; v++) if (indegree[v] === 0) queue.enqueue(v);
  const record = (type, message, node = -1, edge = null) => {
    if (trace) emit(events, true, 'Topological Sort', type, message, { node, edge, queue: queue.values(), indegree: indegree.slice(), order: order.slice(), visited: order.slice(), active: node < 0 ? [] : [node] });
  };
  record('ready', 'Count prerequisites and enqueue all vertices with zero in-degree.');
  while (queue.size) {
    const u = queue.dequeue();
    order[order.length] = u;
    record('schedule', `Schedule vertex ${u}: every prerequisite has already been scheduled.`, u);
    for (let j = 0; j < graph.adj[u].length; j++) {
      const v = graph.adj[u][j];
      checks++;
      indegree[v]--;
      if (indegree[v] === 0) {
        queue.enqueue(v);
        record('unlock', `Remove dependency ${u} → ${v}; vertex ${v} is now ready.`, v, [u, v]);
      } else record('decrement', `Remove dependency ${u} → ${v}; ${indegree[v]} prerequisite(s) remain.`, v, [u, v]);
    }
  }
  const cyclic = order.length !== graph.n;
  const blocked = [];
  for (let v = 0; v < graph.n; v++) if (indegree[v] > 0) blocked[blocked.length] = v;
  record(cyclic ? 'blocked' : 'done', cyclic ? `Cycle detected: ${blocked.length} task(s) remain unscheduled. Some can be downstream of the cycle.` : `Valid order found for all ${graph.n} tasks.`);
  return { order, cyclic, blocked, indegree, events, checks };
}

/**
 * Kosaraju SCC: O(V+E) time and O(V+E) space including a transposed graph.
 * Returns all components, componentOf, cyclicComponents, cyclicComponentIds.
 * A singleton is cyclic only if it has a self-loop.
 */
export function stronglyConnectedComponents(graph, trace = true) {
  if (!(graph instanceof Graph)) throw new TypeError('Expected a Graph.');
  const first = dfs(graph, trace), events = [];
  emit(events, trace, 'SCC', 'pass', 'Pass 1: compute DFS finish order on the original graph.', { phase: 'finish-order', components: [] });
  if (trace) for (let i = 0; i < first.events.length; i++) {
    events[events.length] = { ...first.events[i], algorithm: 'SCC', phase: 'finish-order', components: [] };
  }
  const transposed = graph.transpose();
  const componentOf = new Array(graph.n).fill(-1);
  const selfLoop = new Array(graph.n).fill(false);
  for (let i = 0; i < graph.edges.length; i++) {
    if (graph.edges[i][0] === graph.edges[i][1]) selfLoop[graph.edges[i][0]] = true;
  }
  const components = [], cyclicComponents = [], cyclicComponentIds = [], order = [];
  const stack = new Stack(Math.max(1, graph.n));
  let checks = first.checks + graph.edges.length;
  const record = (type, message, node = -1, edge = null) => {
    if (!trace) return;
    const copy = new Array(components.length);
    for (let i = 0; i < components.length; i++) copy[i] = components[i].slice();
    emit(events, true, 'SCC', type, message, { phase: 'transpose', node, edge, stack: stackVertices(stack), visited: order.slice(), order: order.slice(), components: copy, componentOf: componentOf.slice(), active: stackVertices(stack) });
  };
  record('transpose', 'Reverse all edges, then explore in decreasing finish time.');
  for (let i = first.finishOrder.length - 1; i >= 0; i--) {
    const root = first.finishOrder[i];
    if (componentOf[root] !== -1) continue;
    const id = components.length, component = [];
    components[id] = component;
    componentOf[root] = id;
    component[component.length] = root;
    order[order.length] = root;
    stack.push({ node: root, next: 0 });
    record('component-start', `Start strongly connected component ${id + 1} at vertex ${root}.`, root);
    while (stack.size) {
      const frame = stack.peek(), u = frame.node;
      if (frame.next < transposed.adj[u].length) {
        const v = transposed.adj[u][frame.next++];
        checks++;
        if (componentOf[v] === -1) {
          componentOf[v] = id;
          component[component.length] = v;
          order[order.length] = v;
          stack.push({ node: v, next: 0 });
          record('component-add', `Vertex ${v} joins component ${id + 1}.`, v, [u, v]);
        }
      } else {
        stack.pop();
        record('finish', `Finish vertex ${u} in component ${id + 1}.`, u);
      }
    }
    if (component.length > 1 || (component.length === 1 && selfLoop[component[0]])) {
      cyclicComponents[cyclicComponents.length] = component.slice();
      cyclicComponentIds[cyclicComponentIds.length] = id;
      record('cycle', `Component ${id + 1} contains a directed cycle.`, root);
    } else record('component-done', `Component ${id + 1} is a single task without a self-loop.`, root);
  }
  record('done', `${components.length} strongly connected component(s); ${cyclicComponents.length} cyclic group(s).`);
  return { components, componentOf, cyclicComponents, cyclicComponentIds, finishOrder: first.finishOrder, events, checks };
}

/**
 * Unbalanced BST keyed by tool names. Lookup/insert/delete O(h), worst O(n);
 * inorder O(n). Node IDs stay stable; deleted slots are null in internal nodes.
 * snapshot().nodes contains only live records with numeric child/parent IDs.
 * No balancing claim is made. String comparisons cost O(key length) in general.
 *
 * search(key, trace=true) => {found,node,value,path,events}
 * insert(key,value=null,trace=true) => {inserted,updated,node,path,events}
 * delete(key,trace=true) => {deleted,node,path,events}
 * inorder(trace=true) => {keys,values,nodes,events}
 */
export class ToolBST {
  constructor() { this.root = -1; this.nodes = []; this.size = 0; }
  _key(key) {
    if (typeof key !== 'string' || key.length === 0) throw new TypeError('Tool names must be nonempty strings.');
  }
  snapshot() {
    const nodes = [];
    for (let i = 0; i < this.nodes.length; i++) if (this.nodes[i] !== null) nodes[nodes.length] = { ...this.nodes[i] };
    return { root: this.root, nodes, size: this.size };
  }
  _event(events, trace, type, message, node = -1, path = []) {
    if (!trace) return;
    const tree = this.snapshot();
    events[events.length] = { algorithm: 'BST', type, message, node, edge: null, path: path.slice(), visited: path.slice(), active: node < 0 ? [] : [node], nodes: tree.nodes, root: tree.root };
  }
  search(key, trace = true) {
    this._key(key);
    const path = [], events = [];
    let id = this.root;
    while (id !== -1) {
      const node = this.nodes[id];
      path[path.length] = id;
      this._event(events, trace, 'compare', `Compare “${key}” with “${node.key}”.`, id, path);
      if (key === node.key) {
        this._event(events, trace, 'found', `Tool “${key}” found after ${path.length} comparison(s).`, id, path);
        return { found: true, node: { ...node }, value: node.value, path, events };
      }
      id = key < node.key ? node.left : node.right;
    }
    this._event(events, trace, 'missing', `Tool “${key}” is not registered.`, -1, path);
    return { found: false, node: null, value: undefined, path, events };
  }
  insert(key, value = null, trace = true) {
    this._key(key);
    const path = [], events = [];
    let parent = -1, id = this.root;
    while (id !== -1) {
      const node = this.nodes[id];
      path[path.length] = id;
      this._event(events, trace, 'compare', `Compare “${key}” with “${node.key}” before insertion.`, id, path);
      if (key === node.key) {
        node.value = value;
        this._event(events, trace, 'update', `Replace the handler record for existing tool “${key}”.`, id, path);
        return { inserted: false, updated: true, node: { ...node }, path, events };
      }
      parent = id;
      id = key < node.key ? node.left : node.right;
    }
    id = this.nodes.length;
    const node = { id, key, value, left: -1, right: -1, parent };
    this.nodes[id] = node;
    if (parent === -1) this.root = id;
    else if (key < this.nodes[parent].key) this.nodes[parent].left = id;
    else this.nodes[parent].right = id;
    this.size++;
    path[path.length] = id;
    this._event(events, trace, 'insert', `Register tool “${key}” in its BST position.`, id, path);
    return { inserted: true, updated: false, node: { ...node }, path, events };
  }
  _transplant(oldId, nextId) {
    const old = this.nodes[oldId];
    if (old.parent === -1) this.root = nextId;
    else if (this.nodes[old.parent].left === oldId) this.nodes[old.parent].left = nextId;
    else this.nodes[old.parent].right = nextId;
    if (nextId !== -1) this.nodes[nextId].parent = old.parent;
  }
  delete(key, trace = true) {
    const result = this.search(key, trace), events = result.events, path = result.path;
    if (!result.found) return { deleted: false, node: null, path, events };
    const id = result.node.id, node = this.nodes[id], removed = { ...node };
    if (node.left === -1) this._transplant(id, node.right);
    else if (node.right === -1) this._transplant(id, node.left);
    else {
      let successor = node.right;
      while (this.nodes[successor].left !== -1) {
        path[path.length] = successor;
        this._event(events, trace, 'successor', 'Find the smallest key in the right subtree.', successor, path);
        successor = this.nodes[successor].left;
      }
      const replacement = this.nodes[successor];
      if (replacement.parent !== id) {
        this._transplant(successor, replacement.right);
        replacement.right = node.right;
        this.nodes[replacement.right].parent = successor;
      }
      this._transplant(id, successor);
      replacement.left = node.left;
      this.nodes[replacement.left].parent = successor;
    }
    this.nodes[id] = null;
    this.size--;
    this._event(events, trace, 'delete', `Remove tool “${key}”; BST order is preserved.`, -1, path);
    return { deleted: true, node: removed, path, events };
  }
  inorder(trace = true) {
    const stack = new Stack(Math.max(1, this.size));
    const keys = [], values = [], nodes = [], events = [];
    let id = this.root;
    while (id !== -1 || stack.size) {
      while (id !== -1) { stack.push(id); id = this.nodes[id].left; }
      id = stack.pop();
      const node = this.nodes[id];
      keys[keys.length] = node.key;
      values[values.length] = node.value;
      nodes[nodes.length] = { ...node };
      this._event(events, trace, 'visit', `Inorder visits “${node.key}”.`, id, []);
      id = node.right;
    }
    this._event(events, trace, 'done', `Inorder lists ${keys.length} tool(s) in lexical order.`);
    return { keys, values, nodes, events };
  }
}
