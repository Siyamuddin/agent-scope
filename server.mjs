import http from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=path.resolve(fileURLToPath(new URL('./public/',import.meta.url)));
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.md':'text/plain; charset=utf-8','.zip':'application/zip'};
const server=http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cache-Control','no-store');
    if(url.pathname==='/api/run'||url.pathname==='/api/config'){
      const {default:handler}=await import('./api/'+url.pathname.split('/').at(-1)+'.js');
      res.status=(n)=>{res.statusCode=n;return res;};
      res.json=(obj)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(obj));};
      return await handler(req,res);
    }
    if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405);return res.end();}
    const file=path.resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/project.html':url.pathname));
    if(file!==root&&!file.startsWith(root+path.sep)){res.writeHead(403);return res.end();}
    const st=await stat(file);if(!st.isFile()){res.writeHead(404);return res.end('Not found');}
    res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');
    res.end(req.method==='HEAD'?undefined:await readFile(file));
  }catch(error){res.statusCode=error.code==='ENOENT'?404:500;res.end(error.code==='ENOENT'?'Not found':'Request failed');}
});
const port=Number(process.env.PORT||3000);
server.listen(port,'127.0.0.1',()=>console.log(`AgentScope: http://localhost:${port}`));
