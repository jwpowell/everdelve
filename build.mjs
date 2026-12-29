// Build the game into a single self-contained HTML file (Everdelve.html).
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const dev = process.argv.includes('--dev');
mkdirSync('.cache', { recursive: true });
const r = await build({
  entryPoints: ['src/main.ts'], bundle: true, format: 'iife', target: 'es2022',
  minify: !dev, sourcemap: dev ? 'inline' : false, write: false, logLevel: 'warning',
  loader: { '.json': 'json' }, legalComments: 'none',
});
const js = r.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
const shell = readFileSync('src/shell.html', 'utf8');
const html = shell.replace('/*__GAME_JS__*/', () => js);
writeFileSync('Everdelve.html', html);
console.log(`Everdelve.html ${(html.length / 1024).toFixed(0)} KB`);
