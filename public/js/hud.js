import { WEAPONS, EVENTS } from '/shared/weapons.js';
import { MODES, TEAMS } from '/shared/modes.js';
import { MAPS } from '/shared/world.js';

const $ = (s) => document.querySelector(s);
export const hex = (c) => '#' + c.toString(16).padStart(6, '0');
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const plural = (n) => `${n} pop${n === 1 ? '' : 's'}`;
const pick = (a) => a[Math.floor(Math.random() * a.length)];

const VERB = {
  0: ['spat on', 'moistened'], 1: ['sneezed on', 'blew away'], 2: ['said goodbye to', 'retired'], 3: ['burped on', 'disassembled'],
  4: ['introduced bees to', 'released the bees on'], 5: ['folded up', 'compacted'], 6: ['robbed'], 7: ['drank', 'slurped up'],
  8: ['bowled over', 'got a strike on'], 9: ['embarrassed', 'out-farted'], bomb: ['handed a bomb to'],
  squish: ['flattened', 'steamrolled'], slam: ['sat on', 'belly flopped'], lava: ['cooked'], hole: ['drained'],
};
const ALONE = { sky: 'was hit by a falling burp', bomb: 'was holding the bomb', lava: 'touched the lava', hole: 'fell down the drain', shot: 'shot themselves', slam: 'imploded', squish: 'imploded' };

/** A picture tile: what it looks like first, the name second. */
export function tile(src, name, sub) {
  const b = el('button', undefined, 'tile'), im = el('img');
  b.type = 'button'; im.src = src; im.alt = ''; im.draggable = false;
  b.append(im, el('b', name));
  if (sub) b.append(el('small', sub));
  return b;
}
export const mapPic = (id) => `/pics/map-${id}.webp`, modePic = (id) => `/pics/mode-${id}.webp`;

export class Hud {
  constructor(icons, onPick) {
    this.icons = icons;
    this.slots = [0, 1].map((k) => {
      const d = el('div'), im = el('img'), cd = el('u');
      im.alt = '';
      d.append(el('span', k + 1), im, cd);
      d.addEventListener('pointerdown', (e) => { e.preventDefault(); onPick(k); });
      $('#slots').append(d);
      return { d, im, cd };
    });
    this.fire = $('#pad [data-act=fire]'); this.swap = $('#pad [data-act=swap]'); this.trade = $('#touch [data-act=grab]');
    this.kg = 100; this.marks = []; this.floats = [];
  }

  /** guns: the one or two you carry. slot: the one in your hand. */
  weapon(guns, slot) {
    const w = WEAPONS[guns[slot]], other = guns[1 - slot];
    this.slots.forEach((s, k) => {
      s.d.hidden = guns[k] === undefined;
      if (s.d.hidden) return;
      s.im.src = this.icons[guns[k]];
      s.d.style.setProperty('--c', hex(WEAPONS[guns[k]].color));
      s.d.classList.toggle('on', k === slot);
    });
    this.fire.firstChild.src = this.icons[guns[slot]];
    this.fire.style.setProperty('--c', hex(w.color));
    this.swap.hidden = other === undefined;
    if (other !== undefined) this.swap.firstChild.src = this.icons[other];
    $('#wname').textContent = w.name;
    $('#wname').style.color = hex(w.color);
    $('#wblurb').textContent = w.blurb;
    const t = $('#arms p');
    t.classList.add('on');
    clearTimeout(this.nameOff); this.nameOff = setTimeout(() => t.classList.remove('on'), 3500);
  }
  cooldowns(f, slot) {
    this.slots.forEach((s, k) => { s.cd.style.transform = `scaleY(${f(k).toFixed(2)})`; });
    this.fire.lastChild.style.transform = `scaleY(${f(slot).toFixed(2)})`;
  }
  /** The gun lying at your feet, or null. */
  offer(w) {
    if (w === this.offered) return;
    this.offered = w;
    this.trade.hidden = w === null;
    $('#trade').classList.toggle('on', w !== null);
    if (w === null) return;
    this.trade.firstChild.src = this.icons[w];
    $('#trade b').textContent = WEAPONS[w].name; $('#trade b').style.color = hex(WEAPONS[w].color);
  }
  tip(text) { const t = $('#tip'); if (text) t.textContent = text; t.classList.toggle('on', !!text); }

