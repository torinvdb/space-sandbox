// A small local web server for the studio and the viewers. It serves the viewer's
// own files, the baked planets under one output folder, and the studio's API.
// Nothing leaves the machine.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROLES } from './creature.ts';
import { handleStudio } from './studio.ts';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
};

function inside(root: string, path: string): string | null {
  const full = resolve(root, '.' + sep + normalize(path));
  return full === root || full.startsWith(root + sep) ? full : null;
}

export function startViewer(
  outRoot: string,
  port: number,
  host = '127.0.0.1',
  onFrame?: (buf: Uint8Array) => void,
): Promise<{ server: Server; port: number }> {
  const viewerRoot = resolve(fileURLToPath(new URL('../viewer', import.meta.url)));
  const dataRoot = resolve(outRoot);
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let path = decodeURIComponent(url.pathname);
    if (onFrame && req.method === 'POST' && path === '/__frame') {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const buf = Buffer.concat(chunks);
        onFrame(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
        res.writeHead(200);
        res.end('ok');
      });
      return;
    }
    if (await handleStudio(req, res, path, dataRoot)) return;
    if (path === '/api/planets') {
      // Single planets are out/<id>. Worlds of a star system are out/<system>/worlds/<body>.
      const ids: string[] = [];
      for (const d of existsSync(dataRoot) ? readdirSync(dataRoot).sort() : []) {
        if (existsSync(join(dataRoot, d, 'manifest.json'))) ids.push(d);
        const worlds = join(dataRoot, d, 'worlds');
        if (existsSync(join(dataRoot, d, 'system.json')) && existsSync(worlds)) {
          for (const w of readdirSync(worlds).sort()) if (existsSync(join(worlds, w, 'manifest.json'))) ids.push(`${d}/worlds/${w}`);
        }
      }
      res.writeHead(200, { 'content-type': TYPES['.json'] });
      res.end(JSON.stringify(ids));
      return;
    }
    if (path === '/api/systems') {
      const ids = existsSync(dataRoot) ? readdirSync(dataRoot).filter((d) => existsSync(join(dataRoot, d, 'system.json'))).sort() : [];
      res.writeHead(200, { 'content-type': TYPES['.json'] });
      res.end(JSON.stringify(ids));
      return;
    }
    if (path === '/api/creatures') {
      // The creatures placed on a planet, by the role they play there.
      const root = inside(dataRoot, join(url.searchParams.get('planet') ?? '', 'creatures')), placed: Record<string, unknown> = {};
      if (root) for (const role of ROLES) if (existsSync(join(root, `${role}.json`))) placed[role] = JSON.parse(readFileSync(join(root, `${role}.json`), 'utf8'));
      res.writeHead(200, { 'content-type': TYPES['.json'] });
      res.end(JSON.stringify(placed));
      return;
    }
    if (path === '/api/regions') {
      const planet = url.searchParams.get('planet') ?? '';
      const root = inside(dataRoot, join(planet, 'regions'));
      const names = root && existsSync(root) ? readdirSync(root).filter((d) => existsSync(join(root, d, 'region.json'))).sort() : [];
      res.writeHead(200, { 'content-type': TYPES['.json'] });
      res.end(JSON.stringify(names));
      return;
    }
    let file: string | null;
    if (path.startsWith('/data/')) file = inside(dataRoot, path.slice('/data/'.length));
    else { if (path === '/') path = '/studio.html'; file = inside(viewerRoot, path.slice(1)); }
    if (!file || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(readFileSync(file));
  });
  return new Promise((done, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const address = server.address();
      done({ server, port: typeof address === 'object' && address ? address.port : port });
    });
  });
}
