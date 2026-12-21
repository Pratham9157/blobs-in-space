// Thumbs: left half of the screen is a floating joystick, right half looks around.
// Every button on the right also looks around when you drag from it, so you can shoot and aim with one thumb.
const $ = (s) => document.querySelector(s);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const stick = { x: 0, z: 0 };
/** When the right thumb last moved the view. While it rests, the game may help with the camera. */
export const thumb = { at: -9, walked: false };
// some Android phones claim they can hover, so ask about the pointer instead
const is = (q) => matchMedia(q).matches;
const check = () => is('(pointer: coarse)') || (navigator.maxTouchPoints > 0 && !is('(any-pointer: fine)'));
export const touch = { on: check(), flick: false };

const apply = () => document.body.classList.toggle('touch', touch.on);
apply();
// hybrids: follow whatever the player last used
addEventListener('pointerdown', (e) => {
  const t = e.pointerType === 'touch';
  if (t !== touch.on) { touch.on = t; apply(); }
}, true);

const buzz = (ms) => { try { navigator.vibrate?.(ms); } catch { /* not allowed */ } };
export const haptic = (ms) => { if (touch.on) buzz(ms); };

/** Fullscreen, sideways, and keep the screen awake, wherever the phone allows it. */
export async function immersive() {
  if (!touch.on) return;
  const el = document.documentElement;
  try { if (!document.fullscreenElement) await (el.requestFullscreen?.({ navigationUI: 'hide' }) ?? el.webkitRequestFullscreen?.()); } catch { /* iPhone */ }
  try { await screen.orientation?.lock?.('landscape'); } catch { /* iPhone */ }
  try { await navigator.wakeLock?.request('screen'); } catch { /* needs https */ }
}

// ---- where the buttons sit: each one can be dragged somewhere else, and that is remembered on this device ----
const KEY = 'chonk.layout';
const readLayout = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
let layout = readLayout();
const padK = () => +getComputedStyle($('#pad')).getPropertyValue('--k') || 1;
/** Put every button where the player left it (offsets from its usual place, in screen pixels). */
export function placeButtons() {
  const k = padK();
  for (const b of document.querySelectorAll('#pad button')) {
    const o = layout[b.dataset.act];
    b.style.translate = o ? `${o[0] / k}px ${o[1] / k}px` : '';
  }
}
const saveLayout = () => { try { localStorage.setItem(KEY, JSON.stringify(layout)); } catch { /* private mode */ } };
export const arrange = {
  on: false,
  start() { this.on = true; document.body.classList.add('arrange'); },
  stop() { this.on = false; document.body.classList.remove('arrange'); saveLayout(); },
  reset() { layout = {}; placeButtons(); saveLayout(); },
};

