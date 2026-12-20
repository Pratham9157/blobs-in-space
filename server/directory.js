// Which copy of the game server holds which room.
//
// Vercel runs several copies of the function and sends each new connection to whichever it likes, so
// two friends with the same link can land in two copies, each with its own empty room of that name.
// The fix: the copy that runs a room writes "room X is here" in Vercel's shared Runtime Cache and keeps
// it fresh. A connection that reaches any other copy is told to dial again until it gets the right one.
// Run locally there is only one copy, and none of this happens.
import { readFileSync, writeFileSync } from 'node:fs';

const FRESH = 30; // seconds: a claim older than this belongs to a copy that has gone
const BEAT = 10; // how often a copy renews its claims
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** For testing several local copies: a JSON file stands in for the shared cache (BLOBS_DIR_FILE=path). */
function fileCache(path) {
  const all = () => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return {}; } };
  return {
    get: async (k) => all()[k] ?? null,
    set: async (k, v) => { const a = all(); a[k] = v; writeFileSync(path, JSON.stringify(a)); },
    delete: async (k) => { const a = all(); delete a[k]; writeFileSync(path, JSON.stringify(a)); },
  };
}

export class Directory {
  constructor(inst, on) {
    this.inst = inst;
    const file = process.env.BLOBS_DIR_FILE;
    this.on = on || !!file;
    this.owned = new Set();
    this.onLost = null; // (name) => void: another copy has the room, so send its people over there
    this.file = file ? fileCache(file) : null;
    this.live = null; // Vercel hands the shared cache to each request; the newest one is kept for the renewals
    this.timer = null;
    this.errors = 0; this.lastError = '';
  }
  /** Call while handling a request: picks up Vercel's shared cache from the request's context. */
  capture() {
    const c = globalThis[Symbol.for('@vercel/request-context')]?.get?.()?.cache;
    if (c) this.live = c;
    return !!c;
  }
  get cache() { return this.file || this.live; }
  /** True when the cache really is shared. Without it every copy only sees itself. */
  get shared() { return !!this.cache; }
  key(name) { return 'blobs-rooms$' + name; }

  async read(name) {
    try {
      if (!this.cache) return null;
      const v = await this.cache.get(this.key(name));
      return v && typeof v === 'object' && typeof v.inst === 'string' && Date.now() - v.at < FRESH * 1000 ? v : null;
    } catch (e) { this.errors++; this.lastError = String(e?.message || e); return null; }
  }
  async write(name) {
    if (!this.cache) return;
    try { await this.cache.set(this.key(name), { inst: this.inst, at: Date.now() }, { ttl: FRESH * 2, name: 'room' }); } catch (e) { this.errors++; this.lastError = String(e?.message || e); } // the cache is down: carry on alone
  }

  /** Should this copy serve the room? `here`: it is already running here with people in it. */
  async mine(name, here) {
    if (!this.on) return true;
    const v = await this.read(name);
    if (v && v.inst === this.inst) { this.keep(name); return true; }
    if (v) { if (here) this.lose(name); return false; }
    if (here) { await this.write(name); this.keep(name); return true; }
    // nobody has it: claim it, then make sure nobody else claimed it in the same moment (the last write wins)
    await this.write(name);
    await sleep(150);
    const w = await this.read(name);
    if (w && w.inst !== this.inst) return false;
    this.keep(name);
    return true;
  }

  keep(name) {
    this.owned.add(name);
    this.timer ??= setInterval(() => this.beat(), BEAT * 1000);
  }
  async beat() {
    for (const name of [...this.owned]) {
      const v = await this.read(name);
      if (v && v.inst !== this.inst) this.lose(name);
      else await this.write(name);
    }
    if (!this.owned.size) { clearInterval(this.timer); this.timer = null; }
  }
  lose(name) {
    this.owned.delete(name);
    this.onLost?.(name);
  }
  /** The room emptied out here: let the next person start it wherever they land. */
  async release(name) {
    if (!this.on || !this.owned.delete(name)) return;
    const v = await this.read(name);
    if (v && v.inst === this.inst) try { await this.cache.delete(this.key(name)); } catch { /* it will expire */ }
  }
}
