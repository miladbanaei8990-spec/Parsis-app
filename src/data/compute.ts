// محاسبه سنگین در پس‌زمینه تا صفحه قفل نشود؛ اگر مرورگر Worker نداد، همان‌جا اجرا می‌شود.
import { kvGet, kvSet } from "./db";
let W: Worker | null | undefined, seq = 0; const wait = new Map<number, [(x: any) => void, (e: Error) => void]>();
function worker(): Worker | null { if (W !== undefined) return W; try { W = new Worker(new URL("../engine/worker.ts", import.meta.url), { type: "module" }); W.onmessage = (e) => { const p = wait.get(e.data.id); wait.delete(e.data.id); if (p) e.data.err ? p[1](new Error(e.data.err)) : p[0](e.data.ok); }; W.onerror = () => { for (const p of wait.values()) p[1](new Error("پردازش پس‌زمینه متوقف شد")); wait.clear(); W = null; }; } catch { W = null; } return W; }
async function run<T>(job: string, args: unknown[]): Promise<T> { const w = worker(); if (w) try { return await new Promise<T>((res, rej) => { const id = ++seq; wait.set(id, [res, rej]); w.postMessage({ id, job, args }); }); } catch (e) { if (W) throw e; } const { JOBS } = await import("../engine/worker"); return JOBS[job](...args) as T; }
/** محاسبه یک‌باره بدون ذخیره */
export const work = <T>(job: string, args: unknown[]): Promise<T> => run<T>(job, args);
const VER = 3;
/** آخرین نتیجه ذخیره‌شده، بدون محاسبه تازه */
export const peek = async <T>(key: string): Promise<T | null> => { const c = await kvGet<{ s: string; v: T }>("job:" + key); return c && c.s.startsWith(VER + "|") ? c.v : null; };
/** نتیجه تا جلسه بعد در گوشی می‌ماند */
export async function solve<T>(job: string, key: string, stamp: string, args: () => unknown[]): Promise<T> { const k = "job:" + key, c = await kvGet<{ s: string; v: T }>(k), s = `${VER}|${stamp}`; if (c?.s === s) return c.v; const v = await run<T>(job, args()); await kvSet(k, { s, v }); return v; }