  mass(m, dt) {
    const was = this.kg;
    this.kg += (m - this.kg) * Math.min(1, dt * 10);
    if (Math.abs(m - this.kg) < 0.3) this.kg = m;
    $('#kg').textContent = Math.round(this.kg);
    const d = this.kg - was;
    $('#scale').classList.toggle('up', d > 0.15);
    $('#scale').classList.toggle('down', d < -0.15);
  }

  mode(id) { this.m = id; $('#teams').hidden = !MODES[id].teams; }
  teams(t) { if (t) t.forEach((n, i) => { const b = $('#teams').children[i], s = `${TEAMS[i].name} ${Math.round(n)}`; if (b.textContent !== s) b.textContent = s; b.style.color = hex(TEAMS[i].color); }); }
  status(text, hot) { const j = $('#job'); if (j.textContent !== text) j.textContent = text; j.classList.toggle('hot', hot); }
  /** A big announcement in the middle of the screen. */
  shout(title, text = '', color = 0xff5fa2, secs = 2.2) {
    const s = $('#shout');
    s.children[0].textContent = title; s.children[0].style.color = hex(color); s.children[1].textContent = text;
    s.classList.remove('on'); void s.offsetWidth; s.classList.add('on');
    clearTimeout(this.hush); this.hush = setTimeout(() => s.classList.remove('on'), secs * 1000);
  }
  intro(mode, extra) { this.shout(mode.name, `${mode.how} ${extra}`, 0xffc933, 4); }

  clock(left, phase, mode) {
    const s = Math.max(0, Math.ceil(left));
    $('#time').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    const hot = phase === 'play' && s <= (mode === 'chonk' ? 30 : 10);
    $('#clock').classList.toggle('hot', hot);
    return s;
  }

  /** The top three and you. Everybody, if you ask. */
  board(list, meId, full, mode) {
    const kg = mode === 'chonk', top = Math.max(kg ? 150 : 1, ...list.map((p) => p.val));
    const rows = list.map((p, i) => ({ ...p, i })).filter((p) => full || p.i < 3 || p.id === meId);
    $('#board').classList.toggle('full', full);
    $('#board').replaceChildren(...rows.map((p) => {
      const li = el('li', undefined, (p.id === meId ? 'me ' : '') + (p.alive ? '' : 'out'));
      li.style.setProperty('--c', hex(p.color));
      li.style.setProperty('--w', (p.val / top) * 100 + '%');
      const n = el('span', p.name, 'n');
      if (full) n.append(el('span', `  ${plural(p.kills)}${p.bot ? ', bot' : `, ${p.ping}ms`}`, 'k'));
      li.append(el('span', p.i + 1), n, el('span', Math.round(p.val), 'm'));
      return li;
    }));
  }

  say(parts, mine) {
    const p = el('p', undefined, mine ? 'mine' : '');
    for (const x of parts) {
      if (typeof x === 'string') p.append(x);
      else { const b = el('b', x.name); if (!mine) b.style.color = hex(x.color); p.append(b); }
    }
    const f = $('#feed');
    f.append(p);
    while (f.children.length > 3) f.firstChild.remove();
    setTimeout(() => p.classList.add('old'), 4500);
    setTimeout(() => p.remove(), 5200);
  }
  pop(v, by, e, meId) {
    const mine = v.id === meId || (by && by.id === meId);
    if (!mine && (v.bot || !by || by.bot)) return; // bots falling out with bots is not news
    const far = e.d > 110 ? ` from ${e.d}m of orbit` : '';
    if (!by || by === v) this.say([v, ' ' + (ALONE[e.k] || 'popped') + (e.k === 'shot' && e.d > 60 ? ' in the back, all the way round' : '')], mine);
    else this.say([by, ` ${pick(VERB[e.k === 'shot' || e.k === 'slurp' ? e.w : e.k] || ['popped'])} `, v, far], mine);
  }