/** act: { look(dx, dy), press(name), release(name), pause() } */
export function initTouch(act) {
  const layer = $('#touch'), base = $('#stick'), knob = $('#stick i');
  const held = new Map(); // pointerId -> { kind, x, y }
  const R = 52;
  let cx = 0, cy = 0;

  const resetStick = () => { stick.x = stick.z = 0; base.classList.remove('on'); base.style.left = base.style.top = ''; knob.style.transform = ''; };
  const moveStick = (x, y) => {
    let dx = x - cx, dy = y - cy;
    const l = Math.hypot(dx, dy);
    if (l > R) { // the base follows a thumb that wanders off
      cx += (dx / l) * (l - R); cy += (dy / l) * (l - R);
      dx = (dx / l) * R; dy = (dy / l) * R;
      base.style.left = cx + 'px'; base.style.top = cy + 'px';
    }
    knob.style.transform = `translate(${dx}px,${dy}px)`;
    const k = Math.hypot(dx, dy) / R;
    if (k < 0.16) { stick.x = stick.z = 0; return; }
    const full = Math.min(1, (k - 0.16) / 0.5) / k;
    thumb.walked = true;
    stick.x = (dx / R) * full; stick.z = (-dy / R) * full;
  };

  layer.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    if (e.target.closest?.('[data-act=pause]')) return; // waits for the whole tap, or the same tap presses what appears underneath
    e.preventDefault();
    try { layer.setPointerCapture(e.pointerId); } catch { /* already gone */ }
    let b = e.target.closest?.('[data-act]');
    if (arrange.on) { // moving buttons, not playing
      if (b && b.closest('#pad')) { const o = layout[b.dataset.act] || [0, 0]; held.set(e.pointerId, { kind: 'move', b, x: e.clientX, y: e.clientY, o: o.slice() }); b.classList.add('down'); }
      return;
    }
    if (!b) { // near misses count: thumbs are wide
      let best = 26;
      for (const x of layer.querySelectorAll('#pad button')) {
        const r = x.getBoundingClientRect(), d = Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) - r.width / 2;
        if (d < best) { best = d; b = x; }
      }
    }
    const name = b?.dataset.act;
    const h = { kind: name || 'look', b, x: e.clientX, y: e.clientY };
    if (!name && e.clientX < innerWidth * 0.45 && ![...held.values()].some((q) => q.kind === 'stick')) {
      h.kind = 'stick';
      cx = Math.max(R + 8, e.clientX); cy = Math.min(innerHeight - R - 8, Math.max(R + 8, e.clientY));
      base.style.left = cx + 'px'; base.style.top = cy + 'px';
      base.classList.add('on');
      moveStick(e.clientX, e.clientY);
    }
    held.set(e.pointerId, h);
    if (name) { b.classList.add('down'); buzz(8); act.press(name); }
  });
  $('#touch [data-act=pause]').addEventListener('click', () => act.pause());
  layer.addEventListener('pointermove', (e) => {
    const h = held.get(e.pointerId);
    if (!h) return;
    if (h.kind === 'stick') return moveStick(e.clientX, e.clientY);
    if (h.kind === 'move') { // keep the whole button on the screen
      const r = h.b.getBoundingClientRect(), cur = layout[h.b.dataset.act] || [0, 0];
      const homeX = r.left - cur[0], homeY = r.top - cur[1];
      const x = clamp(h.o[0] + e.clientX - h.x, -homeX, innerWidth - r.width - homeX), y = clamp(h.o[1] + e.clientY - h.y, -homeY, innerHeight - r.height - homeY);
      layout[h.b.dataset.act] = [Math.round(x), Math.round(y)];
      placeButtons();
      return;
    }
    const dx = e.clientX - h.x, dy = e.clientY - h.y;
    h.x = e.clientX; h.y = e.clientY;
    const fast = touch.flick ? 1 + Math.min(0.6, Math.hypot(dx, dy) / 60) : 1; // the same swipe always turns the same amount, unless you want flicks to go further
    if (Math.abs(dx) + Math.abs(dy) > 1) thumb.at = performance.now() / 1000;
    act.look(dx * fast, dy * fast, h.kind); // dragging from the shoot button can have its own speed
  });
  const end = (e) => {
    const h = held.get(e.pointerId);
    if (!h) return;
    held.delete(e.pointerId);
    if (h.kind === 'stick') resetStick();
    else if (h.kind === 'move') { h.b.classList.remove('down'); saveLayout(); } // kept even if Done is never pressed
    else if (h.b) { h.b.classList.remove('down'); act.release(h.kind); }
  };
  layer.addEventListener('pointerup', end);
  layer.addEventListener('pointercancel', end);
  layer.addEventListener('lostpointercapture', end);

  // stop the browser from zooming, selecting and bouncing mid-fight
  for (const t of ['gesturestart', 'dblclick', 'selectstart'])
    document.addEventListener(t, (e) => { if (touch.on && !/INPUT|SELECT/.test(e.target.tagName)) e.preventDefault(); }, { passive: false });
  return () => { for (const h of held.values()) if (h.b && h.kind !== 'move') { h.b.classList.remove('down'); act.release(h.kind); } held.clear(); resetStick(); };
}
