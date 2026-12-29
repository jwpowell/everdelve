// Bundle a TypeScript tool with esbuild and run it: node run.mjs tools/foo.ts [args...]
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
  target: 'node22', sourcemap: 'inline', logLevel: 'warning', external: ['puppeteer-core'],
  loader: { '.json': 'json' },
});
const r = spawnSync(process.execPath, ['--enable-source-maps', '--max-old-space-size=8192', out, ...args], { stdio: 'inherit' });
process.exit(r.status ?? 1);
