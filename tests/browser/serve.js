import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const publicDir = new URL('../../public/', import.meta.url);
const contentTypes = { html: 'text/html; charset=utf-8', js: 'text/javascript', png: 'image/png' };

createServer(async ({ url }, response) => {
  const path = url === '/' ? '/index.html' : url;
  const asset = /^\/(?:generated\/)?[\w-]+\.(html|js|png)$/.exec(path);
  if (asset) {
    try {
      const body = await readFile(new URL(path.slice(1), publicDir));
      response.writeHead(200, { 'Content-Type': contentTypes[asset[1]] }).end(body);
      return;
    } catch (error) {
      if (error.code !== 'ENOENT') {
        response.writeHead(500).end();
        return;
      }
    }
  }
  response.writeHead(404).end();
}).listen(8788, '127.0.0.1');
