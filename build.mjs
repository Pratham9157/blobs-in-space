// Gathers everything a browser needs into dist/ for static hosting: node build.mjs
import fs from 'node:fs';
import path from 'node:path';
const out = 'dist';
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync('public', out, { recursive: true });
fs.cpSync('shared', `${out}/shared`, { recursive: true });
fs.mkdirSync(`${out}/qr`, { recursive: true });
fs.copyFileSync('node_modules/qrcode-generator/dist/qrcode.mjs', `${out}/qr/qrcode.mjs`);

// only the parts of three.js the game really imports
const root = 'node_modules/three', done = new Set();
const take = (file) => {
  if (done.has(file)) return;
  done.add(file);
  const to = `${out}/three/${file}`, src = fs.readFileSync(`${root}/${file}`, 'utf8');
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, src);
  for (const [, from] of src.matchAll(/(?:from|import)\s*['"](\.[^'"]+)['"]/g)) take(path.posix.join(path.posix.dirname(file), from));
};
take('build/three.module.js');
for (const f of fs.readdirSync('public/js')) for (const [, m] of fs.readFileSync(`public/js/${f}`, 'utf8').matchAll(/'three\/addons\/([^']+)'/g)) take(`examples/jsm/${m}`);
const size = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(`${d}/${e.name}`) : fs.statSync(`${d}/${e.name}`).size), 0);
console.log(`dist/ is ready: ${(size(out) / 1e6).toFixed(1)}MB, ${done.size} three.js files`);
