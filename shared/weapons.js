// Three guns, and everybody carries all three. Which one is right depends on how far away they are,
// so the choice is yours to get right or wrong, never luck.
// dmg: kilograms a hit knocks off (the shooter keeps half). pct adds a share of the target's weight, so giants melt too.
// near/far/low: damage is full until `near` metres of flight, then fades to `low` of it by `far`.
// That keeps the trick shot round the planet possible, but it is a poke, not a way to win by spraying.
// straight: flies in a line and never bends round the planet.
export const POP_MASS = 30;
export const START_MASS = 100;

export const WEAPONS = [
  { name: 'GLOB', blurb: 'Curves round the planet. Weaker the further it goes', rate: 380, dmg: 17, pct: 0.03, speed: 80, life: 2.4, count: 1, spread: 0, near: 25, far: 90, low: 0.25, recoil: 0.6, knock: 4, size: 0.32, color: 0x7dff5a },
  { name: 'SNEEZE', blurb: 'Six pellets. Brutal up close, useless far away', rate: 850, dmg: 8, pct: 0.012, speed: 75, life: 0.42, count: 6, spread: 0.075, near: 9, far: 28, low: 0.35, recoil: 2.2, knock: 2.2, size: 0.2, color: 0x6fd7ff, straight: true },
  { name: 'LONG GOODBYE', blurb: 'Slow to fire, straight and hard. Miss and you wait', rate: 1150, dmg: 30, pct: 0.04, speed: 230, life: 1.1, count: 1, spread: 0, near: 999, far: 1000, low: 1, recoil: 1.6, knock: 7, size: 0.22, color: 0xffd23f, straight: true },
];
export const GLOB = WEAPONS[0];
export const KEEP = 0.5; // share of the damage the shooter takes for themselves
/** Seconds after switching before the new gun will fire, so swapping cannot skip a reload. */
export const SWITCH = 0.25;
/** Seconds after spawning when nobody can hurt you, and you cannot shoot either. */
export const SPAWN_SAFE = 1.25;

/** What a hit is worth after the bullet has flown this far. */
export function damage(w, flown, mass) {
  const k = flown <= w.near ? 1 : flown >= w.far ? w.low : 1 - ((flown - w.near) / (w.far - w.near)) * (1 - w.low);
  return (w.dmg + w.pct * mass) * k;
}

export const HATS = ['none', 'cone', 'propeller', 'chef', 'horns', 'tophat', 'duck', 'cactus'];
export const COLORS = [0xff5a5f, 0xffa62b, 0xffe14d, 0x6ee05a, 0x2fd6b5, 0x3fa7ff, 0x8b6bff, 0xff6bd6, 0xf4f1ea, 0xb07a4f];
