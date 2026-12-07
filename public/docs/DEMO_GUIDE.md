# AgentScope: an 8-minute demonstration with real files

## The claim to demonstrate

> “Our agent edits an actual HTML/CSS working copy. We can step through the BST, graph traversals, and dependency checks that handle its tools, then inspect the code change and the check result.”

This is a demonstration of **our agent harness**. The local provider uses a narrow repair rule. In Live OpenAI mode, the model chooses tools and proposed file content. The visible trace shows application actions and algorithm state, not private LLM reasoning or the internals of ChatGPT, Claude Code, or Codex.

## Prepare once

- Use the project workbench at `/`. Select **Local rules · no API** and the **Repair stylesheet** preset for a reproducible first run.
- Keep the included `tests/fixtures/portfolio.html` and `tests/fixtures/palette.css` ready for the second upload. The limit is one to six flat files, including an HTML file, totaling at most 10,000 UTF-8 bytes.
- Rehearse **Circular plan (edge case)** and **Missing CSS file**. These are deliberate controlled cases; they do not rely on a model making a particular mistake.
- Run `npm test` and keep its actual result available. Run the tiny BFS timing check or use the measured results in Classroom lab. Do not invent performance numbers.
- For an optional live run, configure the server key and a separate presenter passphrase beforehand. Enter only the passphrase in the app. Rehearse a real request on the deployed revision before describing it as verified.
- Keep `dist/AgentScope_Project.html` available for an offline presentation after regenerating it from the current source. Live mode requires the full server-backed project.

## Controls and their meaning

| Control | What it does |
| --- | --- |
| ▶ Run agent / ▶ Run again | Start a fresh selected run with automatic playback |
| Step | Start paused if ready, or advance one recorded event |
| Back | Display an earlier event without undoing or reexecuting a tool |
| Play / Pause and speed | Control display playback |
| BST / BFS / DFS / Topological / SCC / Code change | Jump to a recorded algorithm stage or edit |
| Timeline | Inspect an event in the recorded history |
| Replay | Revisit the same recorded trace |
| Stop run | Stop a local run or abort the live network request |

A local tool executes one batch and emits actual algorithm snapshots. Its next tool waits until pending trace events have been consumed. The algorithm function itself may already have calculated the batch before playback reaches its final event. In live mode, pausing only pauses the display; the server can continue producing events. Before/After, the displayed code, and downloads follow the visible trace prefix. Moving backward changes the view, not the internal execution history.

## Slide outline

| Slide | Content |
| --- | --- |
| 1 | AgentScope, the broken page, and the task |
| 2 | Team members and actual contributions |
| 3 | Provider proposes → harness validates and executes → checks report evidence |
| 4 | Algorithm-to-tool mapping with one trace screenshot |
| 5 | Demo cue: sample repair and a different uploaded project |
| 6 | Cycle and missing-CSS edge cases |
| 7 | Correctness evidence, Big-O, and one tiny empirical check |
| 8 | What this implementation proves and its limits |

### Required second slide

Replace every placeholder with an actual team member and work they completed. Suggested roles are not evidence of contribution.

| Team member | Actual contribution | Can explain in Q&A |
| --- | --- | --- |
| [Name 1] | [Work actually completed] | [BST and dispatch, if applicable] |
| [Name 2] | [Work actually completed] | [BFS and file graph, if applicable] |
| [Name 3] | [Work actually completed] | [DFS, SCC and topological order, if applicable] |
| [Name 4] | [Work actually completed] | [Tools, verification and tests, if applicable] |
| [Name 5, if applicable] | [Work actually completed] | [UI, trace playback and benchmarks, if applicable] |

## Timed walkthrough

### 0:00–1:00 — Show the problem and identify the provider

Show the plain Campus Coffee page, the two filenames, and the task. Briefly show slides 1 and 2.

> “The HTML asks for `styles.css`, but the uploaded stylesheet is `theme.css`. Our local provider will propose a repair. The tools will use our algorithms, change the working copy, and check its local stylesheet references.”

Say **Local rules · no API** explicitly. Do not present a deterministic rule as an LLM. If using Live OpenAI, say that the model is choosing the calls and replacement content.

### 1:00–2:15 — Step through BST and BFS

Use **Step**, then the recorded stage shortcuts as needed. Show one comparison in the BST and one enqueue/dequeue in BFS.

> “A request names a tool. Our custom BST resolves the registered handler. The path is computed by comparing names and following left or right children.”

> “The workspace graph contains a virtual workspace node, uploaded files, and referenced targets. Inventory edges mean the workspace contains a file. Stylesheet edges come from the HTML. A missing target is visible as missing, not treated as an uploaded file.”

Point to the queue, visited state, parent, and distance. The distances describe this explicit graph; BFS does not decide which CSS file the HTML ought to use. All uploaded filenames are already known from the upload inventory.

### 2:15–3:15 — Validate the plan and inspect its order

Show DFS on Read → Edit → Check, then Kahn topological sorting. Point to the stack or active vertex in DFS and the in-degree table and ready queue in Kahn.

> “An edge A → B means A is a prerequisite of B. DFS checks for a directed cycle. For this valid plan, Kahn repeatedly removes an in-degree-zero task and decreases the in-degree of its dependents.”

Show the resulting order. The harness stores it and gates later actions on completion of earlier approved tasks. Calculating an order does not mean those tools have already succeeded. The relevant file must still be read before an edit, and the edited revision must be checked afterward.

