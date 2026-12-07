# AgentScope: upload a real static project

The default home page (`/`) is a bounded HTML/CSS coding agent. Use **Load sample** to demonstrate Campus Coffee, or **Upload HTML + CSS** to upload one small, flat project (one to six files, at least one HTML file, and at most 10,000 UTF-8 bytes total). The built-in sample can also be imported manually from `sample-project/`.

**Classroom sequence:** show the plain website and start a local run. Step through a BST comparison, a BFS dequeue, a DFS visit, and a Kahn in-degree update in the algorithm inspector. Then advance to the actual file edit and current-revision check. The **After** preview changes with the displayed edit. Inspect the always-visible **The patch** panel, then download the edited file. The original stays untouched. The browser preview does not run scripts, load remote assets or submit forms. The agent does not run a shell or edit your disk.

| Algorithm | Role in this agent harness | State to point at |
| --- | --- | --- |
| BST | Resolve a requested tool to its registered handler | Current comparison and search path |
| BFS | Traverse workspace inventory and extracted stylesheet references | Queue, visited vertices, distances and parents |
| DFS | Check task dependencies for a directed cycle | Active stack, vertex colors and back edge |
| Kahn topological sort | Produce the accepted order used to gate Read → Edit → Check execution | In-degrees, ready queue and output order |
| SCC | Diagnose the tasks mutually dependent in a rejected plan | Components and the transposed graph pass |

The workspace graph distinguishes inventory edges from HTML stylesheet references. Missing referenced files appear as missing targets. The graph algorithms organize discovery and task execution; the local repair rule or live model chooses the edit.

**Playback:** the inspector uses state snapshots emitted by the real algorithm functions, not a separate hand-drawn simulation. An algorithm call can compute several snapshots at once. Local mode waits for pending trace playback before advancing to the next tool. Back revisits history without undoing actions. In live mode, pause stops display playback only; the server can continue. Stop run aborts the live request.

**Four useful cases:** use **Repair stylesheet** for Campus Coffee; upload the included `tests/fixtures/portfolio.html` and `tests/fixtures/palette.css`; select **Circular plan (edge case)** to show DFS/SCC rejecting the Read → Edit → Check → Read plan before an edit; and select **Missing CSS file** to show a missing target with no available replacement. The full 5–10 minute script is in `docs/DEMO_GUIDE.md`.

**Offline:** open `dist/AgentScope_Project.html` in Chrome. The deterministic local agent can fix one broken stylesheet link when exactly one local CSS file is available. It runs the same actual file tools, without contacting a model.

**Live:** run `npm start` or deploy the full source, including its server endpoints; the standalone HTML is offline only. Configure `OPENAI_API_KEY` and a separate `AGENTSCOPE_DEMO_TOKEN` as server-only secrets (`OPENAI_MODEL` is optional). Then select **Live OpenAI** at the site, enter only your presenter passphrase, describe the task, and run. OpenAI chooses the tools based on real observations. Only use files you are allowed to share with OpenAI. The visible check proves local stylesheet links resolve for the current edited revision, not that all arbitrary requests are satisfied. A real paid run needs a key, model access, and a rehearsal.

**Checks:** run `npm test`. Tests include a different uploaded project, a rejected dependency cycle, and a live-provider loop with mocked OpenAI responses. Original checkout scenarios and complete algorithm benchmarks remain in **Classroom lab**.

**What to claim:** these are our harness's classical algorithms, not the hidden implementation or private reasoning of a commercial LLM. In local mode a deterministic rule selects the patch; in live mode OpenAI proposes tools and file content. Trace recording and playback add memory and time beyond bare algorithm Big-O. Use trace-disabled timings for the empirical check. Rehearse the deployed revision before claiming a live deployment or paid model run has been verified.
