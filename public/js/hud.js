import { MAPS } from '/shared/world.js';
import { WEAPONS } from '/shared/weapons.js';

const $ = (s) => document.querySelector(s);
export const hex = (c) => '#' + c.toString(16).padStart(6, '0');
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const plural = (n) => `${n} pop${n === 1 ? '' : 's'}`;
const pick = (a) => a[Math.floor(Math.random() * a.length)];

const VERB = { 0: ['popped', 'splatted', 'deflated'], 1: ['sneezed on', 'blew away'], 2: ['said goodbye to', 'retired'], lava: ['cooked'], hole: ['drained'] };
const ALONE = { lava: 'touched the lava', hole: 'fell down the drain' };

/** A picture tile: what it looks like first, the name second. */
export function tile(src, name, sub) {
  const b = el('button', undefined, 'tile'), im = el('img');
  b.type = 'button'; im.src = src; im.alt = ''; im.draggable = false;
  b.append(im, el('b', name));
  if (sub) b.append(el('small', sub));
  return b;
}
export const mapPic = (id) => `/pics/map-${id}.webp`;

export class Hud {
  constructor(icons, onPick) {
    this.icons = icons;
    this.fire = $('#pad [data-act=fire]');
    this.guns = WEAPONS.map((w, i) => {
      const b = $(`#pad [data-act=gun${i}]`), d = el('div'), im = el('img');
      b.firstChild.src = icons[i]; b.style.setProperty('--c', hex(w.color));
      im.src = icons[i]; im.alt = ''; d.style.setProperty('--c', hex(w.color));
      d.append(el('span', i + 1), im);
      d.addEventListener('pointerdown', (e) => { e.preventDefault(); onPick(i); });
      $('#slots').append(d);
      return { b, d };
    });
    this.kg = 100; this.marks = []; this.floats = []; this.cd = -1;
  }

  /** The gun in your hand. Its name shows for a moment after you switch. */
  weapon(i) {
    const w = WEAPONS[i];
    this.guns.forEach((g, k) => { g.b.classList.toggle('on', k === i); g.d.classList.toggle('on', k === i); });
    this.fire.firstChild.src = this.icons[i];
    this.fire.style.setProperty('--c', hex(w.color));
    $('#wname').textContent = w.name; $('#wname').style.color = hex(w.color); $('#wblurb').textContent = w.blurb;
    const t = $('#arms p');
    t.classList.add('on');
    clearTimeout(this.nameOff); this.nameOff = setTimeout(() => t.classList.remove('on'), 3000);
  }

