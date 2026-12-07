# AgentScope

**Watch an agent work. Inspect the algorithms that make its tools work.**

AgentScope is an educational web application for an Algorithms and Lab term project. The default home page is a **project workbench**: upload a small HTML/CSS site, step through the actual algorithms behind its tools, watch the working copy change, and download edited files. **Load sample** demonstrates Campus Coffee with a broken stylesheet link. Algorithm state and the Before/After previews belong to the same run. The original checkout-rule examples and full algorithm benchmarks remain available through **Classroom lab**.

The application exposes the agent's observable actions: tool requests, file reads, dependency checks, queue changes, code/configuration changes, and test results. It does **not** expose private model reasoning or reproduce the internal implementation of ChatGPT, Claude Code, or Codex.

## Two modes

| Mode | Chooses tool calls | Runs tools and course algorithms | Needs a key |
| --- | --- | --- | --- |
| Local rules · no API | A deterministic local provider | Actual file tools and shared course algorithms | No |
| Live OpenAI | An OpenAI model via the server | The same real algorithm/runtime code | Server configuration required |

In either workbench mode, tools operate on the supplied project files in memory. Local mode specifically repairs one broken stylesheet link when exactly one local CSS file is available; it does not interpret arbitrary tasks. Live mode lets the model choose tools from observations. The original files remain untouched until you choose to save a downloaded edit.

Uploads must form a flat project of **one to six HTML/CSS files, with at least one HTML file and at most 10,000 UTF-8 bytes in total**. The preview disables scripts, remote assets, and form submission. A passing check means the current edited revision's local stylesheet references resolve; it does **not** establish visual quality, general browser correctness, or fulfillment of every request in the prompt. See [PROJECT_AGENT.md](PROJECT_AGENT.md) for the short workbench walkthrough.

## Run locally

Use Node.js 22 or later.

```bash
npm start
```

Open the local URL printed by the server. `/` opens the workbench; its **Classroom lab** link opens the original visualization. Local mode works without network access after the application loads. The project has no third-party runtime dependencies.

```bash
npm test
npm run benchmark
```

To configure local live mode, place the server values in `.env.local` (do not commit this file). The start script loads it if present.

The benchmark command writes measured results to `public/benchmarks.json`. It does not call the model.

### Portable classroom copy

```bash
npm run standalone
```

Open `dist/AgentScope_Project.html` for the portable project workbench, or `dist/AgentScope_Demo.html` for the original classroom lab and benchmarks. These files need no installation or network connection. **Live OpenAI mode is disabled in standalone files**; deploy the full source project, including `api/` and `lib/`, or run the local server for live calls. Rebuild after source changes. The builder reads the existing modules, so there is no separately maintained copy of the core algorithms.

## Enable live OpenAI mode

Set these **server environment variables** in your Vercel project's environment settings or your local process:

| Variable | Purpose |
| --- | --- |
| `OPENAI_API_KEY` | OpenAI credential, stored as a secret |
| `OPENAI_MODEL` | Optional server-selected model override; default `gpt-6.2-sol` |
| `AGENTSCOPE_DEMO_TOKEN` | Private demo access token required by the paid live endpoint |

Enter the **demo access token**, not your OpenAI API key, in the application's live-mode control. The browser sends the token in `x-demo-token`. The API key stays on the server and is never embedded in browser JavaScript. Live mode remains unavailable when required server configuration is missing. Model/API errors are reported explicitly, with no silent switch to simulated results.

The project agent supports the uploaded static HTML/CSS workspace, with at most nine model requests, two edits, 2,000 prompt characters, and 4,000 output tokens per request. Its run budget is 85 seconds, with a 24-second timeout per provider request. Files read by the live agent are sent to OpenAI; use files you are allowed to share. These limits do not promise latency or a fixed monetary charge.

The separate classroom checkout agent retains its own limits: 10 model calls, 30 tool calls, three patches, 1,600 output tokens per call, and 110 seconds per run. Neither interface runs a shell or executes generated code.

After changing production environment variables on Vercel, redeploy to make them available to the new function deployment. The demo token is a small classroom access gate, not a full user-account system.

## What the project agent changes

The workbench tools are `inspect`, `plan`, `read`, `edit`, and `check`. Inspection builds a graph containing the workspace, uploaded files, and stylesheet references, including visibly missing targets. Workspace-to-file edges represent the upload inventory; HTML-to-stylesheet edges come from the files' contents. BFS traverses this graph. A validated Read → Edit → Check task plan must precede editing; a custom BST resolves each requested tool handler. An edit replaces one previously read file in the working copy. At most two edits are accepted per run.

The check examines stylesheet links in all uploaded HTML files, requires a stylesheet reference in the entry page, and records the checked revision. A later edit invalidates that earlier result. Review the Before/After previews and source change as well as the link check. The preview is a restricted view of the uploaded page rather than a general web application runtime.

### Step through one connected workflow

