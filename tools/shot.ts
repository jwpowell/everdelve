// Screenshots of the real game in headless Chrome.
//   node run.mjs tools/shot.ts <name> [seed] [js-to-run-in-page] [w] [h]
// The page exposes window.everdelve; the optional script can drive it before the shot.
// An empty seed ('' or '-') opens the game on its title screen.
import puppeteer, { type Page, type Browser } from 'puppeteer-core';
import { resolve } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';

export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export interface PageOpts { profile?: string; keepProfile?: boolean; }

/** Launch Chrome with a throwaway profile kept under .cache (never the user's own). */
export async function launch(w: number, h: number, opts: PageOpts = {}): Promise<{ browser: Browser; profile: string }> {
  const profile = resolve('.cache', opts.profile ?? `chrome-${process.pid}`);
  if (!opts.keepProfile) rmSync(profile, { recursive: true, force: true });
  mkdirSync(profile, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome', headless: true, userDataDir: profile,
    args: ['--no-sandbox', '--disable-gpu-vsync', '--hide-scrollbars', '--mute-audio', '--no-first-run', '--allow-file-access-from-files', `--window-size=${w},${h}`],
  });
  return { browser, profile };
}

export function gameUrl(seed = ''): string { return 'file://' + resolve('Everdelve.html') + (seed && seed !== '-' ? '#seed=' + seed : ''); }

export async function openGame(browser: Browser, w: number, h: number, seed: string, errors: string[]): Promise<Page> {
  const page = await browser.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(gameUrl(seed));
  await sleep(400);
  return page;
}

export async function withPage<T>(w: number, h: number, seed: string, fn: (page: Page, errors: string[]) => Promise<T>, opts: PageOpts = {}): Promise<T> {
  const { browser, profile } = await launch(w, h, opts);
  const errors: string[] = [];
  try {
    const page = await openGame(browser, w, h, seed, errors);
    const out = await fn(page, errors);
    if (errors.length) console.log('PAGE ERRORS:\n' + errors.join('\n'));
    return out;
  } finally { await browser.close(); if (!opts.keepProfile) rmSync(profile, { recursive: true, force: true }); }
}

if (/shot\.(mjs|ts)$/.test(process.argv[1])) {
  const name = process.argv[2] ?? 'shot', seed = process.argv[3] ?? 'EVERDELVE', js = process.argv[4] ?? '';
  const w = +(process.argv[5] ?? 1280), h = +(process.argv[6] ?? 720);
  mkdirSync('out', { recursive: true });
  await withPage(w, h, seed, async page => {
    if (js) { const r = await page.evaluate(js); if (r !== undefined) console.log('result:', JSON.stringify(r)); }
    await sleep(300);
    await page.screenshot({ path: `out/${name}.png` });
    console.log(`out/${name}.png`);
  });
}
