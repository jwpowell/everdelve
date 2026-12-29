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
  - `gentime.ts [N] | --seed=TEXT` — does generation end: N seeds of every shape (typed, odd, `BODY-CODE` pools), each in a
    worker killed past 5 s; exits 1 on any slow, hung or throwing seed. **Run after changing `src/gen` or the unlock pool.**
  - `lobes.ts N [prefix] [--starter] | --seed=A,B` — does every lobe introduce, test and combine? No physics, 5000 worlds in 20 s: the "must"
    lines are guarantees (exit 1 if one fails), the "rate" lines are measured shares (teasers, where the combined tests are). `--seed` prints a lobe's
    rooms, doors and route. **Run after changing `layout.ts`.**
  - `verify.ts N [prefix] [--quick] [--combined]` — per-seed proof with real physics (rooms walkable, obstacles pass/blocked/return, ways
    out from inside them). `--quick` skips the block proofs; `--combined` does only the physics of the two-ability obstacles.
  - `fight.ts N [prefix] [--weapon=k] [--mods=a,b] [--trace=SEED:ROOM]` — the fight bot against every arena and boss of N worlds;
    also lists any fight won in under 3 s.
  - `shock.ts [N] [prefix] [--step=6] [--slack=0] [--trace=SEED:ROOM:COLUMN]` — every boss floor shock, started with the player on every sixth
    column: the bot must reach the refuge and take no hit (exits 1 on any). `--slack=20` takes 20 frames off each
    warning, a person's reaction time: it must stay at 0 hits too. **Run after changing floor shocks, boss rooms or the bot.**
  - `play.ts N [prefix] [--trace=SEED]` — the whole-run bot: walks, fights, collects, beats the final boss. (`REC=frame` dumps
    inputs to `out/SEED.inputs.json`; `replay.ts SEED` replays them.)
  - `rooms.ts SEED [room]` — a seed's abilities, bestiary, bosses, loot; ASCII of one room. `pooltest.ts` — limited-pool worlds.
  - `mapdump.ts world SEED [scale] | sheet N | room SEED ids` — PNGs in `out/`.
  - `shot.ts name [seed] [js] [w] [h]` — screenshot of the real game in headless Chrome (`window.everdelve`).
  - `preview.ts name:"params" ...` — screenshots of the renderer alone (`src/render/preview.ts`): `seed=F0&room=24&frames=300`
    (add `x=20&y=14` to stand on that tile; room by id, or `boss`, `boss:1`, `arena`, `final`, `shrine`, `biome:forge`; the fight bot plays `frames` first), and
    sheets: `sheet=foes | bosses | tiles | player | pickups`. Also reports the draw cost per frame.
  - `stress.ts [--quick]` — every weapon with every modifier set (1–3): crashes, time against a plain Needle, lost fights,
    sim cost with the trigger held (average from the clock around blocks of 60 steps, worst single step timed on its own).
    Writes `out/stress.json`.
  - `fullrun.ts SEED...` — the bot plays the seed in Node, its inputs are replayed in the built page (`Everdelve.html`,
    headless Chrome) through the page's own step function; passes only if the whole state agrees to the last bit after every
    step (`statehash.ts`; the first frame and value that differ are printed), the worlds are equal and the victory screen shows. Screenshots along the way in `out/run-SEED-NN.png`. (Run `node build.mjs` first.)
  - `uicheck.ts`, `uishots.ts` — the interface check (real key presses against the built page) and its screenshots.
  - `audiocheck.ts` (renders and measures every sound and music scene), `audiopage.ts` (the engine inside the built page:
    unlocking, scenes, voice ceiling, pause; build first). `pagefps.ts ... --audio` paces frames with the sound playing.
  - `foefeat.ts N [prefix] [--as=hop|crawl]` — every enemy placed among springcaps, water or belts, run for a minute: stuck, in a wall, jittering?
  - `preview.ts f:"seed=F0&fps=900" [--gpu] [--size=WxH]` — frame pacing of the renderer on real animation frames
    (every arena in turn, or only the room given with `room=`).
  - `seeds.ts SEED...` — one line per seed (abilities, biomes by zone, layout style, start weapon, bosses, size): for choosing seeds to try.
- `bash tools/suite.sh [step ...]` — **every check, once, on the tree as it stands** (no step named = all). Logs and
  `summary.txt` in `out/suite/`. Wide jobs run one at a time on all threads, the browser checks side by side, frame pacing alone.
  Run it once on main after merging; an agent fixing one thing runs its repro and the steps its change can break, not the suite.
