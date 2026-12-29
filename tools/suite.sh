#!/usr/bin/env bash
# Every check, once, on the tree as it stands:  bash tools/suite.sh [step ...]   (no step = all of them)
# One log per step in out/suite/, the verdicts in out/suite/summary.txt (exit code, seconds, peak memory, last lines).
# Wide jobs run one at a time on all threads (tools/pool.ts sizes itself); the browser checks run side by side;
# frame pacing runs alone, because anything else running would show up in it.
set -u
cd "$(dirname "$0")/.."
OUT=out/suite
mkdir -p "$OUT"
WANT=" $* "
ORDER=()

wanted() { [ "$WANT" = "  " ] || [[ "$WANT" == *" $1 "* ]]; }
run() { # name command...
  local name=$1; shift
  local t0; t0=$(date +%s)
  /usr/bin/time -f "%M" -o "$OUT/$name.rss" timeout 7200 "$@" > "$OUT/$name.log" 2>&1
  local rc=$?
  {
    printf '== %-14s rc=%d  %ds  peak %d MB\n' "$name" "$rc" "$(( $(date +%s) - t0 ))" "$(( $(tail -n 1 "$OUT/$name.rss") / 1024 ))"
    grep -v '^\s*$' "$OUT/$name.log" | tail -n 6 | cut -c1-200
  } > "$OUT/$name.sum"
  return $rc
}
step() { wanted "$1" || return 0; ORDER+=("$1"); run "$@"; }
side() { wanted "$1" || return 0; ORDER+=("$1"); run "$@" & sleep 3; }  # alongside the others; staggered so two runs of one tool do not bundle at once
T() { local t=$1; shift; node run.mjs "tools/$t.ts" "$@"; }
export -f T

step tsc npx tsc --noEmit -p .
step build node build.mjs

# the built page, driven through headless Chrome, and the sound
side uicheck    node run.mjs tools/uicheck.ts
side audiocheck node run.mjs tools/audiocheck.ts
side audiopage  node run.mjs tools/audiopage.ts
for s in P0 P3 P7 P11 EVERDELVE HOLLOW ANVIL A1-9XTRN5QA K7-9XTRN5QA; do side "fullrun-$s" node run.mjs tools/fullrun.ts "$s"; done
wait

# frame pacing of the real page, alone on the machine
step fps-gpu        node run.mjs tools/pagefps.ts P3 --gpu --size=1920x1080
step fps-soft       node run.mjs tools/pagefps.ts P3 --size=1920x1080
step fps-gpu-audio  node run.mjs tools/pagefps.ts P3 --gpu --size=1920x1080 --audio
step fps-soft-audio node run.mjs tools/pagefps.ts P3 --size=1920x1080 --audio

# the world generator
step audit    node run.mjs tools/calibrate.ts audit
step worlds   node run.mjs tools/worlds.ts 200
step lobes    node run.mjs tools/lobes.ts 5000 L
step gentime  node run.mjs tools/gentime.ts
step pooltest node run.mjs tools/pooltest.ts
step verifyq  node run.mjs tools/verify.ts 2000 V --quick
step verify   node run.mjs tools/verify.ts 150 V

# the bots: whole runs, every fight, every floor shock, every weapon with every modifier set
step play    node run.mjs tools/play.ts 300
step fight   node run.mjs tools/fight.ts 100 F
step shock   node run.mjs tools/shock.ts 150 F
step shock20 node run.mjs tools/shock.ts 150 F --slack=20
step stress  node run.mjs tools/stress.ts --quick
step foefeat node run.mjs tools/foefeat.ts 20

: > "$OUT/summary.txt"
bad=0
for n in "${ORDER[@]}"; do
  cat "$OUT/$n.sum" >> "$OUT/summary.txt"
  grep -q "^== .* rc=0 " "$OUT/$n.sum" || bad=$((bad + 1))
done
echo "steps: ${#ORDER[@]}, non-zero exits: $bad (read the lines above too: several tools report failures in their text only)" >> "$OUT/summary.txt"
cat "$OUT/summary.txt"
exit $(( bad > 0 ))
