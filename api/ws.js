// The game server, as a Vercel Function. Everything else on the site is static files.
import http from 'node:http';
import { attach } from '../server/rooms.js';

const server = http.createServer((req, res) => res.writeHead(200, { 'Content-Type': 'text/plain' }).end('BLOBS IN SPACE game server'));
attach(server);
export default server;
