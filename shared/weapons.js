// dmg is kilograms knocked off; pct adds a share of the target's mass, so giants melt too.
// cost is paid out of your own body. Below FREE_MASS every shot is free.
export const FREE_MASS = 70;
export const POP_MASS = 30;
export const START_MASS = 100;

export const WEAPONS = [
  { name: 'SPITTER', blurb: 'Spits. Keeps going.', kind: 'orbit', auto: true, rate: 105, cost: 0.5, dmg: 5.5, pct: 0.006, speed: 72, life: 5.5, count: 1, spread: 0.012, recoil: 0.5, knock: 1.5, size: 0.28, color: 0x7dff5a },
  { name: 'SNEEZE', blurb: 'Point down. Fly.', kind: 'orbit', rate: 820, cost: 4, dmg: 6, pct: 0.004, speed: 66, life: 0.55, count: 11, spread: 0.13, recoil: 19, knock: 3, size: 0.24, color: 0xffe14d },
  { name: 'LONG GOODBYE', blurb: 'Hurts more the further it flies.', kind: 'orbit', rate: 1150, cost: 8, dmg: 26, pct: 0.04, speed: 135, life: 6, count: 1, spread: 0, recoil: 7, knock: 14, size: 0.4, perUnit: 0.3, perMax: 75, color: 0xff3d6e },
  { name: 'BURP CANNON', blurb: 'Explodes. Great for jumping.', kind: 'orbit', rate: 850, cost: 8, dmg: 38, pct: 0.04, speed: 48, life: 6, count: 1, spread: 0, recoil: 5, knock: 30, blast: 8, size: 0.7, color: 0xff8a2b },
  { name: 'BEES', blurb: 'They know where you live.', kind: 'bee', rate: 1400, cost: 9, dmg: 8, pct: 0.008, speed: 27, life: 7, count: 5, spread: 0.45, recoil: 1, knock: 2, size: 0.34, color: 0xffc400 },
  { name: 'POCKET HOLE', blurb: 'Throw a small black hole.', kind: 'lob', rate: 3500, cost: 16, dmg: 32, pct: 0.06, speed: 40, life: 5, count: 1, spread: 0, recoil: 3, knock: 34, blast: 9, size: 0.6, color: 0xa66bff },
  { name: 'IDENTITY THEFT', blurb: 'Hit someone. Swap places.', kind: 'orbit', rate: 1500, cost: 6, dmg: 0, pct: 0, speed: 95, life: 5, count: 1, spread: 0, recoil: 1, knock: 0, size: 0.5, color: 0x35e8ff },
  { name: 'SLURP', blurb: 'Drink them. Costs nothing.', kind: 'beam', auto: true, rate: 100, cost: 0, dmg: 3.2, pct: 0.008, speed: 1, life: 0, count: 0, spread: 0, recoil: 0, knock: 0, size: 0, color: 0xff6bd6 },
  { name: 'BOWLING BALL', blurb: 'Rolls round the planet. Through people.', kind: 'orbit', rate: 1700, cost: 10, dmg: 30, pct: 0.05, speed: 37, life: 9, count: 1, spread: 0, recoil: 6, knock: 30, size: 1.05, pierce: true, color: 0x4d7bff },
  { name: 'WHOOPEE CUSHION', blurb: 'Leave it on the floor. Wait.', kind: 'lob', trap: true, rate: 1300, cost: 6, dmg: 16, pct: 0.05, speed: 30, life: 5, count: 1, spread: 0, recoil: 1, knock: 38, size: 0.5, color: 0xe8485f },
];

// You spawn with one of each: something simple, and something silly.
const SIMPLE = [0, 1, 2, 3], SILLY = [4, 5, 6, 7, 8, 9];
export const randomGuns = () => [SIMPLE, SILLY].map((l) => l[Math.floor(Math.random() * l.length)]);

export const EVENTS = [
  { id: 'lowg', name: 'GRAVITY IS ON BREAK', text: 'Jump. See what happens.' },
  { id: 'rubber', name: 'RUBBER BULLETS', text: 'Everything bounces. Good luck.' },
  { id: 'feast', name: 'SNACK STORM', text: 'Food everywhere. Eat it.' },
  { id: 'opposite', name: 'OPPOSITE DAY', text: 'Small is big. Big is small.' },
  { id: 'ransom', name: "KING'S RANSOM", text: 'Hitting the heaviest player pays triple.' },
  { id: 'mega', name: 'ENDLESS ORBIT', text: 'Bullets fly more than twice as long.' },
  { id: 'zoom', name: 'ZOOMIES', text: 'Everyone is far too fast.' },
  { id: 'slip', name: 'SOMEONE SPILLED SOAP', text: 'Every floor is ice now.' },
  { id: 'burps', name: 'BURP SHOWER', text: 'Look up. Move.' },
];

export const HATS = ['none', 'cone', 'propeller', 'chef', 'horns', 'tophat', 'duck', 'cactus'];
export const COLORS = [0xff5a5f, 0xffa62b, 0xffe14d, 0x6ee05a, 0x2fd6b5, 0x3fa7ff, 0x8b6bff, 0xff6bd6, 0xf4f1ea, 0xb07a4f];
