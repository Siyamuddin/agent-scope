# AgentScope deployment

Production target: https://agentscope-algorithms.vercel.app/

Vercel project: https://vercel.com/siyamuddin177-gmailcoms-projects/agentscope-algorithms

Server configuration: https://vercel.com/siyamuddin177-gmailcoms-projects/agentscope-algorithms/settings/environment-variables

## Updated source to deploy

The updated source serves the HTML/CSS project workbench at `/`. **Classroom lab** links to the earlier checkout visualization. Uploads are limited to one to six flat HTML/CSS files, including an HTML file, with a combined UTF-8 size of at most 10,000 bytes. Local mode performs a deterministic stylesheet-link repair; live mode uses the server's OpenAI tools. A passing project check verifies local stylesheet references for the current revision, not arbitrary prompt fulfillment.

Deploy the complete source directory with `package.json`, `vercel.json`, `public/`, `api/`, and `lib/`. The generated `dist/AgentScope_Project.html` and `dist/AgentScope_Demo.html` are portable offline demonstrations; uploading either HTML file alone does not provide the live server. Build with `npm run build`, and regenerate portable files with `npm run standalone` after source changes.

The historical results below apply to the earlier classroom deployment. They do not establish that this updated workbench, its current test suite, or a paid model request has been verified in production.

## Earlier classroom deployment verification — 6 December 2026

The Vercel dashboard reported the production deployment as ready. The production page loaded the interface and executed the actual harness scenarios in the browser:

- Successful fix: revision 1, all five shipping cases passed, three tasks completed.
- Circular dependency: blocked workflow, revision 0, no tests or edit performed.
- Missing tool: `patch_rule` rejected by the registry, revision 0.
- Fail → repair → pass: the $50 case first returned $4.99 instead of $0; the repaired revision 2 then passed all five cases.
- Browser benchmark: ran BFS, DFS, topological sorting and SCC with tracing disabled on 100, 500, 1,000 and 5,000 vertices.
- API configuration: the production application reached its server and reported that live credentials were not configured.

The local automated suite passed 39 tests, including real HTTP transport with a mocked provider. The standalone bundle's four scenario traces were checked against the source runtime.

## Live server setup

The earlier verification did not include a real paid model run. Rehearse the updated project agent with actual server credentials before presenting it as a live-model demonstration.

In the Vercel environment-variable settings, add these values for Production:

- `OPENAI_API_KEY`: your OpenAI API key, saved as a secret.
- `AGENTSCOPE_DEMO_TOKEN`: a separate private presenter passphrase. Do not reuse the OpenAI key.
- `OPENAI_MODEL`: optional; the application default is documented in README.md.

Redeploy so the new server process receives the values. In the project workbench, select **Live OpenAI** and enter only the presenter passphrase. The classroom lab uses its **Live connection** dialog for the same server credentials.

An available model and sufficient provider account access are still required. Provider failures are shown explicitly; the application does not substitute a scripted success.

## Updating the deployment

The initial deployment was uploaded with Vercel Drop. There is no external Git repository attached. Keep the source ZIP or create your own repository before making future changes. Build configuration and server endpoints are included in the source.

This source includes the added project workbench and server tool loop. After deploying an update, check the root page, one uploaded project, the code download, and the classroom link. Record actual test and live-run outcomes separately from the historical record above.