  /** The fart jetpack's charge: 1 full. A gauge on computers, a fill on the phone's button. */
  jet(f) {
    const v = Math.round(f * 40) / 40;
    if (v === this.jf) return;
    this.jf = v;
    const g = $('#jet'), b = $('#pad [data-act=fart]');
    g.style.setProperty('--f', v); g.classList.toggle('ready', v >= 1);
    b.lastChild.style.transform = `scaleY(${1 - v})`; b.classList.toggle('ready', v >= 1);
  }
  /** f: 1 just fired, 0 ready. Shown as a ring round the crosshair and a fill on the shoot button. */
  cooldown(f) {
    const v = Math.round(f * 40) / 40;
    if (v === this.cd) return;
    this.cd = v;
    $('#cross').style.setProperty('--cd', v);
    this.fire.lastChild.style.transform = `scaleY(${v})`;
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

  status(text, hot) { const j = $('#job'); if (j.textContent !== text) j.textContent = text; j.classList.toggle('hot', hot); }
  /** A big announcement in the middle of the screen. */
  shout(title, text = '', color = 0xff5fa2, secs = 2.2) {
    const s = $('#shout');
    s.children[0].textContent = title; s.children[0].style.color = hex(color); s.children[1].textContent = text;
    s.classList.remove('on'); void s.offsetWidth; s.classList.add('on');
    clearTimeout(this.hush); this.hush = setTimeout(() => s.classList.remove('on'), secs * 1000);
  }
  intro(name, text) { this.shout(name, text, 0xffc933, 4); }

  clock(left, phase) {
    const s = Math.max(0, Math.ceil(left));
    $('#time').textContent = phase === 'lobby' ? '' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    const hot = phase === 'play' && s <= 30;
    $('#clock').classList.toggle('hot', hot);
    return s;
  }

  /** Pops: the top three and you. Everybody, if you ask. */
  board(list, meId, full) {
    const top = Math.max(1, ...list.map((p) => p.val));
    const rows = list.map((p, i) => ({ ...p, i })).filter((p) => full || p.i < 3 || p.id === meId);
    $('#board').classList.toggle('full', full);
    $('#board').replaceChildren(...rows.map((p) => {
      const li = el('li', undefined, (p.id === meId ? 'me ' : '') + (p.alive ? '' : 'out'));
      li.style.setProperty('--c', hex(p.color));
      li.style.setProperty('--w', (p.val / top) * 100 + '%');
      const n = el('span', p.name, 'n');
      if (full) n.append(el('span', `  ${Math.round(p.mass)}kg${p.bot ? ', bot' : `, ${p.ping}ms`}`, 'k'));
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
    const far = e.k === 'shot' && e.d > 110 ? ` from ${e.d}m, all the way round` : '';
    if (!by || by === v) this.say([v, ' ' + (ALONE[e.k] || 'popped')], mine);
    else this.say([by, ` ${pick(VERB[e.k === 'shot' ? e.w : e.k] || ['popped'])} `, v, far], mine);
  }

  hit() { const c = $('#cross'); c.classList.remove('hit'); void c.offsetWidth; c.classList.add('hit'); }
  cross(on, gap) { const c = $('#cross'); c.classList.toggle('on', on); c.style.setProperty('--g', gap.toFixed(1) + 'px'); }
  dead(title, text) { $('#dead').classList.toggle('on', !!title); if (title) { $('#shout').classList.remove('on'); this.tip(''); $('#dead h2').textContent = title; $('#dead p').textContent = text; } }
  warn(v) { $('#warn').style.opacity = v.toFixed(2); }

  /** key: hits on the same thing within a moment (a blast of pellets) add up into one number. */
  float(world, text, color, key, n) {
    const same = key && this.floats.find((f) => f.key === key && f.t < 0.15);
    if (same) { same.n += n; same.e.textContent = `${Math.max(1, Math.round(same.n))}kg`; same.p = world; return; }
    if (this.floats.length > 24) this.floats.shift().e.remove();
    const e = el('b', text);
    e.style.color = color;
    $('#floats').append(e);
    this.floats.push({ e, p: world, t: 0, dx: (Math.random() - 0.5) * 50, text, key, n });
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

  /**
   * Between matches. st: { results, options, list: [{id, pick, ready}], startAt, me, host, who(id) -> player, now }.
   * Pick a map, then Ready; everyone can see where everyone else is. Nothing starts until all are ready.
   */
  lobby(st) {
    const s = $('#results');
    s.hidden = !st;
    if (!st) { this.cards = null; return; }
    const small = document.body.classList.contains('touch'), r = st.results, mine = st.list.find((x) => x.id === st.me);
    const h = el('h2');
    if (r) { h.style.setProperty('--c', hex(r.title.color)); h.append(el('em', r.title.name), ' ' + r.title.text); } else h.textContent = 'Pick a map, then get ready';
    const waiting = st.list.filter((x) => !x.ready).map((x) => st.who(x.id)?.name).filter(Boolean);
    const ask = st.startAt ? 'Everyone is ready. Here we go!' : !mine || mine.pick < 0 ? (small ? 'Tap a map' : 'Pick a map: click one, or press 1, 2 or 3')
      : !mine.ready ? (small ? 'Then press Ready' : 'Then press Ready (or R)') : `Waiting for ${waiting.length > 3 ? waiting.length + ' people' : waiting.join(', ')}`;
    const next = el('div', undefined, 'next');
    this.cards = st.options.map((o, i) => {
      const m = MAPS[o.map], b = tile(mapPic(o.map), m.name, m.text), who = el('span', undefined, 'who');
      if (m.level) b.append(el('em', m.level, 'lvl ' + m.level.toLowerCase()));
      for (const x of st.list) if (x.pick === i) { const q = st.who(x.id); if (q) { const n = el('u', q.name); n.style.background = hex(q.color); who.append(n); } }
      b.append(who);
      b.setAttribute('aria-pressed', mine?.pick === i);
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); this.onVote(i); });
      next.append(b);
      return b;
    });
    const go = el('button', !mine || mine.pick < 0 ? 'Pick a map first' : mine.ready ? 'Not ready' : 'Ready', 'ready' + (mine?.ready ? ' on' : ''));
    go.type = 'button'; go.disabled = !mine || mine.pick < 0;
    go.onclick = () => this.onReady(!mine.ready);
    const parts = [h, el('p', ask, 'ask' + (st.startAt ? ' go' : '')), next, go, this.people(st.list, st, true)];
    if (r) {
      const two = el('div', undefined, 'two'), ol = el('ol'), aw = el('div', undefined, 'aw');
      r.board.slice(0, small ? 5 : 8).forEach((p, i) => {
        const li = el('li');
        li.style.setProperty('--c', hex(p.color));
        li.append(el('span', i + 1), el('span', p.name), el('b', plural(p.score)), el('span', `${Math.round(p.stolen || 0)}kg stolen`));
        ol.append(li);
      });
      for (const a of r.awards.slice(0, small ? 2 : 3)) { const p = el('p'); p.append(el('b', a.title), `${a.name} ${a.text}`); aw.append(p); }
      two.append(ol, aw);
      parts.push(el('h3', 'Last match'), two);
    }
    s.replaceChildren(...parts);
  }
  /** Who is here and, between matches, how far along they are. The host gets a Kick button for everybody else. */
  people(list, st, lobby) {
    const ul = el('ul', undefined, 'people');
    for (const x of list) {
      const q = st.who(x.id);
      if (!q) continue;
      const li = el('li'), n = el('b', q.name + (x.id === st.me ? ' (you)' : ''));
      n.style.color = hex(q.color);
      li.append(n);
      if (x.id === st.host) li.append(el('small', 'host', 'tag'));
      if (lobby) li.append(el('span', x.ready ? 'Ready' : x.pick >= 0 ? `Picked ${MAPS[st.options[x.pick].map].name}` : 'Picking a map', 'state' + (x.ready ? ' on' : x.pick >= 0 ? ' half' : '')));
      if (st.me === st.host && x.id !== st.me) {
        const k = el('button', 'Kick', 'kick');
        k.type = 'button';
        k.onclick = () => { // twice, so a slip of the thumb does not throw your friend out
          if (k.classList.contains('sure')) { this.onKick(x.id); return; }
          k.classList.add('sure'); k.textContent = 'Sure?';
          setTimeout(() => { k.classList.remove('sure'); k.textContent = 'Kick'; }, 3000);
        };
        li.append(k);
      }
      ul.append(li);
    }
    return ul;
  }
}
