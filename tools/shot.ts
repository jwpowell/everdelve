// Screenshots of the real game in headless Chrome.
//   node run.mjs tools/shot.ts <name> [seed] [js-to-run-in-page] [w] [h]
// The page exposes window.everdelve; the optional script can drive it before the shot.
import puppeteer from 'puppeteer-core';
import { resolve } from 'node:path';
import { mkdirSync } from 'node:fs';

export async function withPage<T>(w: number, h: number, seed: string, fn: (page: import('puppeteer-core').Page) => Promise<T>): Promise<T> {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-gpu-vsync', '--hide-scrollbars', '--mute-audio', `--window-size=${w},${h}`] });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto('file://' + resolve('Everdelve.html') + '#seed=' + seed);
    await new Promise(r => setTimeout(r, 400));
    const out = await fn(page);
    if (errors.length) console.log('PAGE ERRORS:\n' + errors.join('\n'));
    return out;
  } finally { await browser.close(); }
}

if (process.argv[1].includes('shot')) {
  const name = process.argv[2] ?? 'shot', seed = process.argv[3] ?? 'EVERDELVE', js = process.argv[4] ?? '';
  const w = +(process.argv[5] ?? 1280), h = +(process.argv[6] ?? 720);
  mkdirSync('out', { recursive: true });
  await withPage(w, h, seed, async page => {
    if (js) { const r = await page.evaluate(js); if (r !== undefined) console.log('result:', JSON.stringify(r)); }
    await new Promise(r => setTimeout(r, 300));
    await page.screenshot({ path: `out/${name}.png` });
    console.log(`out/${name}.png`);
  });
}
