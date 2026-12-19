// 本機開發：提供 public/ 靜態檔（照 vercel.json 的轉址）
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname } from 'node:path';
const ROOT = new URL('../public/', import.meta.url).pathname;
const PORT = +process.argv[2] || 8620;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.hex': 'text/plain', '.txt': 'text/plain; charset=utf-8', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.task': 'application/octet-stream' };
const rewrite = p => {
  if (/^\/(chunks|static|libraries)\//.test(p)) return '/editor' + p;
  if (p === '/extension-worker.js') return '/editor/extension-worker.js';
  if (/^\/[0-9a-f]{32}\.hex$/.test(p)) return '/editor' + p;
  if (p === '/') return '/index.html';
  return p;
};
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const f = join(ROOT, decodeURIComponent(rewrite(u.pathname)));
  try { const s = await stat(f); if (!s.isFile()) throw 0; res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' }); res.end(await readFile(f)); }
  catch { res.writeHead(404); res.end('not found'); }
}).listen(PORT, () => console.log('dev on', PORT));