  event(id) {
    const e = EVENTS.find((x) => x.id === id), b = $('#event');
    b.classList.toggle('on', !!e);
    b.classList.add('new'); // the explanation folds away, the name stays
    clearTimeout(this.fold); this.fold = setTimeout(() => b.classList.remove('new'), 4500);
    if (e) { b.children[0].textContent = e.name; b.children[1].textContent = e.text; }
  }

  hit() { const c = $('#cross'); c.classList.remove('hit'); void c.offsetWidth; c.classList.add('hit'); }
  cross(on, gap) { const c = $('#cross'); c.classList.toggle('on', on); c.style.setProperty('--g', gap.toFixed(1) + 'px'); }
  dead(title, text) { $('#dead').classList.toggle('on', !!title); if (title) { $('#shout').classList.remove('on'); this.tip(''); $('#dead h2').textContent = title; $('#dead p').textContent = text; } }
  warn(v) { $('#warn').style.opacity = v.toFixed(2); }

  float(world, text, color) {
    if (this.floats.length > 24) this.floats.shift().e.remove();
    const e = el('b', text);
    e.style.color = color;
    $('#floats').append(e);
    this.floats.push({ e, p: world, t: 0, dx: (Math.random() - 0.5) * 50, text });
  }
  /** proj(p) -> {x, y, front} in pixels */
  updateFloats(dt, proj) {
    this.floats = this.floats.filter((f) => {
      f.t += dt;
      if (f.t > 0.9) { f.e.remove(); return false; }
      const s = proj(f.p);
      f.e.style.opacity = s.front ? 1 - Math.max(0, f.t - 0.5) / 0.4 : 0;
      f.e.style.transform = `translate(${s.x + f.dx * f.t}px,${s.y - 70 * Math.sqrt(f.t)}px) translate(-50%,-50%)`;
      return true;
    });
  }
  markers(list) {
    while (this.marks.length < list.length) { const d = el('div'); $('#marks').append(d); this.marks.push(d); }
    this.marks.forEach((d, i) => {
      const m = list[i];
      d.style.display = m ? '' : 'none';
      if (!m) return;
      d.className = m.king ? 'king' : m.obj ? 'obj' : '';
      d.style.background = hex(m.color);
      d.dataset.d = m.king || m.obj ? m.name : '';
      d.style.transform = `translate(${m.x}px,${m.y}px)${m.king ? ' rotate(0)' : ''}`;
      d.style.opacity = m.king || m.obj ? 1 : Math.max(0.35, 1 - m.d / 160);
    });
  }

  results(r) {
    const s = $('#results');
    s.hidden = !r;
    if (!r) return;
    const h = el('h2');
    h.style.setProperty('--c', hex(r.title.color));
    h.append(el('em', r.title.name), ' ' + r.title.text);
    const two = el('div', undefined, 'two'), ol = el('ol'), aw = el('div', undefined, 'aw');
    const small = document.body.classList.contains('touch'), kg = this.m === 'chonk';
    r.board.slice(0, small ? 5 : 8).forEach((p, i) => {
      const li = el('li');
      li.style.setProperty('--c', hex(p.color));
      li.append(el('span', i + 1), el('span', p.name), el('b', !kg ? p.score : p.score ? p.score + 'kg' : 'popped'), el('span', plural(p.kills)));
      ol.append(li);
    });
    for (const a of r.awards.slice(0, small ? 2 : 3)) { const p = el('p'); p.append(el('b', a.title), `${a.name} ${a.text}`); aw.append(p); }
    two.append(ol, aw);
    const next = el('div', undefined, 'next');
    this.cards = r.options.map((o, i) => {
      const b = tile(mapPic(o.map), MODES[o.mode].name, MAPS[o.map].name), im = el('img', undefined, 'what');
      im.src = modePic(o.mode); im.alt = '';
      b.append(im, el('i', ''));
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); this.onVote(i); });
      next.append(b);
      return b;
    });
    s.replaceChildren(h, el('p', small ? 'What next? Tap one' : 'What next? Press 1, 2 or 3', 'ask'), next, two);
  }
  voted(i) { this.cards?.forEach((c, k) => c.setAttribute('aria-pressed', k === i)); }
  tally(n) { this.cards?.forEach((c, i) => { c.lastChild.textContent = n[i] ? '●'.repeat(Math.min(n[i], 10)) : ''; }); }
}
