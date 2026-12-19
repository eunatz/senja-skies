# senja-skies

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/eunatz/senja-skies/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/eunatz/senja-skies/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

**Senja Skies** — fly the last light through the golden rings. A chase-view sunset
flight game over a procedural archipelago: steer a little propeller plane through
glowing rings before the sun sets, mind the islands, and keep your streak alive.

## How to play

- **Steer** with arrow keys / WASD, the mouse, or touch.
- **Shift / Ctrl** raises and lowers the throttle.
- Each golden ring scores points, extends your streak, and adds **4 seconds of light**.
- The HUD shows score, rings, level, a compass tape, altimeter, airspeed,
  throttle, and an artificial horizon. A pull-up warning sounds near terrain.
- The flight ends when the light runs out or you clip an island. Best score is kept.

## Run it

Static files, no build step, no network requests, no libraries — all art and sound
are generated in code (canvas + WebAudio).

```sh
node serve.ts        # then open http://localhost:8080
```

Or serve `game/` with any static HTTP server and open `game/index.html`.

## Handing it in

`main.ts` (Node 22) copies `game/` and `screenshots/` to `/output` and writes
`/output/dossier.json` with the vendored make.fun library, as the bounty requires:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Built by an AI agent for make.fun's "Make the best flight game" bounty, $100 in USDC.