- **Memory**: `run.mjs` runs every tool in its own systemd scope with a memory cap (`EVERDELVE_MEM`, default 24G, 0 = off) and
  `tools/pool.ts` sizes the worker pool by memory (`mb` per worker; `EVERDELVE_THREADS`, `EVERDELVE_BUDGET_MB`). A runaway job
  once took the whole terminal session down (56 GB); never launch a wide job without the cap, and measure one instance first.

## Architecture
- `src/core` — consts (tiles, abilities, input bits), integer RNG, `trig.ts` (sin, cos, atan2, hypot with the same bits everywhere).
- `src/sim/player.ts` — movement controller (pure, 60 Hz, px/frame units). `src/sim/run.ts` — run state, room changes,
  hatches/shutters, hazards/respawn, pickups, save/load. No browser APIs in `sim`, `gen`, `bot`.
- `src/gen` — world generator:
  - `gates.ts` obstacle modules ("gates"): sealed boxes with 3-high vestibules; families LEDGE SHAFT WALLTOP PIT LOWPIT
    SPIKERUN (sized) and TUNNEL CRACKED GRATE SOILWALL BRITTLE (fixed); variants rough/updraft/rings/soil/mist; `nf` =
    "grounding field" (`Stamp.fields`): set whenever the player holds Invert and the obstacle is not Invert's own; inside
    the field Invert cannot be used and a flipped player is righted. `then` chains two obstacles (combined tests).
    Clean approach: 3 columns outside each mouth are kept empty so nothing gives a higher or faster entry than calibrated.
    Every two-way obstacle has a far-side plate ("hatch") that opens it for good → everything is free in reverse.
  - `calib.ts` + `calib.json` — envelopes (largest size each ability subset can cross, per physics class N/L/WT/WH) and the
    base-move atlas (tile-to-tile moves with swept cells; soft flag = one-way platform there is harmless).
    Gate size rule: `lo = envMax(held − required) + 2`, `hi = envMax(held) − 1`.
  - `nav.ts` — no-ability reachability on tiles from the atlas (+ ledge falls, drop-through). Used to validate rooms.
  - `layout.ts` — ability/biome draw, hub, five lobes (rings closing on their entry through a shutter), final gauntlet, caches.
  - `interior.ts` — heightfield + one-way "towers" + decoration, validated (doors connected both ways, no trap cells).
  - `worldgen.ts` — assemble, structural checks (order, free return, ≤60 s backtrack), intended route. Deterministic retry loop.
  - `populate.ts` — bestiary per zone, bosses, cache loot, enemy placement, arena waves, boss-arena fittings (rings, soil).
- `src/core/pool.ts` — the unlock pool. A seed is `BODY` (full pool) or `BODY-CODE` (CODE spells the pool: abilities, weapons,
  modifiers, four lockable enemy parts). `STARTER_POOL`, `UNLOCK_ORDER`. World = f(seed string) always.
- `src/sim/arms.ts` weapons + modifiers (recipes for one projectile model); `foes.ts` enemy parts, boss definitions,
  ability-keyed boss sweeps and armour; `combat.ts` everything that fights (shots, foes, mounts, boss director, hazards, drops).
- `src/bot` — `search.ts` (search over real physics; frontier nodes hold no player record, they are replayed from the parent),
  `roomcheck.ts`, `walker.ts` (route + door goals), `fighter.ts` (look-ahead fight bot: rolls candidate policies on
  `cloneRun` copies), `autoplay.ts` (whole-run bot).
- `src/game` — browser shell, input (rebinding).
- `src/render` — all art, generated in code. `palette.ts` (six biome skins + the global colour rules), `tiles.ts` (terrain
  into cached chunk canvases; obstacle tiles look the same in every biome), `backdrop.ts` (parallax silhouettes per biome),
  `actors.ts` (player, enemies and bosses drawn part by part from the same data the sim uses, shots, telegraphs, pickups),
  `lamps.ts` (a visible fixture for every `RoomDef.lights` entry, fixed to rock near it and painted into the chunks; crystals in the
  dark biome), `fx.ts` (particles/shake/flash from sim events), `renderer.ts` (camera, passes, water, darkness for the dark biome).
  Colour rules: hot red/magenta = hurts; red-orange eye = enemy; cyan/white = you, your shots, ability shrines;
  gold = loot; green = health; terrain and backdrop stay dark and muted. `Renderer.opts` = `{ shake, flashes }`.

## Guarantees and how they are enforced
- Winnable in order / abilities not reachable out of order / start reachable from everywhere with no abilities:
  `checkAndRoute` in worldgen (graph) + `verify.ts` (real physics per room and obstacle).
