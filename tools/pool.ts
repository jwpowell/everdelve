// Minimal worker-thread pool for the test tools. The bundled tool file is both the
// main program and the worker: call `serve(handler)` when `!isMainThread`.
//
// Memory: every worker is a whole JS heap, and thirty hungry ones will eat the machine (it happened:
// 56 GB, and the kernel took the terminal session with the job). So the pool is sized by memory as
// well as by cores: `mb` is what one worker may need at its worst, the budget is what all of them
// together may use, and each worker's heap is limited so that one going wrong dies alone.
// A task that never ends can be given a time limit: its worker is terminated and replaced.
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import os from 'node:os';

export { isMainThread };

export function serve(handler: (task: any) => any): void {
  parentPort!.on('message', (m: { id: number; task: any }) => {
    let result: any, error: string | undefined;
    try { result = handler(m.task); } catch (e: any) { error = String(e?.stack ?? e); }
    parentPort!.postMessage({ id: m.id, result, error });
  });
}

/** Megabytes all workers together may use: three quarters of the cap the runner put on us, else a third of the machine, never over 18 GB unless asked. */
export function memoryBudgetMb(): number {
  if (process.env.EVERDELVE_BUDGET_MB) return +process.env.EVERDELVE_BUDGET_MB;
  const cap = /^(\d+(?:\.\d+)?)([GM])$/i.exec(process.env.EVERDELVE_MEM_CAP ?? '');
  const capMb = cap ? +cap[1] * (cap[2].toUpperCase() === 'G' ? 1024 : 1) : Infinity;
  return Math.floor(Math.min(capMb * 0.75, os.totalmem() / 1048576 / 3, 18000));
}

export interface PoolOpts<TIn, TOut> {
  threads?: number;
  mb?: number; // worst-case megabytes one worker needs (default 600)
  onResult?: (i: number, r: TOut, done: number) => void;
  timeoutMs?: number; // a task still running after this long is given up and its worker terminated (counts as a crash)
  onCrash?: (task: TIn, why: string) => TOut; // a worker died on this task (out of memory or out of time): the result to record. Without it the whole run fails.
}

export function runPool<TIn, TOut>(tasks: TIn[], opts: PoolOpts<TIn, TOut> = {}): Promise<TOut[]> {
  const mb = opts.mb ?? 600;
  const byMem = Math.max(1, Math.floor(memoryBudgetMb() / mb));
  const want = +(process.env.EVERDELVE_THREADS ?? 0) || opts.threads || Math.max(1, os.cpus().length - 2);
  const threads = Math.max(1, Math.min(want, byMem, tasks.length));
  const results: TOut[] = new Array(tasks.length);
  let next = 0, done = 0, failed = false;
  return new Promise((resolve, reject) => {
    if (tasks.length === 0) { resolve(results); return; }
    const workers = new Set<Worker>();
    const stop = () => { for (const x of workers) x.terminate(); workers.clear(); };
    const fail = (e: Error) => { if (!failed) { failed = true; stop(); reject(e); } };
    const finishOne = (id: number, r: TOut) => {
      results[id] = r; done++;
      opts.onResult?.(id, r, done);
      if (done === tasks.length) { stop(); resolve(results); }
    };
    const spawn = () => {
      // young generation kept small too: thirty workers each holding 100+ MB of nursery adds up
      const w = new Worker(process.argv[1], { execArgv: ['--enable-source-maps'], resourceLimits: { maxOldGenerationSizeMb: Math.max(256, Math.round(mb * 1.5)), maxYoungGenerationSizeMb: 48 } });
      let current = -1, dead = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      // the worker is lost, and its task with it: record that and carry on with a fresh one
      const lose = (why: string) => {
        dead = true; clearTimeout(timer); workers.delete(w); void w.terminate();
        const id = current; current = -1;
        finishOne(id, opts.onCrash!(tasks[id], why));
        if (done < tasks.length && next < tasks.length) spawn();
      };
      const expire = () => {
        if (failed) return;
        const why = `still running after ${opts.timeoutMs} ms`;
        if (opts.onCrash) lose(why); else fail(new Error(`${why}: task ${JSON.stringify(tasks[current])}`));
      };
      const feed = () => {
        if (next >= tasks.length) { current = -1; return; }
        current = next++; w.postMessage({ id: current, task: tasks[current] });
        if (opts.timeoutMs) timer = setTimeout(expire, opts.timeoutMs);
      };
      workers.add(w);
      w.on('message', (m: { id: number; result: TOut; error?: string }) => {
        if (failed || dead) return; // (an answer that arrives after the time was up is not counted twice)
        clearTimeout(timer);
        if (m.error) { fail(new Error(m.error)); return; }
        current = -1;
        finishOne(m.id, m.result);
        if (done < tasks.length) feed();
      });
      w.on('error', (e: Error & { code?: string }) => {
        if (failed || dead) return;
        clearTimeout(timer);
        if (current >= 0 && opts.onCrash) lose(e.code === 'ERR_WORKER_OUT_OF_MEMORY' ? `out of memory (over ${Math.round(mb * 1.5)} MB)` : String(e.message ?? e));
        else { workers.delete(w); fail(e.code === 'ERR_WORKER_OUT_OF_MEMORY' ? new Error(`a worker ran out of memory (over ${Math.round(mb * 1.5)} MB) on task ${JSON.stringify(tasks[current])}`) : e); }
      });
      feed();
    };
    for (let t = 0; t < threads; t++) spawn();
  });
}
