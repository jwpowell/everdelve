# Everdelve — working notes

Spec: `everdelve.md` (do not lose). Player-facing build: `Everdelve.html` (single file, double-click).

## Commands
- `node build.mjs` — bundle `src/main.ts` into `Everdelve.html` (`--dev` for unminified + source maps).
- `npx tsc --noEmit -p .` — type check.
- `node run.mjs tools/<tool>.ts [args]` — run a headless tool (bundled to `.cache/tools`).
  - `calibrate.ts all | env [FAM,FAM!] | atlas | audit` — measure physics envelopes → `src/gen/calib.json`.
    **Re-run after any change to player physics or obstacle geometry** (env ≈ 15–20 min on 30 threads, atlas 30 s, audit 10 s).
  - `gentest.ts N [seed bad|ids]` — layout/interior shake-out, ASCII dumps.
  - `worlds.ts N` — generation stats and discard reasons.
  - `verify.ts N [prefix] [--quick]` — per-seed proof with real physics (rooms walkable, obstacles pass/blocked/return).
  - `walk.ts N [prefix]` — bot walks the whole intended route with real inputs (no combat).
  - `mapdump.ts world SEED [scale] | sheet N | room SEED ids` — PNGs in `out/`.
  - `shot.ts name [seed] [js] [w] [h]` — screenshot of the real game in headless Chrome (`window.everdelve`).

## Architecture
- `src/core` — consts (tiles, abilities, input bits), integer RNG.
- `src/sim/player.ts` — movement controller (pure, 60 Hz, px/frame units). `src/sim/run.ts` — run state, room changes,
  hatches/shutters, hazards/respawn, pickups, save/load. No browser APIs in `sim`, `gen`, `bot`.
- `src/gen` — world generator:
  - `gates.ts` obstacle modules ("gates"): sealed boxes with 3-high vestibules; families LEDGE SHAFT WALLTOP PIT LOWPIT
    SPIKERUN (sized) and TUNNEL CRACKED GRATE SOILWALL BRITTLE (fixed); variants rough/updraft/rings/soil/mist; `nf` =
    rift-ceiling variant used whenever the player holds Invert; `then` chains two obstacles (combined tests).
    Every two-way obstacle has a far-side plate ("hatch") that opens it for good → everything is free in reverse.
  - `calib.ts` + `calib.json` — envelopes (largest size each ability subset can cross, per physics class N/L/WT/WH) and the
    base-move atlas (tile-to-tile moves with swept cells; soft flag = one-way platform there is harmless).
    Gate size rule: `lo = envMax(held − required) + 2`, `hi = envMax(held) − 1`.
  - `nav.ts` — no-ability reachability on tiles from the atlas (+ ledge falls, drop-through). Used to validate rooms.
  - `layout.ts` — ability/biome draw, hub, five lobes (rings closing on their entry through a shutter), final gauntlet, caches.
  - `interior.ts` — heightfield + one-way "towers" + decoration, validated (doors connected both ways, no trap cells).
  - `worldgen.ts` — assemble, structural checks (order, free return, ≤60 s backtrack), intended route. Deterministic retry loop.
- `src/bot` — `search.ts` (search over real physics), `roomcheck.ts`, `walker.ts` (route-following bot).
- `src/game`, `src/render` — browser shell, input (rebinding), renderer.

## Guarantees and how they are enforced
- Winnable in order / abilities not reachable out of order / start reachable from everywhere with no abilities:
  `checkAndRoute` in worldgen (graph) + `verify.ts` (real physics per room and obstacle).
- Impossible without, comfortable with: calibration margins + `verify.ts` exhaustive block proofs.
- Softlocks: hatches, shutters that open from inside, spikes/rift respawn at last safe ground, trap-cell check in interiors.

## Decisions worth remembering
- Pits use RIFT (not SPIKE) at the bottom: Plunge pogo on spikes escaped pits. Spikes remain pogo-able elsewhere.
- Invert breaks vertical obstacles in combination with glide/dash/blink → `nf` tables are measured *with Invert held*;
  combinations that still pass make that obstacle family unusable for that ability set (generator picks another or retries).
- Surge extends low-corridor jumps → it is in LOWPIT's relevant list.
- Same seed → same world always (full pool). Unlocks only filter which random seeds "New run" offers.
- Time units: player speeds are px/frame (`RUN = 132/60`).

## Status / next
See the end of this file for the running log.

## Log
- Movement + calibration + generator + verifier + walker bot done; browser shell with rectangle art runs.
