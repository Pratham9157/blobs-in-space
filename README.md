# BLOBS IN SPACE

**Play: https://blobsinspace.vercel.app**

A multiplayer shooter for 1 to 20 blobs, in the browser, on phones and computers. Nothing to install.

![Blobs in Space](public/pics/share.png)

**Your mass is everything.** It is your health, your size, your score, and what your guns fire. Hit people to steal theirs.

**Level shots orbit the planet.** Miss someone and the bullet comes back round. Possibly into you.

**You carry two random guns.** Pop somebody and their gun lands on the floor. Trade one of yours for it.

## Play with friends

Press **Invite friends** in the menu. It makes a private room and a link to send. With nobody else online, bots fill the match.

On a phone, hold it sideways. On an iPhone, use Share, then Add to Home Screen, to lose the browser bars.

## Games

After each round everyone votes on what to play next. To pick for yourself, open the pause menu, tap a game and a map, and press Start.

| Game | How to win |
|---|---|
| **Chonk** | Be the heaviest when the clock hits zero. |
| **Feeding Time** (teams) | Get fat, then stand in your team's Big Mouth to feed it. Stand in theirs to steal it back. |
| **Meatball** (teams) | Shoot, shove, lick or flop the giant meatball into your own Big Mouth. |
| **Hot Potato** | Touch or lick someone to hand them the bomb. Survivors score. |
| **Golden Duck** | One point for every second you wear the duck. It can be shot or licked off you. |
| **The Mould** | Clean blobs run and shoot. Mouldy ones infect by touch. |
| **Gun Lottery** | Everyone gets the same gun, and it changes every 20 seconds. Most pops wins. |

## Maps

- **The Drain**: six planets around a black hole.
- **Inside Out**: you live on the inside of a hollow planet.
- **Breakfast**: toast, a fried egg with a bouncy yolk, slippery pancakes, very hot coffee.
- **The Pretzel**: one road, tied in a knot.
- **Crumbs**: tiny moons, close enough to jump between.

## Controls

| Phone | | Computer |
|---|---|---|
| Left thumb | Walk | WASD |
| Right thumb | Look | Mouse |
| The big button | Shoot | Click |
| The small gun | Other gun | 1, 2 or wheel |
| Trade | Swap for a gun on the floor | E |
| Jump | Again in the air for a puff, a third time to belly flop | Space |
| Tongue | Hold to swing, or yank somebody | Right click or F |
| Roll | Faster downhill, flattens smaller blobs | Shift |
| Tap your weight | Scream | T |
| Tap the scores | Everyone's score | Tab |

**The host decides how much phones are helped.** The first person in a room is the host and can allow auto-shoot (off at first) and aim help (on at first). Changes wait for the next game. If the host leaves, the next person takes over.

Turning while walking, button size and look speed can all be changed in the pause menu.

## Guns

1. **Spitter**: cheap, fast, orbits.
2. **Sneeze**: shotgun. Aim at the floor to fly.
3. **Long Goodbye**: sniper. Hurts more the further the shot has travelled, so go the long way round.
4. **Burp Cannon**: rockets, and rocket jumps.
5. **Bees**: homing bees.
6. **Pocket Hole**: a throwable black hole.
7. **Identity Theft**: swap places with whoever you hit.
8. **Slurp**: drink people at close range. Free.
9. **Bowling Ball**: rolls round the planet and straight through people.
10. **Whoopee Cushion**: a trap. Step on your own to use it as a trampoline.

Every so often a random event changes the rules for 20 seconds. In the last 30 seconds of a Chonk round, hits steal double.

## Run it yourself

```
npm install
npm start
```

Open http://localhost:3000. Your own copy has no time limit.

- **Friends on your Wi-Fi or hotspot:** they scan the code on the menu. If Windows asks, allow Node through the firewall.
- **Friends anywhere else:** keep the game running and run `npm run share` in a second terminal. It prints a temporary public link ending in `trycloudflare.com`. Open that link yourself too, so that Invite friends shares the right address. The link stops working when you close it.

To put it on Vercel, run `vercel --prod`. `build.mjs` gathers the static files and `api/ws.js` runs the game server as a function. Vercel closes every connection after five minutes, so the game quietly moves each player to a new one before that happens. Everyone in a room has to reach the same running copy of the function. That is normal at this size, but Vercel does not promise it. Any Node host that supports WebSockets also works with `npm start`.

## Tinkering

- `shared/weapons.js`: every gun number, and the events
- `shared/world.js`: the maps. Add one to `MAPS` and it joins the vote
- `shared/modes.js` and `server/rules.js`: the games
- `shared/physics.js`: movement and bullet bending
- `server/room.js`: hits, mass, rounds

`npm test` checks the physics on every map. `node test/match.mjs 12 duck pretzel` fast-forwards a bot match (`all` works for both). `node test/chaos.mjs` has people join, leave and misbehave in every game. `node test/load.mjs ws://localhost:3000 19` fills a running server with fake players (join them at `?room=load`).

Player positions are trusted from each browser, which keeps movement instant but means a determined cheater could cheat. It is built for friends.