### 3:15–4:00 — Connect the trace to the real change

Advance to the edit event. Show the changed After preview and the always-visible **The patch** panel. Point to the exact `href` change, then to the current-revision check and download button.

> “The local rule selected `theme.css` because there was one missing reference and one available CSS file. The graph algorithms handled discovery and prerequisites. This edit changed the actual in-memory HTML, and the check now resolves its stylesheet references.”

A passing check is evidence about links in this revision. It is not proof of arbitrary task completion, CSS quality, accessibility, or full browser behavior.

### 4:00–4:50 — Use a different uploaded project

Upload the included `tests/fixtures/portfolio.html` and `tests/fixtures/palette.css` together. The page says **Our Algorithm Team** and refers to the absent `missing.css`; `palette.css` supplies its blue design. These filenames and contents differ from Campus Coffee.

Run local repair and use playback shortcuts to reach inspection, the edit, and the check. Point to the uploaded filenames in the graph and the team's heading in the preview.

> “These filenames and contents came from our upload. The same tools read them and repair this reference; the demonstration is not replaying the sample page.”

The eligible local example has exactly one missing stylesheet reference in its entry HTML and one CSS file. An ambiguous workspace should not be described as a generally solvable local task.

### 4:50–6:05 — Reject a circular plan before editing

Select **Circular plan (edge case)**. Show Read → Edit → Check → Read. Step to the DFS back edge, then the SCC diagnosis.

> “This plan requires each task to wait for another task in the same loop. DFS detects the cycle. SCC groups the mutually reachable tasks so we can name the blocked group. The harness rejects the plan, so the edit is not authorized.”

Show the unchanged working copy and absence of an edit. Kahn's ordering stage is used for valid plans; do not claim a full topological order exists for this cycle. A directed graph always has SCCs; a component with several vertices, or a singleton with a self-loop, is cyclic.

If asked why an agent itself repeats actions: its observe–act–check control loop is different from contradictory prerequisites within one proposed plan.

### 6:05–6:40 — Missing CSS without a possible local repair

Select **Missing CSS file**. Show the HTML's missing target and the absence of any available CSS replacement.

> “There is no CSS file for the local rule to choose. The trace explains the missing input; the run ends without an edit or a passing result.”

This is a correct handling of an unsupported local repair, not evidence that a model invented the stylesheet. The live model is also restricted to editing existing uploaded files.

### 6:40–7:30 — Show a small measured complexity check

Open **Complexity & experiment** and select **Measure BFS**, or open the saved benchmark in Classroom lab. Show input size and actual execution time together; explain fluctuations in small measurements. Use the current displayed results rather than memorized timings.

> “The adjacency-list BFS core takes O(V + E) time and O(V) auxiliary state. DFS and Kahn also take O(V + E). Kosaraju's SCC method has that time bound and stores a transpose. BST lookup takes O(h) key comparisons, with O(T) possible in a skewed tree.”

Clarify that the benchmark excludes trace recording, UI playback, and model latency. Recorded snapshots add time and memory; the animation's duration is not the algorithm's runtime. Mention the automated tests and their actual latest result.

### 7:30–8:00 — Leave the evidence visible

Leave the recorded evidence visible, or show a slide with the earlier repair's code change and check result. State the conclusion you can defend:

> “The provider chooses actions; our harness resolves and validates them; tools change the working copy; a check reports what it tested. The visual trace exposes the classical algorithms in that process.”

For a five-minute talk, keep the sample, cycle, and missing-CSS cases; omit the second upload and shorten traversal playback using shortcuts. For a ten-minute talk, add the second upload and a rehearsed live request. The live request can take longer than the script; do not make a successful paid call essential to demonstrating the algorithms.

## Questions the team should answer

| Question | Accurate answer |
| --- | --- |
| Are these the algorithms inside ChatGPT or Claude Code? | These are our chosen harness implementations. We make no claim about those products' private internals. |
| Does each click execute one line of the algorithm? | No. It displays an actual recorded operation snapshot. Local mode waits between tool batches; the algorithm call can compute a full trace batch first. |
| Does Back undo an edit? | It shows earlier recorded state. It does not reverse the tool's internal execution history. |
| Does pausing Live OpenAI stop the model? | No. Pause affects display. Stop run aborts the network request. |
| What chooses the replacement CSS path? | The deterministic eligibility rule locally; the model's proposed content in live mode. BFS only traverses the graph. |
| Why use both DFS and SCC? | DFS detects a back edge; SCC diagnoses the mutually reachable cycle members. |
| Why use a BST? | It is an educational tool registry that exposes class material. It is not self-balancing or asserted to be the best production registry. |
| Does successful topological sorting execute the tasks? | No. It computes a valid order. The harness must still enforce prerequisites and run the tools. |
| What does verification establish? | Local stylesheet references resolve for the current edited revision, with a stylesheet reference in the entry page. It does not verify every prompt requirement. |
| Can it edit any repository or run arbitrary code? | It accepts a small flat HTML/CSS workspace and edits existing files in memory. It has no shell or general code-execution tool. |
| Why are traces more expensive than the textbook bound? | They retain copies of state for replay. S snapshots of size K require O(SK) storage and copying work in addition to the core algorithm. |
| What happens if the model fails? | The app reports the observed error or unfinished result; it does not replace it with a scripted success. |
