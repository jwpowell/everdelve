// The game shell: fixed-step loop, screens, and glue between input, sim, drawing and sound.
import { Input } from './input';
import { generateWorld } from '../gen/worldgen';
import { Run, newRun, stepRun } from '../sim/run';
import { Renderer } from '../render/renderer';
import { randomSeedString } from '../core/rng';

const STEP = 1000 / 60;

export class Game {
  input = new Input();
  renderer: Renderer;
  run: Run | null = null;
  private acc = 0; private last = 0;
  frames = 0; // rendered frames
  /** recent frame times (ms) for the performance readout */
  frameMs: number[] = [];
  showPerf = false;
  /** when set, the loop is driven externally (tests) */
  manual = false;

  constructor(public canvas: HTMLCanvasElement) {
    this.renderer = new Renderer(canvas);
    this.input.attach(window);
    window.addEventListener('resize', () => this.renderer.resize());
  }

  newRun(seed?: string): void {
    const s = seed && seed.trim() ? seed : randomSeedString((Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0);
    const world = generateWorld(s);
    this.run = newRun(world);
    this.renderer.setRun(this.run);
  }

  start(): void {
    const m = /[#&]seed=([A-Za-z0-9]+)/.exec(location.hash);
    this.newRun(m ? m[1] : undefined);
    this.renderer.resize();
    this.last = performance.now();
    if (!this.manual) requestAnimationFrame(t => this.frame(t));
  }

  /** One simulation step. */
  tick(inp: number): void {
    const run = this.run;
    if (!run) return;
    this.renderer.beforeStep();
    stepRun(run, inp);
    this.renderer.afterStep();
  }

  private frame(t: number): void {
    const dt = Math.min(100, t - this.last);
    this.last = t;
    this.frameMs.push(dt); if (this.frameMs.length > 120) this.frameMs.shift();
    this.input.poll();
    this.acc += dt;
    let n = 0;
    while (this.acc >= STEP && n < 5) { this.tick(this.input.word()); this.acc -= STEP; n++; }
    if (n === 5) this.acc = 0;
    this.renderer.draw(this.acc / STEP);
    this.frames++;
    requestAnimationFrame(tt => this.frame(tt));
  }
}
