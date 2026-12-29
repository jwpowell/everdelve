# Everdelve

A 2D roguelike metroidvania where every run is a new world that still feels designed. Each run draws five movement
abilities from a pool of fourteen and three or four biomes from six, then builds the world around that draw: every
region introduces its ability, tests it, and combines it with the ones before. Worlds, art, sound and music are all
generated in code.

**Play:** https://jwpowell.github.io/everdelve/

Or download [`Everdelve.html`](Everdelve.html) and open it: the whole game is that one file. It needs no install and no
server. A link ending in `#seed=HOLLOW` starts that world; the same seed always gives the same world.

## Controls

Everything can be rebound in Settings.

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Move | Arrows or WASD | D-pad |
| Jump | Space or Z | A |
| Fire | X or J | X |
| Abilities 1, 2, 3 | C, V, B (or K, L, ;) | RB, RT, LB |
| Take a weapon or modifier | Up, at its pedestal | D-pad up |
| Map | M or Tab | Back |
| Route and progression graph | G | R3 |
| Write a playtest note | N | |
| Pause | Esc or P | Start |

## Working on it

Requires Node 24.

```bash
npm install
node build.mjs            # bundle src/ into Everdelve.html
npx tsc --noEmit -p .     # type check
bash tools/suite.sh       # every check, once (the browser checks expect Chrome at /usr/bin/google-chrome)
```

[`NOTES.md`](NOTES.md) describes the architecture and the tools. [`everdelve.md`](everdelve.md) is the design brief.

## Deployment

Pushing to `main` runs `.github/workflows/pages.yml`, which publishes the committed `Everdelve.html` as the site's
index page. The file is not rebuilt on the way: what is played is the build that was checked.
