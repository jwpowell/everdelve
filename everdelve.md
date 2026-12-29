# Everdelve

Build Everdelve, a 2D roguelike metroidvania where every run is a completely new world that still feels deliberately designed. Take it to near-complete before I see it. My role is playtester.

## How we work

- This codebase is yours. You own it and will maintain it, and every technical decision is yours: engine, language, architecture, tools, algorithms.
- Don't bring me milestones, prototypes or options. The first thing I see should meet "Done means" below.
- You don't need approval to install dependencies, create or restructure files, commit, rewrite systems, or cut ideas that aren't working. Ask before spending money, creating accounts, publishing anything, or touching files outside the project folder.
- Work through errors and dead ends yourself. Don't stop to list remaining work or offer to continue; do the work.
- Start with movement and the world generator, using plain rectangles. Everything else depends on those two, so get them right before adding content.
- Keep a short notes file so a fresh session could pick up where you left off.

Numbers below are targets. If testing shows one is wrong, change it and tell me why.

## The world

- Each run draws about 5 traversal abilities from a pool of about 15, and the world is generated around that draw. Abilities are movement verbs that are fun to use anywhere and useful in fights, not colored-door keys.
- Players usually see an obstacle before they own the ability that beats it, so finding an ability makes them remember places to go back to.
- Each region introduces its ability safely, then tests it, then combines it with earlier ones.
- The run is always winnable. From every state a player can actually reach, including after one-way drops and sequence breaks, there is a way to finish.
- Shortcuts open as you progress. After a major pickup, the route loops back toward what's next. No required walk through cleared rooms takes more than about 60 seconds.
- Obstacles are physical. A gap that needs an ability is impossible without it and comfortable with it, based on the real player physics.
- Build at least 6 biomes and use 3 or 4 per run. Each changes a physical rule (gravity, darkness, wind and so on) as well as the look and the enemies.
- The map fills in as you explore and marks obstacles you've seen but can't pass yet.

## Combat

- Weapons and modifiers differ every run and combine in surprising ways: scatter shots, beams, grenades, ramming, piercing bullets, shots that pass through walls. They may allow sequence breaks, but are never required for progress and never strand the player.
- Enemies are assembled from parts: bodies, movement, attacks, triggers, defenses. What you see is what it does. A visible cannon shoots; visible spikes hurt to touch. Each part looks consistent everywhere, so players can read an enemy they've never met.
- Bosses use the same idea at a larger scale, such as a floating block with two cannons. Each has at least two phases, and phases change by visibly losing, gaining or rearranging parts. Some fights should make use of the ability found most recently.
- Every attack is telegraphed and avoidable with abilities the player is guaranteed to have.

## Look, sound and feel

- Movement must be tight, responsive and forgiving of near misses.
- Generate all art in code: simple geometry, strong silhouettes, limited palettes, with light and motion doing much of the work. Tilesets and enemy skins are parameterized by biome. If a detail makes something uglier, remove it.
- Hazards, enemies, pickups and background are never confused with each other.
- Generate sound effects and music too, and vary them by biome.
- Keep everything original. Don't copy characters, names, maps or music from existing games.

## Run structure

- A winning run takes 45 to 60 minutes. Death ends the run. Players can save and quit mid-run.
- Nothing carried between runs makes the player stronger. Playing can add new abilities, weapons and parts to the pool.
- The same seed always produces the same world.
- Support keyboard and gamepad, with rebinding. Include title, pause, settings, death and victory screens, with a run summary.

## Prove it before I play

You can't feel the game the way I will, so test everything that can be tested.

- Generate thousands of seeds and check every world guarantee above on each one.
- Build a bot that uses the real player physics and controls. It should confirm that every obstacle is passable with its ability and impassable without it, and it should finish whole runs, including the final boss.
- Look at real screenshots: rooms from every biome, sheets of generated enemies and bosses, and fights in progress. Judge them as a harsh critic and redo what's weak.
- Compare worlds side by side. If ten of them could be mistaken for each other, add structural variety, not more skins.
- Stress-test weapon combinations for crashes, trivial wins and slowdown. Hold a steady 60 fps.

## Done means

- I can start the game in one step on an ordinary computer, with no developer setup.
- A full run works from title screen to victory, with no placeholder content.
- Every check above passes on the final build.
- Playtest tools are included: seed entry, a key that shows the progression graph and intended route, and a key that lets me type a note and saves it with the seed, room and loadout so you can reproduce what I saw.

## When you hand it over

Send a short message covering how to start it, the controls, three seeds worth trying and why, the design decisions you're least sure of, known problems, and what testing couldn't tell you.

I'll reply with impressions from playing, not technical instructions. Work out the cause, fix it, rerun the checks and hand it back.
