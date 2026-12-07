/**
 * Make one portable classroom demo from the same source modules as the website.
 * No bundler dependency, algorithm fork, network import, or API key is required.
 * This deliberately supports only the named imports/exports this project uses;
 * a new module syntax must be handled explicitly instead of silently misbuilt.
 */
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { Script } from 'node:vm';

const projectFile = path => new URL('../' + path, import.meta.url);
const read = path => readFile(projectFile(path), 'utf8');

function wrapModule(source, variable, dependencies = {}) {
  const names = [];
  let code = source.replace(/^import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"];?[ \t]*$/gm, (_line, imports, from) => {
    if (!dependencies[from]) throw new Error(`Unrecognized dependency in ${variable}: ${from}`);
    // ESM aliases become equivalent object destructuring aliases.
    return `const {${imports.replace(/\s+as\s+/g, ': ')}} = ${dependencies[from]};`;
  });
  code = code.replace(/^export\s+((?:async\s+)?(?:class|function|const|let|var))\s+([A-Za-z_$][\w$]*)/gm, (_line, declaration, name) => {
    names.push(name);
    return `${declaration} ${name}`;
  });
  if (/^(?:import|export)\s/m.test(code)) throw new Error(`Unsupported module syntax in ${variable}`);
  return `const ${variable} = (() => {\n'use strict';\n${code}\nreturn { ${names.join(', ')} };\n})();\n`;
}

const [core, runtime, app, css, favicon, benchmarkText, readme, guide, sourceHtml] = await Promise.all([
  read('public/core.mjs'), read('public/runtime.mjs'), read('public/app.mjs'),
  read('public/style.css'), read('public/favicon.svg'), read('public/benchmarks.json'),
  read('README.md'), read('docs/DEMO_GUIDE.md'), read('public/index.html'),
]);

if (!app.includes('globalThis.AGENTSCOPE_OFFLINE') || !app.includes('globalThis.AGENTSCOPE_OFFLINE_BENCHMARKS')) {
  throw new Error('The browser app must support the standalone offline and benchmark hooks.');
}
const benchmarks = JSON.parse(benchmarkText);
const bundle = `/* Generated from the checked-in AgentScope modules. Rebuild; do not edit. */\n` +
  `globalThis.AGENTSCOPE_OFFLINE = true;\n` +
  `globalThis.AGENTSCOPE_OFFLINE_BENCHMARKS = ${JSON.stringify(benchmarks)};\n` +
  wrapModule(core, 'AgentScopeCore') +
  wrapModule(runtime, 'AgentScopeRuntime', { './core.mjs': 'AgentScopeCore' }) +
  wrapModule(app, 'AgentScopeUI', { './core.mjs': 'AgentScopeCore', './runtime.mjs': 'AgentScopeRuntime' });

// Catch a malformed conversion before writing a file that fails in the browser.
new Script(bundle, { filename: 'AgentScope_Demo.inline.js' });

let html = sourceHtml.replace(/<a\b[^>]*href="\/project\.html"[^>]*>[\s\S]*?<\/a>/, '');
const stylesheet = /<link\b[^>]*href="\/style\.css"[^>]*>/;
const entrypoint = /<script\b[^>]*src="\/app\.mjs"[^>]*><\/script>/;
if (!stylesheet.test(html) || !entrypoint.test(html)) throw new Error('Expected website entry assets were not found.');
html = html.replace(stylesheet, () => `<style>\n${css.replace(/<\/style/gi, '<\\/style')}\n</style>`)
  .replace(entrypoint, '')
  .replace('<title>AgentScope · Inside an AI agent</title>', '<title>AgentScope · Offline classroom demo</title>');

const faviconData = 'data:image/svg+xml;base64,' + Buffer.from(favicon).toString('base64');
html = html.replaceAll('"/favicon.svg"', '"' + faviconData + '"');

