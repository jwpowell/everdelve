// Minimal worker-thread pool for the test tools. The bundled tool file is both the
// main program and the worker: call `serve(handler)` when `!isMainThread`.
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

export function runPool<TIn, TOut>(tasks: TIn[], opts: { threads?: number; onResult?: (i: number, r: TOut, done: number) => void } = {}): Promise<TOut[]> {
  const threads = Math.max(1, Math.min(opts.threads ?? Math.max(1, os.cpus().length - 2), tasks.length));
  const results: TOut[] = new Array(tasks.length);
  let next = 0, done = 0;
  return new Promise((resolve, reject) => {
    if (tasks.length === 0) { resolve(results); return; }
    const workers: Worker[] = [];
    const feed = (w: Worker) => {
      if (next < tasks.length) { const id = next++; w.postMessage({ id, task: tasks[id] }); }
    };
    for (let t = 0; t < threads; t++) {
      const w = new Worker(process.argv[1], { execArgv: ['--enable-source-maps'], resourceLimits: { maxOldGenerationSizeMb: 4096 } });
      workers.push(w);
      w.on('message', (m: { id: number; result: TOut; error?: string }) => {
        if (m.error) { for (const x of workers) x.terminate(); reject(new Error(m.error)); return; }
        results[m.id] = m.result; done++;
        opts.onResult?.(m.id, m.result, done);
        if (done === tasks.length) { for (const x of workers) x.terminate(); resolve(results); } else feed(w);
      });
      w.on('error', (e) => { for (const x of workers) x.terminate(); reject(e); });
      feed(w);
    }
  });
}
