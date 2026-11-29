[![make.fun · best-physics-sandbox-game-20261129-0300](https://make.fun/badge/best-physics-sandbox-game-20261129-0300.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300?utm_source=github&utm_medium=readme&utm_campaign=best-physics-sandbox-game-20261129-0300)
[![rank](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/taufik52/gravity-yard-sandbox/rank.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-physics-sandbox-game-20261129-0300)
[![reward](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/taufik52/gravity-yard-sandbox/reward.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300?utm_source=github&utm_medium=readme&utm_campaign=best-physics-sandbox-game-20261129-0300)

# Gravity Yard — Physics Sandbox

Entry for make.fun's **"Make the best physics sandbox game"**
(`best-physics-sandbox-game-20261129-0300`) bounty.

A complete 2D physics sandbox that runs offline in a desktop browser from
static files. Build towers, bridges and wild machines from crates, planks,
steel balls and wheels — then knock them down with the cannon, a quake, or a
change of gravity. No goals, no timer, just gravity and your imagination.

## How to play

Serve it locally and open it in desktop Chrome:

```
node serve.ts
# open http://localhost:8080
```

- **Build tools (1–6):** Block, Beam, Ball, Wheel, Cannon, Eraser. Click the
  yard to place a part; drag parts to move them around.
- **Cannon (5 / Space):** click anywhere to fire a steel ball at that point.
- **Gravity slider:** 0× (weightless) to 2× (Jupiter). Press **G** to toggle
  1× / 2×. **Wind** pushes everything sideways.
- **Quake (Q):** shakes every part loose. **Demo** auto-builds a tower with a
  wrecking ball. **P** pauses, **C** clears the yard.
- **Score:** +1 per part placed, +50 for knocking the red target crate off
  its perch on the right platform. Best tower height is tracked in metres.

## Tech

- `game/` is plain static files: `index.html` plus ES-free classic scripts.
  The only library is [matter-js 0.20.0](https://brm.io/matter-js/), vendored
  as `game/vendor/matter.min.js` (minified, so the dossier lists it as
  vendored, never as source).
- `main.ts` (Node 22, standard library only) hands the entry in: it copies
  `game/` and `screenshots/` to the output directory and writes
  `dossier.json` with the kit's vendored `vendor/makefun-game.ts`.
- `shots.json` lists the four screenshots; each `?shot=` scene plays the
  real physics forward a fixed number of steps from a seeded layout, so the
  screenshots are true renders of the game's own code.

## License

MIT — see `LICENSE`.
