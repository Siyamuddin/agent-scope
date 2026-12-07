/**
 * Make one portable workbench file from the same source modules as the website.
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

const core = await read('public/core.mjs');
await mkdir(projectFile('dist/'), { recursive: true });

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
  .replace(/[ \t]*<script\b[^>]*src="\/project-ui\.mjs"[^>]*><\/script>/,'')
  .replaceAll('href="/"','href="#"');
// Validate the document markup before adding JavaScript: the embedded sample
// intentionally contains a stylesheet link as source text, not a page asset.
if (/(?:src|href)="\/(?!\/)/.test(portableMarkup)) throw new Error('An external asset path remains in the standalone project HTML.');
if (/<script\b[^>]*\bsrc=/.test(portableMarkup) || /<link\b[^>]*\brel="stylesheet"/.test(portableMarkup)) throw new Error('The standalone project HTML still needs an external script or stylesheet.');
const portableProject=portableMarkup.replace('</body>',()=>'<script>'+projectBundle.replace(/<\/script/gi,'<\\/script')+'</script></body>');
await writeFile(projectFile('dist/AgentScope_Project.html'),portableProject);
console.log('Created dist/AgentScope_Project.html (offline file agent).');
