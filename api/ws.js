// The game server, as a Vercel Function. Everything else on the site is static files.
import http from 'node:http';
import { attach, about } from '../server/rooms.js';

const server = http.createServer((req, res) => {
  if (req.url.includes('about')) return res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(about()));
  res.writeHead(200, { 'Content-Type': 'text/plain' }).end('BLOBS IN SPACE game server');
});
attach(server);
export default server;