The inspector renders operation snapshots emitted by the actual BST, BFS, DFS, Kahn topological sort, and SCC implementations. Inspect the current node or edge alongside the queue, stack, in-degree values, search path, or component membership. Step, back, playback, and phase controls let the presenter connect a tool request to the algorithm that handles it and then to its file effect.

**Playback is a view of recorded execution.** A tool's algorithm call can calculate a group of snapshots before they are displayed. In local mode, the next tool waits until pending trace events have been consumed. Going back replays earlier state; it does not undo a tool. In live mode, pausing affects the display while the server may continue producing events. **Stop run** aborts the network request.

### Four workbench cases to rehearse

1. **Sample repair:** show the broken stylesheet reference, step through lookup, exploration and plan validation, then show the actual HTML edit and current-revision link check.
2. **A different uploaded project:** upload the included `tests/fixtures/portfolio.html` and `tests/fixtures/palette.css` together. Show their filenames and **Our Algorithm Team** heading, then inspect the actual repaired HTML.
3. **Circular plan:** deliberately propose Read → Edit → Check → Read. DFS detects the back edge; SCC identifies the mutually dependent tasks; the rejected plan prevents an actual edit.
4. **Missing CSS:** supply HTML referring to an absent stylesheet with no CSS file to replace it. Show the missing graph target and the local provider ending without an edit or a passing result.

The local provider's rule chooses the stylesheet replacement when its narrow conditions are met. BFS does not invent a patch, and topological sorting does not write HTML. In Live OpenAI mode, the model chooses tool requests and proposed file content; the same harness performs lookup, validation, file operations, and checks.

### Original classroom checkout fixture

The sample workspace contains a checkout module, shipping configuration, tests, and a README. The inspector follows an explicit related-file discovery graph supplied with the fixture. It does not parse arbitrary repositories. The only mutable target is an allowlisted shipping-rule configuration, initially containing a boundary error:

```json
{"freeThreshold":50,"baseFee":4.99,"inclusive":false}
```

The correct rule uses `inclusive: true`. A subtotal of exactly 50 should therefore incur 0 shipping instead of 4.99. Inputs below and above the boundary make useful comparison cases.

This is a bounded agent demonstration. The tools do not execute arbitrary generated code, open a shell, access a user's real repository, or modify production shopping data. The rule interpreter and its tests are ordinary application code, not model-generated assertions.

## Course algorithms with a real role

| Algorithm / structure | What it actually controls | Relevant class material |
| --- | --- | --- |
| Binary search tree | Tool registration and lookup by name | Lecture 09; Lab 06 |
| Adjacency list | Workspace inventory, stylesheet references, and task dependencies | Lecture 10; Lab 07 |
| BFS + custom FIFO queue | Traverse the workspace/file/reference graph | Lecture 10; Lab 07 |
| DFS + explicit stack | Validate the task graph and detect back edges before editing | Lecture 11; Lab 08 |
| Kahn topological sort + queue | Compute the accepted order that gates subsequent task execution | Lecture 12; Lab 08 |
| Strongly connected components | Diagnose the mutually dependent tasks in a rejected cyclic plan | Lecture 12; Lab 08 |

These algorithms are implemented for **this harness**. A commercial agent may use a different registry, scheduler, search index, or orchestration design. A BST is useful here because its lookup path is explainable and it directly matches the course; it is not a claim that a BST is the best production tool registry.

Core algorithms use arrays, explicit nodes, and custom queues/stacks. No graph-solving library, built-in sorting, `Map`, or `Set` substitutes for a core operation. Ordinary objects used as fixed result records, JSON transport, and UI data do not serve as the graph's dictionary lookup mechanism.

## Four classroom-lab demonstrations to rehearse

1. **Successful repair:** inspect the workspace, validate a three-task read → patch → test plan, read the rule, patch the boundary, and verify five tests.
2. **Circular dependency:** a task requires a later task that indirectly requires the first. DFS/SCC identify the cycle. The plan cannot be executed as a prerequisite DAG.
3. **Missing tool:** inspect a failed lookup for an absent patch tool; the run stops without editing.
4. **Test, repair, verify:** the first patch leaves the boundary wrong. A real test fails; a second patch fixes it; all five tests pass on the new revision.

See [the demonstration guide](docs/DEMO_GUIDE.md) for a timed classroom script, Q&A preparation, and a slide-2 contribution table.

## Correctness checks

The supplied automated suite covers the algorithm core, classroom runtime, project tools, and API. Cases include empty structures, queue/stack boundaries, disconnected and cyclic graphs, missing tools, failed verification and repair, stale verification, malformed live requests, and request budgets. Project cases exercise a different uploaded site, UTF-8 size limits, current-revision checks, and a mocked model loop. Graph checks compare results with an independent reference on deterministic random graphs; an iterative traversal case uses a 10,000-vertex chain. Run the current suite to obtain its result and test count.

Run `npm test` before presenting. The five shipping cases displayed in a run are separate from the project's automated test suite. Live-provider tests use mocked responses, so they verify protocol and harness behavior without spending API credits. A real configured OpenAI run is an additional integration check.