const documents = { 'README.md': readme, 'DEMO_GUIDE.md': guide };
html = html.replace(/<a\b([^>]*?)href="\/docs\/([^\"]+)"([^>]*)>/g, (_tag, before, filename, after) => {
  if (typeof documents[filename] !== 'string') throw new Error('Unknown embedded document: ' + filename);
  const attributes = (before + after).replace(/\s+(?:target|rel)="[^"]*"/g, '');
  const data = 'data:text/markdown;charset=utf-8;base64,' + Buffer.from(documents[filename]).toString('base64');
  return `<a${attributes} href="${data}" download="AgentScope_${filename}">`;
});

const inlineBundle = bundle.replace(/<\/script/gi, '<\\/script');
// Use a callback so currency text and other literal '$' sequences in source
// are not interpreted as String.replace replacement tokens such as '$$'.
html = html.replace('</body>', () => `<script>\n${inlineBundle}\n</script>\n</body>`);
if (/(?:src|href)="\/(?!\/)/.test(html)) throw new Error('An external asset path remains in the standalone HTML.');
if (/<script\b[^>]*\bsrc=/.test(html) || /<link\b[^>]*\brel="stylesheet"/.test(html)) {
  throw new Error('The standalone HTML still needs an external script or stylesheet.');
}

await mkdir(projectFile('dist/'), { recursive: true });
await writeFile(projectFile('dist/AgentScope_Demo.html'), html);
console.log(`Created dist/AgentScope_Demo.html (${Buffer.byteLength(html).toLocaleString()} bytes). Open directly in a browser; live OpenAI mode is disabled.`);

const [projectCore, projectTrace, projectBenchmark, projectUI, projectCSS, projectHTML]=await Promise.all(['project-core.mjs','project-trace.mjs','project-benchmark.mjs','project-ui.mjs','project.css','project.html'].map(f=>read('public/'+f)));
const projectBundle='globalThis.AGENTSCOPE_OFFLINE=true;\n'+
  wrapModule(core,'AgentScopeCore')+
  wrapModule(projectCore,'AgentScopeProject',{ './core.mjs':'AgentScopeCore' })+
  wrapModule(projectTrace,'AgentScopeTrace')+
  wrapModule(projectBenchmark,'AgentScopeBenchmark',{ './core.mjs':'AgentScopeCore' })+
  wrapModule(projectUI,'AgentScopeProjectUI',{ './project-core.mjs':'AgentScopeProject', './project-trace.mjs':'AgentScopeTrace', './project-benchmark.mjs':'AgentScopeBenchmark' });
new Script(projectBundle,{filename:'AgentScope_Project.inline.js'});
const portableMarkup=projectHTML
  .replace(/<link\b[^>]*href="\/project\.css"[^>]*>/,()=>'<style>'+projectCSS.replace(/<\/style/gi,'<\\/style')+'</style>')
  .replace(/<script\b[^>]*src="\/project-ui\.mjs"[^>]*><\/script>/,'')
  .replace(/<a\b[^>]*href="\/index\.html#stage"[^>]*>[\s\S]*?<\/a>/,'')
  .replaceAll('href="/"','href="#"');
// Validate the document markup before adding JavaScript: the embedded sample
// intentionally contains a stylesheet link as source text, not a page asset.
if (/(?:src|href)="\/(?!\/)/.test(portableMarkup)) throw new Error('An external asset path remains in the standalone project HTML.');
if (/<script\b[^>]*\bsrc=/.test(portableMarkup) || /<link\b[^>]*\brel="stylesheet"/.test(portableMarkup)) throw new Error('The standalone project HTML still needs an external script or stylesheet.');
const portableProject=portableMarkup.replace('</body>',()=>'<script>'+projectBundle.replace(/<\/script/gi,'<\\/script')+'</script></body>');
await writeFile(projectFile('dist/AgentScope_Project.html'),portableProject);
console.log('Created dist/AgentScope_Project.html (offline file agent).');
