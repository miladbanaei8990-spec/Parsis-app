import { runLeague } from "./league"; import { runXs, table } from "./xs"; import { optBacktest } from "./optbt";
export const JOBS: Record<string, (...a: any[]) => unknown> = { league: runLeague, xs: (h, v, stock, Ks, cost, hk) => runXs(table(h, v, stock), Ks, cost, stock, hk), opt: optBacktest };
self.onmessage = (e: MessageEvent) => { const { id, job, args } = e.data; try { self.postMessage({ id, ok: JOBS[job](...args) }); } catch (x) { self.postMessage({ id, err: (x as Error).message }); } };