## Complexity

Let **V** be vertices, **E** directed edges, **T** registered tools, and **h** BST height. Bounds below exclude visualization trace recording and model/API time.

| Operation | Time | Auxiliary space |
| --- | --- | --- |
| Graph construction | O(V + E) | O(V + E), including graph storage |
| BFS | O(V + E) | O(V) |
| DFS | O(V + E) | O(V) traversal state; up to O(E) returned back edges |
| Topological sort | O(V + E) | O(V) |
| Kosaraju SCC | O(V + E) | O(V + E), including the transpose |
| BST insert / lookup / delete | O(h) comparisons | O(h) returned comparison path, including with trace off |
| BST inorder traversal | O(T) | O(T), including the allocated stack and output |
| Queue enqueue / dequeue | O(1) | Queue capacity |
| Stack push / pop | O(1) for fixed-capacity implementation | Stack capacity |

For string tool names, an individual comparison can cost O(L), where L is the key length; O(h) counts key comparisons. An unbalanced BST can have height T−1 and O(T) lookup. A well-shaped tree has O(log T) height. AgentScope does not claim worst-case logarithmic time for an ordinary BST.

Trace snapshots deliberately copy state to make classroom inspection possible. Storing S snapshots of size K costs O(SK) space and copying work in addition to the core operation; K depends on the captured arrays and graph metadata. The instrumented teaching view's total runtime is therefore not the algorithm-only bound. Benchmark runs disable tracing and omit model latency, graph drawing, and timer-driven playback. Parsing file references and constructing workspace metadata also add work outside a single BFS call.

The classroom runtime's readiness update scans pending tasks and their prerequisites, taking O(V + E) per update in the general task graph. It repeats updates as tasks finish or retry. The whole agent workflow has additional scheduling, validation, state-copying, parsing, and tool costs; the O(V + E) bound above belongs to each core graph algorithm, not an entire agent run. The project workbench enforces its small Read → Edit → Check plan separately from computing the topological order.

## Benchmark method

`scripts/bench.mjs` generates deterministic sparse DAGs and times the actual core BFS, DFS, topological sort, and SCC implementations. Graph construction is outside the timed section. The same graph is used for all four algorithms at each size, and independent shape checks guard against timing a broken result. Warm-ups run before repeated measurements. Edge inspection counts accompany timings.

A separate BST comparison searches the same final key in two insertion orders: balanced-by-construction and ascending. This demonstrates the effect of **height**, not a balanced-tree guarantee.

Recorded values are specific to the execution environment. Small timing differences can be dominated by JavaScript compilation, garbage collection, timer resolution, and machine load. A tiny empirical check illustrates behavior; it is not a proof of Big-O.

## Project layout

- `public/core.mjs`: custom data structures and graph algorithms.
- `public/project.html`, `public/project-ui.mjs`, `public/project.css`: default upload workbench and restricted previews.
- `public/project-core.mjs`: bounded project files, tool operations, link checks, and local repair provider.
- `lib/project-agent.mjs`: live model loop for uploaded HTML/CSS.
- `sample-project/`: Campus Coffee HTML and CSS for a repeatable upload demo.
- `public/runtime.mjs`: isolated workspace, tool dispatcher, task rules, verification, and scripted runs.
- `public/`: browser interface, trace presentation, and benchmark results.
- `api/run.js`: bounded live OpenAI tool loop and streaming endpoint.
- `api/config.js`: non-secret live-mode capability information.
- `lib/live-agent.mjs`: Responses API loop, server instructions, and request budgets.
- `tests/`: algorithm, runtime, and API tests.
- `scripts/bench.mjs`: empirical timing script.
- `scripts/standalone.mjs`: builds the portable offline HTML from the shared source.
- `dist/AgentScope_Demo.html`: generated portable classroom copy, after `npm run standalone`.
- `dist/AgentScope_Project.html`: generated portable project workbench, after `npm run standalone`.
- `docs/DEMO_GUIDE.md`: presentation walkthrough and questions.
- `docs/ARCHITECTURE.md`: model/harness distinction, correctness conditions, and limitations.

## Submission and ownership

Replace the team-table placeholders with actual names and truthful contributions. Each member should be able to explain the core operations they present, including the missing-tool and cycle cases. Submit the code, README, and a 5–10 minute slide deck according to the course instructions. The second slide must contain the team contribution table.

## Primary references

- [OpenAI function calling](https://developers.openai.com/api/docs/guides/function-calling): the model requests a tool; the application executes it and sends the result back. This supports the model–harness interaction, not a claim about our chosen graph or BST implementation.
- Course: **Lecture 09 — Binary Search Trees**.
- Course: **Lecture 10 — Elementary Graph Algorithms (I)**.
- Course: **Lecture 11 — Elementary Graph Algorithms (II)**.
- Course: **Lecture 12 — Applications of DFS & Shortest Path Algorithms**.
