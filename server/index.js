import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import dgram from 'node:dgram';
import { fileURLToPath } from 'node:url';
import { attach } from './rooms.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3000;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.mjs': 'text/javascript; charset=utf-8', '.webmanifest': 'application/manifest+json' };
const MOUNTS = [
  ['/shared/', path.join(ROOT, 'shared')],
  ['/three/', path.join(ROOT, 'node_modules', 'three')],
  ['/qr/', path.join(ROOT, 'node_modules', 'qrcode-generator', 'dist')],
  ['/', path.join(ROOT, 'public')],
];

// Addresses phones on the same network can use. The one the OS routes through comes first.
const lanIps = () => new Promise((done) => {
  const all = Object.entries(os.networkInterfaces())
    .filter(([n]) => !/vethernet|virtualbox|vmware|wsl|loopback/i.test(n))
    .flatMap(([, a]) => a).filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => a.address);
  const s = dgram.createSocket('udp4');
  const finish = (best) => { try { s.close(); } catch { /* closed */ } done([...new Set([...(all.includes(best) ? [best] : []), ...all])]); };
  s.on('error', () => finish());
  s.connect(53, '192.0.2.1', () => finish(s.address().address)); // UDP connect sends nothing, it only picks a route
});

const server = http.createServer(async (req, res) => {
  let url;
  try { url = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
  if (url === '/net.json') {
    const body = JSON.stringify({ port: PORT, ips: await lanIps() });
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(body);
    return;
  }
  if (url === '/') url = '/index.html';
  const [prefix, dir] = MOUNTS.find(([p]) => url.startsWith(p));
  const file = path.resolve(dir, url.slice(prefix.length));
  if (!file.startsWith(dir + path.sep) || !MIME[path.extname(file)]) { res.writeHead(404).end('Not found'); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404).end('Not found'); return; }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)], 'Content-Length': st.size,
      'Cache-Control': prefix === '/three/' ? 'public, max-age=86400' : 'no-cache',
    });
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
});

attach(server);

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`Port ${PORT} is busy. Close the other copy, or pick another port with the PORT variable.`);
  else console.error(e);
  process.exit(1);
});
server.listen(PORT, async () => {
  const lan = await lanIps();
  console.log('\n  BLOBS IN SPACE is running\n');
  console.log(`  You:           http://localhost:${PORT}`);
  for (const ip of lan) console.log(`  Same Wi-Fi:    http://${ip}:${PORT}`);
  console.log(`  Phones:        open http://localhost:${PORT} here and scan the code`);
  console.log('  Far away:      run "npm run share" in a second terminal and send the https link\n');
});
