# AgentScope architecture and correctness notes

## Model, harness, and tools

OpenAI's documented function-calling loop separates a model's proposed request from application execution: the application supplies tool definitions, receives named calls and arguments, executes a handler, and returns observations. [Official function-calling guide](https://developers.openai.com/api/docs/guides/function-calling).

AgentScope implements that application boundary with a custom tool registry, graph algorithms, bounded file tools, and explicit checks. The algorithms are choices for this course project. They do not describe the private internals of a commercial agent or a transformer's reasoning.

| Layer | Responsibility in the project workbench |
| --- | --- |
| Local provider | Choose a fixed inspect–plan–read–edit–check sequence and a stylesheet repair when its eligibility rule holds |
| Live OpenAI provider | Choose tool requests and proposed file content using the task and returned observations |
| Harness | Resolve tool names, validate arguments and plans, enforce file/read/edit limits, and record verification revisions |
| Core algorithms | Execute BST lookup, BFS, DFS, Kahn topological sorting, and SCC diagnosis where the tool needs them |
| File tools | Read or change the actual uploaded working copy and compute stylesheet-reference checks |
| Inspector | Render recorded operation snapshots and the corresponding visible file state |

The model is not asked to pretend to run our BFS or to invent queue states. Neither provider decides whether a check passed: the tool computes that result.

## Bounded workspace

The default `/` route opens the HTML/CSS workbench. It accepts one to six flat HTML/CSS files, with at least one HTML file and at most 10,000 UTF-8 bytes of combined content. Files are held in an isolated working copy. Tools can edit an existing, previously read file, with at most two edits per run; users keep changes by downloading them.

Uploads and downloads use object records for transport. The main tool/algorithm path stores the working files and membership state in indexed arrays and uses the custom registry and graph core. UI formatting and transport code do not replace the core algorithms.

The preview renders a restricted representation of the HTML and local CSS. Scripts, remote resources, and form submission are disabled. It is not a full browser application test environment. The tools have no shell or general code-execution capability.

## Two graph meanings

**Workspace graph:** a virtual workspace vertex connects to the uploaded files with explicit inventory edges. HTML stylesheet references provide a second edge type, linking an HTML file to an existing stylesheet or a visible missing target. BFS starts at the workspace and traverses these represented relationships using its custom FIFO queue. The inventory already knows all uploaded names; BFS does not infer semantic relevance or select a replacement file. A missing target is graph metadata, not a file that can be read or edited.

**Task graph:** the workbench has Read, Edit, and Check work items. An edge A → B means A is a prerequisite of B. DFS validates directed-cycle behavior. A cycle prevents plan approval, and SCC diagnoses its mutually reachable tasks. For a valid DAG, Kahn's algorithm uses in-degrees and a ready queue to compute an order. The harness stores that returned order and requires preceding approved tasks to be completed before allowing a later task. The ordering therefore affects execution; computing it does not itself read a file, perform an edit, or establish success.

The deliberate circular example proposes Read → Edit → Check → Read. It changes the plan presented to the real validation path, not the algorithm implementation. Rejecting it prevents the file edit. SCC diagnosis applies to a rejected cyclic graph; a complete topological ordering is not emitted for it.

## Where the edit decision comes from

Local repair requires exactly one missing stylesheet reference in the entry HTML and exactly one available CSS file. Its deterministic rule chooses that file as the replacement. No CSS candidate or an ambiguous candidate set produces no successful local repair. The missing-CSS example demonstrates this limitation.

Live mode lets the model propose replacement content based on actual `inspect` and `read` observations. The same tool restrictions and checks apply. BFS discovers represented links, DFS/SCC evaluate dependencies, and Kahn orders prerequisites; none of those graph algorithms writes the proposed HTML content.

## Trace and playback semantics

The shared implementations emit operation snapshots. The project runtime wraps relevant snapshots as `kind: "algorithm"` events with the graph and operation context. The inspector displays the actual search path, queue, stack, vertex state, in-degree values, order, or component assignments captured by those calls. It does not recompute a decorative second simulation.

A synchronous tool call can calculate several snapshots before the UI displays them. Local playback consumes pending events before requesting the next tool batch. This keeps later tool execution from advancing ahead of the current batch, while preserving a simple ordinary-function algorithm implementation.

Back, Replay, and timeline navigation display earlier snapshots without reexecuting or undoing tools. The displayed previews, code changes, and downloadable state follow the visible event prefix. Internal session state may already be at the end of a computed batch.

In live mode, server execution and display playback are separate. Pausing freezes the display while incoming events may continue to buffer. Stop run aborts the network request; it is not an undo operation for actions already executed. The trace contains observable tool requests and effects, not private chain-of-thought, neural activations, or attention weights.

## Correctness conditions

| Condition | What the code must preserve |
| --- | --- |
| BST ordering | Left-subtree keys precede the node; right-subtree keys follow it; only a found registry entry resolves a handler |
| BFS discovery | Mark a vertex when discovered and enqueue it once within the traversal; FIFO expansion yields edge-distance layers |
| DFS active state | Gray vertices are unfinished; an edge to a gray ancestor in the directed graph identifies a cycle |
| Kahn ordering | Every prerequisite precedes its dependent in a complete result; in-degree updates match removed edges |
| SCC membership | Vertices in a component are mutually reachable; a singleton is cyclic only if it has a self-loop |
| Plan approval | A rejected or cyclic plan cannot authorize an edit; required Read → Edit → Check prerequisites must be present |
| File authorization | Only uploaded names can be read or edited, and a particular file must be read before it is edited |
| Revision check | A passing result belongs to the checked revision; another edit requires a new check |

The workbench check examines local stylesheet references in all uploaded HTML files and requires at least one reference in the entry page. Its `verified` result means those implemented conditions passed for the current edited revision. It does not certify arbitrary prompt fulfillment, valid HTML/CSS in general, visual quality, or all browser behavior. A changed preview is evidence of a visible effect, not a substitute for stating this scope.

## Complexity accounting

For a graph with V vertices and E edges, the adjacency-list core BFS, DFS, Kahn topological sort, and Kosaraju SCC algorithms take O(V + E) time without visual trace copies. BFS and Kahn use O(V) auxiliary state. DFS uses O(V) traversal state and can return O(E) back edges. SCC also stores a transpose, giving O(V + E) auxiliary space.

BST operations use O(h) key comparisons for tree height h. A comparison of names can itself take O(L) for key length L. The ordinary BST is not self-balancing: an ordered insertion sequence can give O(T) lookup for T tools. Comparison paths use O(h) space; the inorder implementation allocates an O(T) stack and output.

Trace recording is additional work. Retaining S snapshots of size K costs O(SK) space and copying work. Graph metadata, queue/stack copies, and per-event view data make K larger than one scalar operation. Parsing HTML, resolving filenames, constructing metadata, executing tools, model/network latency, and human playback time are also outside the bare traversal bound. Do not label the entire workbench or its animation O(V + E).

The tiny BFS check and `scripts/bench.mjs` time core algorithms with tracing disabled. Graph construction and UI playback should stay outside the measured section. Record actual input sizes and timings; JavaScript compilation, garbage collection, and timer precision can make small runs noisy. Such measurements illustrate behavior but do not prove asymptotic complexity.

## Failure cases

| Condition | Expected meaning |
| --- | --- |
| Circular plan | DFS detects the cycle; SCC identifies its members; no edit is authorized |
| Missing CSS | The target is visible as missing; the local repair rule has no replacement and ends without a successful edit |
| Ambiguous local repair | The deterministic eligibility rule does not guess among alternatives |
| Unknown tool or invalid arguments | The request is rejected rather than dispatched to a different operation |
| Missing live configuration | Local mode remains available; paid live mode cannot start |
| Provider failure or budget exhaustion | Report the observed error or incomplete run; do not substitute scripted success |
| Edit after a passing check | Earlier verification is stale and cannot certify the new revision |

## Classroom lab and portable builds

**Classroom lab** retains the earlier shipping-rule fixture, detailed algorithm examples, and full benchmark view. Its preset related-file graph and shipping test cases are distinct from the workbench's extracted stylesheet graph and link checks. Both use the shared custom algorithm core.

`npm run standalone` generates the project workbench and classroom lab as separate offline HTML files from the same modules. These are portable demonstrations; live calls require the full server-backed source. Rebuild the standalone artifacts after source changes. Documentation of the features is not evidence that a particular deployment or paid model run has been tested; report those outcomes only after observing them.
