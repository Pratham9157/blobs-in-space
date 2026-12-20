// Which copy of the game server holds which room.
//
// Vercel runs several copies of the function and sends each new connection to whichever it likes, so
// two friends with the same link can land in two copies, each with its own empty room of that name.
// The fix: the copy that runs a room writes "room X is here" in Vercel's shared Runtime Cache and keeps
// it fresh. A connection that reaches any other copy is told to dial again until it gets the right one.
// Run locally there is only one copy, and none of this happens.
import { readFileSync, writeFileSync } from 'node:fs';

const FRESH = 30; // seconds: a claim older than this belongs to a copy that has gone
const BEAT = 10; // how often a copy renews its claims (and saves its rooms)
const STEAL = 12; // redials before a copy takes over a room whose own copy nobody can reach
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
    this.epochs = new Map(); // room -> the number of our claim; a takeover counts one higher
    this.stateOf = null; // (name) => the room's saved state, written with every renewal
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

  /** The claim on a room, fresh or not (a stale one still carries the room's last saved state). */
  async get(name) {
    try {
      if (!this.cache) return null;
      const v = await this.cache.get(this.key(name));
      return v && typeof v === 'object' && typeof v.inst === 'string' && Number.isFinite(v.at) ? v : null;
    } catch (e) { this.errors++; this.lastError = String(e?.message || e); return null; }
  }
  fresh(v) { return !!v && Date.now() - v.at < FRESH * 1000; }
  async read(name) { const v = await this.get(name); return this.fresh(v) ? v : null; }
  async write(name) {
    if (!this.cache) return;
    const v = { inst: this.inst, at: Date.now(), epoch: this.epochs.get(name) ?? 1, state: this.stateOf?.(name) ?? null };
    try { await this.cache.set(this.key(name), v, { ttl: FRESH * 2, name: 'room' }); } catch (e) { this.errors++; this.lastError = String(e?.message || e); } // the cache is down: carry on alone
  }
  /** A claim beats ours if it is newer, or as new and from a copy that sorts first. */
  beats(v, name) { const e = this.epochs.get(name) ?? 0; return v.inst !== this.inst && ((v.epoch ?? 0) > e || ((v.epoch ?? 0) === e && v.inst < this.inst)); }

  /**
   * Should this copy serve the room? `here`: it is already running here with people in it.
   * `hops`: how many times this browser has already been sent elsewhere. Vercel sometimes stops sending
   * new connections to a copy, and then nobody could ever reach its rooms, so after STEAL tries the copy
   * they did reach takes the room over, with its saved state. Returns { ok, state }.
   */
  async mine(name, here, hops = 0) {
    if (!this.on) return { ok: true };
    const v = await this.get(name);
    if (this.fresh(v) && v.inst === this.inst) { this.keep(name); return { ok: true }; }
    if (this.fresh(v) && hops < STEAL) { if (here) this.lose(name); return { ok: false }; }
    // free, abandoned, or its copy cannot be reached: take it over
    this.epochs.set(name, (v?.epoch ?? 0) + 1);
    await this.write(name);
    await sleep(150);
    const w = await this.get(name);
    if (w && this.beats(w, name)) return { ok: false };
    this.keep(name);
    return { ok: true, state: here ? null : v?.state ?? null, took: this.fresh(v) };
  }

  keep(name) {
    this.owned.add(name);
    if (!this.epochs.has(name)) this.epochs.set(name, 1);
    this.timer ??= setInterval(() => this.beat(), BEAT * 1000);
  }
  async beat() {
    for (const name of [...this.owned]) {
      const v = await this.get(name);
      if (v && this.fresh(v) && this.beats(v, name)) this.lose(name);
      else await this.write(name);
    }
    if (!this.owned.size) { clearInterval(this.timer); this.timer = null; }
  }
  lose(name) {
    this.owned.delete(name);
    this.epochs.delete(name);
    this.onLost?.(name);
  }
  /** The room emptied out here: let the next person start it wherever they land. */
  async release(name) {
    if (!this.on || !this.owned.delete(name)) return;
    const v = await this.get(name);
    this.epochs.delete(name);
    if (v && v.inst === this.inst) try { await this.cache.delete(this.key(name)); } catch { /* it will expire */ }
  }
}
