// Screenshots of the renderer on its own (see src/render/preview.ts for the parameters).
//   node run.mjs tools/preview.ts name:"seed=F0&room=boss&frames=300" [name:params ...] [--size=1280x720]
import puppeteer from 'puppeteer-core';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const size = (args.find(a => a.startsWith('--size=')) ?? '--size=1280x720').slice(7).split('x').map(Number);
const shots = args.filter(a => !a.startsWith('--')).map(a => { const i = a.indexOf(':'); return { name: a.slice(0, i), params: a.slice(i + 1) }; });
mkdirSync('out', { recursive: true }); mkdirSync('.cache/chrome', { recursive: true });
const r = await build({ entryPoints: ['src/render/preview.ts'], bundle: true, format: 'iife', target: 'es2022', write: false, logLevel: 'warning', loader: { '.json': 'json' } });
writeFileSync('out/preview.html', `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#000;overflow:hidden}canvas{display:block;width:100vw;height:100vh}</style><canvas id="c"></canvas><script>${r.outputFiles[0].text.replace(/<\/script/g, '<\\/script')}</script>`);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, userDataDir: resolve('.cache/chrome'), args: ['--no-sandbox', '--hide-scrollbars', '--mute-audio', `--window-size=${size[0]},${size[1]}`, ...(args.includes('--gpu') ? ['--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist'] : [])] });
try {
  for (const s of shots) {
    const page = await browser.newPage();
    await page.setViewport({ width: size[0], height: size[1], deviceScaleFactor: 1 });
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto('file://' + resolve('out/preview.html') + '#' + s.params);
    await page.waitForFunction('window.__ready === true', { timeout: 120000 });
    const out = await page.evaluate('JSON.stringify(window.__out)');
    await page.screenshot({ path: `out/${s.name}.png` });
    console.log(`out/${s.name}.png ${out}`);
    if (errors.length) console.log('PAGE ERRORS:\n' + errors.join('\n'));
    await page.close();
  }
} finally { await browser.close(); }
