# BLOBS IN SPACE

**Play: https://blobsinspace.vercel.app**

A multiplayer shooter for 1 to 20 blobs, in the browser, on phones and computers. Nothing to install.

![Blobs in Space](public/pics/share.png)

**Three guns, the same three for everyone.** No pickups, no random events, no luck. Switch any time; picking the right one for the distance is part of the skill.

| Gun | Good for |
|---|---|
| **Glob** | All-rounder. Aim level and it follows the ground round the planet, but it fades with distance: a hit from the far side only does a quarter. |
| **Sneeze** | Six pellets. Pops someone in two blasts up close, barely tickles past 25 m. |
| **Long Goodbye** | Straight, fast and hard at any range: three hits pop. Slow to reload, so a miss costs you. |

**Weight is your health.** Every hit steals weight from the other blob and you keep half of it. Under 30 kg you pop. Getting big is a trade: more to lose before you pop, but you are easier to hit.

**Most pops in 4 minutes wins.** Weight stolen breaks a tie.

**Fart jetpack.** Too far to fight? A fart pushes you about ten metres the way you're looking, a little up off the ground. It recharges in 6 seconds, up to 10 when you're huge, and everyone hears it. You can't fart mid-flight from a launch pad.

**A fresh spawn is safe for a moment.** For 1.25 seconds after you appear nobody can hurt you, and you can't shoot either (the reload ring counts it down).

## Play with friends

Press **Invite friends** in the menu. It makes a private room and a link to send. A private room has only you and your friends: no bots, unless the host adds some in Settings. Without a link you land in the public room, where bots make sure there is always someone to shoot. Bots are beatable on purpose: they react late, and they miss a lot more when you strafe and jump.

On a phone, hold it sideways. On an iPhone, use Share, then Add to Home Screen, to lose the browser bars.

## Between matches

Nobody plays until everybody is ready. Before each match (and after one) everyone picks a map, then presses **Ready**. The screen shows each person's state: picking a map, which map they picked, or ready. You need a pick before you can be ready, and you can press **Not ready** to take it back. When everyone is ready the match starts two seconds later, on the most picked map. A tie goes to the host's pick.

The host can also end a match early (**End match** in the pause menu) and **Kick** someone (tap twice). A kicked player can't come back into that room. If you reload the page you get your own seat back, with your score, and you're still the host if you were.

## Maps

One for each kind of evening:

- **The Meadow** (easy): one big, gentle planet. Nowhere to fall and nothing to trip over, so it's all about the shooting.
- **Breakfast** (medium): toast, a fried egg with a bouncy yolk, a sausage and slippery pancakes, linked by launch pads.
- **The Drain** (hard): six odd planets around a black hole: ice, lava, a bouncy jelly, a donut and a cube. Don't fall in.

## Controls

| Phone | | Computer |
|---|---|---|
| Left thumb | Walk | WASD |
| Right thumb | Look | Mouse |
| The big button | Shoot | Click |
| The small guns | Switch gun | 1, 2, 3, Q or wheel |
| Jump | Jump, and again in the air | Space |
| 💨 | Fart jetpack | Shift or right click |
| Tap a map, then Ready | Between matches | 1, 2, 3, then R |
| Tap the scores | Everyone's score | Tab |

Stand on a launch pad and jump to fly to the next planet. Walking over one does nothing, so a fight never sends you flying by accident.

**The host decides about bots and aim help for phones** (on at first). The first person in a room is the host. Changes wait for the next game. If the host leaves, the next person takes over.

**Make the controls yours** in the pause menu, under Settings:
- **Look speed**: one for phones, one for the mouse. On phones, aiming by dragging from the shoot button is faster still (**Aim speed on the shoot button**, 1.6× at first). A swipe always turns the same amount, unless you switch on **Fast swipes turn further**.
- **Move buttons**: drag any button where your thumb wants it. **Button size** and **Button see-through** change how big and how solid they are. Each phone remembers its own layout.
- **Screen shake** is off unless you want it.

## Run it yourself

```
npm install
npm start
```

Open http://localhost:3000. Your own copy has no time limit.

- **Friends on your Wi-Fi or hotspot:** they scan the code on the menu. If Windows asks, allow Node through the firewall.
- **Friends anywhere else:** keep the game running and run `npm run share` in a second terminal. It prints a temporary public link ending in `trycloudflare.com`. Open that link yourself too, so that Invite friends shares the right address. The link stops working when you close it.

To put it on Vercel, run `vercel --prod`. `build.mjs` gathers the static files and `api/ws.js` runs the game server as a function. Vercel closes every connection after five minutes, so the game quietly moves each player to a new one before that happens. Vercel runs several copies of the function and picks one at random for each connection, so the copy running a room notes it in Vercel's Runtime Cache, and anyone who reaches a different copy dials again until they find it (`server/directory.js`). The claim also carries the room's saved state. If its copy can't be reached for a dozen tries, the copy people do reach takes the room over, and everyone keeps their seats. `/api/ws?about&room=NAME` shows which copy answered, whether the cache is shared, and which copy holds that room. Any Node host that supports WebSockets also works with `npm start`.

## Tinkering

- `shared/weapons.js`: every gun's numbers, and how damage fades with distance
- `shared/world.js`: the maps. Add one to `MAPS` and to `MAP_IDS` in `server/room.js` to offer it between matches
- `server/bots.js`: how the bots choose, move and aim
- `shared/physics.js`: movement and bullet bending
- `server/room.js`: hits, weight, pops, rounds

`npm test` checks the physics on every map. `node test/match.mjs 8 all` fast-forwards bot matches on every map and reports stuck or lonely bots. `node test/chaos.mjs` has people join, leave, ready up, get kicked and misbehave. `node test/load.mjs ws://localhost:3000 19` fills a running server with fake players (join them at `?room=load`).

Player positions are trusted from each browser, which keeps movement instant but means a determined cheater could cheat. It is built for friends.
