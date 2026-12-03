import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.yaml': 'text/yaml; charset=utf-8',
};

function plain(res, status, text) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(text);
}

export function createStatic(root) {
  const base = path.resolve(root);
  return async function serve(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return plain(res, 405, 'Method Not Allowed');
    let rel;
    try {
      rel = decodeURIComponent(pathname);
    } catch {
      return plain(res, 400, 'Bad Request');
    }
    if (rel.includes('\0')) return plain(res, 400, 'Bad Request');
    if (rel.endsWith('/')) rel += 'index.html';
    const abs = path.resolve(base, `.${rel}`);
    if (abs !== base && !abs.startsWith(base + path.sep)) return plain(res, 403, 'Forbidden');
    let stat;
    try {
      stat = await fs.promises.stat(abs);
    } catch {
      return plain(res, 404, 'Not Found');
    }
    if (!stat.isFile()) return plain(res, 404, 'Not Found');
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(abs).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-cache',
    });
    if (req.method === 'HEAD') return res.end();
    return pipeline(fs.createReadStream(abs), res).catch(() => {});
  };
}
