// Serves the SPA test page on 127.0.0.1 (every path returns index.html).
// Usage: node test/page/serve.mjs [port]   (default 5180)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), 'index.html');
const port = Number(process.argv[2] || 5180);
http
  .createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(fs.readFileSync(file));
  })
  .listen(port, '127.0.0.1', () => console.log('test page on http://127.0.0.1:' + port));
