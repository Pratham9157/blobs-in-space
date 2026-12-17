// The games you can play. Server rules live in server/rules.js; this is what both sides need to know.
export const TEAMS = [{ name: 'JAM', color: 0xff3f62 }, { name: 'MINT', color: 0x2be3ad }];
export const MOULD = 0x8fd14f;

// goal: one line under the clock. how: shown big when the round starts.
export const MODES = {
  chonk: { name: 'CHONK', len: 300, goal: 'Heaviest at zero wins', how: 'Hit people to steal their weight.', unit: 'kg' },
  feed: { name: 'FEEDING TIME', len: 240, teams: true, goal: 'Feed your Big Mouth', how: 'Get fat, then stand in your own Big Mouth.', unit: 'kg fed' },
  ball: { name: 'MEATBALL', len: 240, teams: true, goal: 'Meatball goes in your own Big Mouth', how: 'Shoot or shove the meatball into your own Big Mouth.', unit: 'goals' },
  bomb: { name: 'HOT POTATO', len: 180, goal: 'Do not be holding it', how: 'Got the bomb? Touch somebody.', unit: 'points' },
  duck: { name: 'GOLDEN DUCK', len: 180, goal: 'Hold the duck the longest', how: 'Grab the duck. Run away.', unit: 'seconds' },
  mould: { name: 'THE MOULD', len: 240, goal: 'Do not get touched', how: 'Green blobs are contagious. Do not get touched.', unit: 'points' },
  guns: { name: 'GUN LOTTERY', len: 180, goal: 'Most pops wins', how: 'Everyone has the same gun. Pop people.', unit: 'pops' },
};

/** Are these two on the same side right now? */
export const mates = (mode, a, b) => a !== b && (MODES[mode].teams ? a.team === b.team : mode === 'mould' && !!a.mould === !!b.mould);

/** How fast this player moves, given the state of the game. */
export const speedOf = (mode, st, p) =>
  (mode === 'bomb' && st.bomb && st.bomb.by === p.id ? 1.25 : 1) * (mode === 'mould' && p.mould ? 1.2 : 1) * (mode === 'duck' && st.duck && st.duck.by === p.id ? 0.92 : 1);

/** The only gun this player may use, or -1 for any. */
export const onlyGun = (mode, st, p) => (mode === 'mould' && p.mould ? 7 : mode === 'guns' && st.gun ? st.gun.w : -1);
