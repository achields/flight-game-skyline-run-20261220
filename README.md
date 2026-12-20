# Skyline Run ✈️

[![make.fun](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/achields/flight-game-skyline-run-20261220/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/achields/flight-game-skyline-run-20261220/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)

A complete ring-course flight game in plain canvas 2D — no libraries, no build
step, no network. You start airborne on a long final over the bay; thread
**twelve glowing rings** around a procedurally-built island (snow-capped peak,
pine forests, beaches, a harbour city, a marked runway with tower and hangars),
then bring the little red plane home and land on runway 36 before the clock
runs out. Centre hits on a ring score more; a clean full-course landing earns
the big bonus.

![Chase view: gold ring ahead over the coast, instruments lit](screenshots/1-cover.jpg)

## How to play

Open `game/index.html` in a desktop browser (or serve the folder:
`python3 -m http.server -d game 8080`, then visit <http://localhost:8080>).
It plays fully offline.

| Control | Action |
|---|---|
| ↑ / ↓ or W / S | Pitch (climb / descend) |
| ← / → or A / D | Bank and turn |
| Shift / Ctrl, R / F, mouse wheel | Throttle up / down |
| Hold mouse + move | Steer with the mouse as a stick |
| C | Chase ⇄ cockpit camera |
| P / Esc | Pause |
| H | Help |
| M | Mute |
| 1 / 2 / 3 (title) | Calm morning / Sea breeze / Storm front |

## Features

- **Software 3D world** — heightfield island mesh with sun shading and distance
  haze, sea, beaches, forests, rock and snow; a 150-building city with lit
  windows; a runway with threshold keys, centreline, edge lights, tower,
  hangars and PAPI-style approach; drifting clouds and a sun with halo.
- **Real flight feel** — bank-to-turn, pitch/speed energy trade, throttle and
  drag, a genuine stall (horn, nose drop, mushy controls) with recovery, wind
  and gusts on the harder settings, ground-effect-free honest landing checks
  (speed, sink, bank and alignment all judged), crash and ditching outcomes.
- **Lit instrument panel** — airspeed, altimeter, rotating heading gyro,
  vertical-speed gauge and throttle quadrant, plus a compass tape with a
  next-ring bearing bug, speed/altitude tapes with AGL readout, a live
  minimap, flight-path marker, ring-distance marker and stall warning.
- **Course & scoring** — 12 rings in order (gold is next, teal upcoming, green
  done), centre-accuracy bonus, countdown clock, time and course bonuses,
  persistent best score, three difficulties with different wind, time and
  ring size.
- **Synthesised sound** — WebAudio piston engine that follows throttle and
  speed, wind rush, ring chimes, stall horn, landing fanfare. No audio files.
- **Screens** — title over a live scenic autopilot circuit, help, pause, and
  a results debrief; keyboard and mouse throughout, buttons included.

## Layout

- `game/` — the static game: `index.html` plus ES modules in `game/src/`
  (`world.js` island + flight model, `render.js` 3D + HUD, `audio.js`
  WebAudio, `main.js` loop/screens/input/screenshot staging).
- `main.ts` — Node 22 hand-in program: copies `game/` and `screenshots/` to
  `/output` (or `MAKEFUN_OUTPUT_DIR`) and writes `dossier.json` via
  `vendor/makefun-game.ts`.
- `screenshots/` — real renders of the game (`?shot=cover|city|rings|title`
  stages each scene deterministically with the autopilot).

## Run the hand-in locally

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

MIT licensed — see `LICENSE`.
