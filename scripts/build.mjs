import { access, readFile, mkdir, copyFile } from 'node:fs/promises';
const required = ['public/project.html','public/project.css','public/project-ui.mjs','public/project-core.mjs','public/project-trace.mjs','public/project-benchmark.mjs','public/index.html','public/style.css','public/app.mjs','public/core.mjs','public/runtime.mjs','lib/project-agent.mjs','lib/live-agent.mjs','api/run.js','api/config.js'];
for (const path of required) await access(new URL('../'+path, import.meta.url));
for (const path of ['public/project-ui.mjs','public/project-core.mjs','public/project-trace.mjs','public/project-benchmark.mjs','public/app.mjs','public/core.mjs','public/runtime.mjs']) {
  const text = await readFile(new URL('../'+path, import.meta.url), 'utf8');
  if (/sk-proj-[A-Za-z0-9]{20}/.test(text)) throw new Error('Unexpected credential in client source.');
}
await mkdir(new URL('../public/docs/', import.meta.url), {recursive:true});
for (const file of ['README.md','docs/DEMO_GUIDE.md']) {
  try { await copyFile(new URL('../'+file,import.meta.url),new URL('../public/docs/'+file.split('/').at(-1),import.meta.url)); } catch {}
}
console.log('AgentScope build verified. Static UI in public/; server endpoints in api/.');
