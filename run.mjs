// Bundle a TypeScript tool with esbuild and run it: node run.mjs tools/foo.ts [args...]
//
// The tool runs inside its own memory-capped systemd scope (when there is one to be had), so a job
// that runs away is killed on its own instead of taking the terminal session down with it.
// EVERDELVE_MEM sets the cap (default 24G; 0 = no cap).
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
const [, , entry, ...args] = process.argv;
if (!entry) { console.error('usage: node run.mjs tools/x.ts [args]'); process.exit(2); }
mkdirSync('.cache/tools', { recursive: true });
const out = path.join('.cache/tools', path.basename(entry).replace(/\.ts$/, '.mjs'));
await build({
  entryPoints: [entry], outfile: out, bundle: true, platform: 'node', format: 'esm',
  target: 'node22', sourcemap: 'inline', logLevel: 'warning', external: ['puppeteer-core', 'esbuild'],
  loader: { '.json': 'json' },
});
const mem = process.env.EVERDELVE_MEM ?? '24G';
let cmd = process.execPath, argv = ['--enable-source-maps', '--max-old-space-size=4096', out, ...args];
const scoped = mem !== '0' && process.platform === 'linux'
  && spawnSync('systemd-run', ['--user', '--scope', '--quiet', '--collect', 'true'], { stdio: 'ignore' }).status === 0;
if (scoped) {
  argv = ['--user', '--scope', '--quiet', '--collect', '-p', `MemoryMax=${mem}`, '-p', 'MemorySwapMax=0', '--', cmd, ...argv];
  cmd = 'systemd-run';
}
const r = spawnSync(cmd, argv, { stdio: 'inherit', env: { ...process.env, EVERDELVE_MEM_CAP: scoped ? mem : '' } });
if (r.signal === 'SIGKILL' || r.status === 137) console.error(`\n${entry}: killed, most likely for going over its memory cap (${scoped ? mem : 'none'}).`);
process.exit(r.status ?? 1);
