// The game server, as a Vercel Function. Everything else on the site is static files.
import http from 'node:http';
import { attach, about } from '../server/rooms.js';

const server = http.createServer((req, res) => {
  if (req.url.includes('about')) { about(new URL(req.url, 'http://x').searchParams.get('room')).then((a) => res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(a))); return; }
  res.writeHead(200, { 'Content-Type': 'text/plain' }).end('BLOBS IN SPACE game server');
});
attach(server);
export default server;
