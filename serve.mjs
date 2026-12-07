import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 4173);
const types = { html: 'text/html', css: 'text/css', mjs: 'text/javascript' };
const sources = /^\/(editor|design|rules|search|run|packet)\/[a-z-]+\.mjs$/;

const server = createServer(async (req, res) => {
  const path = (req.url || '').split('?')[0];
  const name = path === '/' ? '/index.html' : path;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  if (name !== '/index.html' && name !== '/style.css' && !sources.test(name)) {
    res.writeHead(404).end();
    return;
  }
  try {
    const bytes = await readFile(fileURLToPath(new URL('.' + name, import.meta.url)));
    const type = types[name.split('.').at(-1)];
    res.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : bytes);
  } catch (error) {
    res.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
  }
});
server.listen(port, host, () => {
  console.log('JoineryPlan at http://' + host + ':' + server.address().port);
});