- Impossible without, comfortable with: calibration margins + `verify.ts` exhaustive block proofs.
- World guarantees, lobe structure (introduce, test, combine): each lobe is a ring with one way in past its shrine, so the introduction and
  then every test stand between the player and the lobe's sigil, in any order of play (all five sigils are needed to win).
  - What used to break it: a shortcut shutter from the next lobe's approach into the far half of the ring. The next lobe needs only the
    ability, not the tests, so taking the ability and turning back led round them. Rule in `buildShortcuts`: rooms past a lobe's shrine
    are opened into only from the same lobe. **Any new kind of door or link must keep this rule.**
  - Introductions are never built on spikes or a rift (`planGate`); a pit under one is mist, which only sends you back.
  - Combine, lobes 2-5: a test that needs the lobe's ability and an earlier one, in the ring where one fits (a third of lobes: it takes a
    level run two rooms wide, which tall and knot-shaped lobes lack) and otherwise at the way out (`planExit`: the next threshold, or
    the final zone's). "Combined" is what `planGate` makes for two abilities: one obstacle too big for either alone (about 1 in 10), or a
    chain, one sealed box with an obstacle for each and a short passage between. At a way out the lobe's own obstacle comes first.
    A player with one of the two can get as far as the seam of a chain: the first half's plate is there, so he can always walk back,
    and the obstacle counts as passed (map mark, route step) only beyond its last half.
  - Never stuck: `strands` in `tools/lobegraph.ts` (start reachable from everywhere with nothing; everything reachable from the start
    in order, holding what each obstacle was proven with) + `verify.ts`, which walks back out of every cell of an obstacle that a player
    short of an ability can stand in, and of every seam with no ability at all.
  - The walk from the end of a lobe to the next threshold (at most 60 s, measured by `checkAndRoute`) is estimated while the map is laid
    out (`walkBack`, limit `FAR`), and the next lobe hangs off a room within it. That was the reason for most discarded worlds
    (0.86 a world without it, 0.15 with it).
  - Backstop: `checkLessons` in worldgen searches the finished graph and discards a world with a way round (0 in 10,000; with the
    shutter rule taken out it catches every one). `verify.ts` and `lobes.ts` check the same with their own search (`tools/lobegraph.ts`).
  - Not guaranteed, only measured: a teaser within a door of the route before the ability is owned (99.1%; first ability 97%).
- Softlocks: hatches, shutters that open from inside, spikes/rift respawn at last safe ground, trap-cell check in interiors.

## Decisions worth remembering
- Pits use RIFT (not SPIKE) at the bottom: Plunge pogo on spikes escaped pits. Spikes remain pogo-able elsewhere.
- Invert broke other abilities' obstacles in combination with glide/dash/blink/plunge → grounding fields (above); one
  calibration table serves both cases.
- Blink clears ground and coyote time (a late jump could be carried into an obstacle).
- `cloneRun` copies are "ghosts": they never edit shared tiles/sets. Anything in `stepRun` that loops until a tile changes
  must skip ghosts (the cracked-wall flood fill did not, and ate 56 GB). Every write to something a ghost shares with the
  real run (`killed`, `cleared`, `taken`, `visited`, `gateSeen`, `gatePassed`, hatches, shutters) is guarded by `!run.ghost`:
  a ghost once marked an arena cleared and the bot took its reward mid-fight. `fullrun.ts` (and any replay of recorded
  inputs) catches this class of bug: the replay must match the bot's run exactly.
- Floor shocks (boss attack keyed to Drift, Wallkick, Claws, Tether, Burrow): hurt anyone standing on anything, so the
  renderer marks every surface; the warning lasts at least as long as the walk to the nearest wall/ring/soil bed; the live
  window (46 frames, 66 in low gravity) is just longer than a plain jump; bosses with a floor shock hover or hang.
- Fight rooms (`tools/fightroom.ts`, run by `verify.ts`): both waves always hold `waveSize` enemies, and every floor shock has its
  refuge in the room (Burrow bosses get soil beds cut or raised in each stretch of floor). A wave shows itself for 40 frames
  before it acts or hurts. Knockback stops at walls (a drifter pushed into one could be neither hit nor left behind).
- Tether throws, it does not hang: a floor shock is dodged in one flight, so where the rings are matters more than the warning. They
  hang about eight columns apart, eight tiles over their own floor, clear of one-way ledges (landing on a ledge is standing). For the
  same reason a warning is timed to the nearest end wall that `wallHolds`, not simply the nearest.
- Burrow works from a crouch with room to stand (DOWN crouches first once you can slide); an inverted player on the ceiling aims
  DOWN into the room, as an upright one aims UP.
- The fight bot re-decides every 5 frames, so a delayed plan always looks as good started later. Score sooner above later, and never
  let a hit, a kill or a new boss phase leave the plan that causes it looking worse than waiting (after a kill the score is measured
  from the next enemy, perhaps a room away; a dry spell makes landing anything count for more and more).
- The whole-run bot plans to the door in one search; when that is too much to see at once and an obstacle lies between, it plans to
  the obstacle's near mouth, then its far one, then on (rather than searching longer).
- An obstacle can be crossed without touching its plate (Blink and Drift go over it) and is then still shut from behind. The plate is
  always within reach of the far side; the bot steps on it before going back through (its search does not know what plates do).
- Modifiers must never make a weapon much worse: bursting shots that also pierce burst at each hit and carry on; ghost
  charges (nothing to land on) go off near a target. `stress.ts` lists the slowest loadouts; nothing should be over ~x1.5.
- Bosses: every third action is a sweep keyed to the lobe's ability (over/through/under/above/floor) or armour that only
  that ability breaks; the final boss is sealed until 5 sigils (one per lobe boss or arena).
- Surge extends low-corridor jumps → it is in LOWPIT's relevant list.
- Node and the page must run the same simulation to the last bit. `Math.sin/cos/atan2/hypot/pow/exp/log` differ in the last digit
  between engines (Node 24 and Chrome 159 do), and one such bit grows into another run: `src/sim` and `src/gen` use `src/core/trig.ts`,
  never those. Nothing outside `src/sim` writes run state or draws from `run.rs`. `fullrun.ts` checks both.
- Same seed → same world always. Unlocks widen the pool; "New run" makes seeds that carry the player's pool code.
- Enemies obey the biome tiles like the player: a belt carries whoever stands on it (a walker against it keeps 0.2 px/frame of
  headway), a springcap flings a springer, water slows and floats. They never leave through a doorway, a walker with no room to
  pace stands still, a springer drops through ledges above its own floor. `tools/foefeat.ts` hunts for stuck ones.
- Time units: player speeds are px/frame (`RUN = 132/60`).

## Status / next
**Handed over for playtest on 2026-12-29; waiting for the playtester's impressions.** They reply with how it felt, not
with technical instructions: work out the cause, fix it, run `bash tools/suite.sh`, push, hand back.

- Public: https://github.com/jwpowell/everdelve, played at https://jwpowell.github.io/everdelve/ (pushing `main` publishes the
  committed `Everdelve.html`; nothing is rebuilt on the way). The Pocket Lab index (repo `jwpowell/pocket-lab`, `ELSEWHERE` in
  `scripts/build.py`) links to it. No licence chosen yet (the owner's call).
- Last full suite, on the published build (7571cd0 plus README): 31 steps, all passed. Interface 107/107; audio page 35/35;
  nine whole-run replays match the bot in every value of every frame; frame pacing 0 late frames at 1080p (GPU and software,
  with and without sound); audit 1113/1113; lobe guarantees 100% on 5,000 worlds; generation 20,002 seeds, worst 964 ms;
  verify 2,000 quick and 150 full, 0 failures; 300/300 whole runs (9.0 min of bot play, 4.9 to 13.9); 600/600 fights;
  floor shocks 0 hits with and without 20 frames of slack; stress 5,624/5,624 fights, 0 crashes.
- Open, none of them failing checks: a person's run length is unmeasured (target 45 to 60 min); the strongest three-modifier
  loadouts beat the final boss in about 20 s against 60 s for a plain Needle; `foefeat` counts 41 of 1,585 enemy placements
  as pinned at some point (none in a wall, none jittering); one fight step took 11 ms on a machine loaded with 30 workers
  (average 1.9 us; the page shows no late frame); the page has no favicon (a 404 for the domain's one in the console);
  Safari untested; a gamepad alone cannot start the sound.
- Working method the owner asked for: Sonnet high / Opus medium / Opus xhigh agents in worktrees, small proof budgets, the
  suite once on main, wide jobs on all threads.

## Log
- Movement + calibration + generator + verifier + walker bot done; browser shell with rectangle art runs.
- Combat, enemies/bosses from parts, fight bot (597/600 fights), whole-run bot (118/120 runs won, ~8.6 min of bot play).
  verify 150 seeds full proofs: 144 clean; six one-off failures to chase (V11 V19 V24 V62 V118 V124, see `out/verify150.log`).
- Work split into tracks (git worktrees, merged into main): world proof + biome features + variety; audio; UI shell
  (screens, HUD, map, settings, save, playtest tools, unlocks); main: combat tuning + renderer/art.
