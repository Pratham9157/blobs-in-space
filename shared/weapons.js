// One gun for everybody, so a fight is decided by aim and movement, never by what you happened to pick up.
// dmg: kilograms a hit knocks off the target (the shooter keeps half). pct adds a share of the target's weight, so giants melt too.
export const POP_MASS = 30;
export const START_MASS = 100;

export const WEAPONS = [
  { name: 'GLOB', rate: 380, dmg: 18, pct: 0.03, keep: 0.5, speed: 80, life: 2.4, spread: 0, recoil: 0.6, knock: 4, size: 0.32, color: 0x7dff5a },
];
export const GLOB = WEAPONS[0];

export const HATS = ['none', 'cone', 'propeller', 'chef', 'horns', 'tophat', 'duck', 'cactus'];
export const COLORS = [0xff5a5f, 0xffa62b, 0xffe14d, 0x6ee05a, 0x2fd6b5, 0x3fa7ff, 0x8b6bff, 0xff6bd6, 0xf4f1ea, 0xb07a4f];
