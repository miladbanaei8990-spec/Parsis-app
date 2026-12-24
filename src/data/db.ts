// حافظه گوشی: تاریخچه‌ها در IndexedDB، دارایی و تنظیمات در localStorage. چیزی به بیرون فرستاده نمی‌شود.
let D: Promise<IDBDatabase> | null = null;
const open = () => (D ??= new Promise((res, rej) => { const r = indexedDB.open("parsis", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => { D = null; rej(r.error); }; }));
export async function kvGet<T>(k: string): Promise<T | null> { try { const d = await open(); return await new Promise((res, rej) => { const r = d.transaction("kv").objectStore("kv").get(k); r.onsuccess = () => res((r.result as T) ?? null); r.onerror = () => rej(r.error); }); } catch { return null; } }
export async function kvSet(k: string, v: unknown): Promise<void> { try { const d = await open(); await new Promise<void>((res, rej) => { const t = d.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); } catch { /* حافظه پر یا حالت خصوصی: فقط کش از دست می‌رود */ } }
export async function kvDel(keys: Iterable<string>): Promise<void> { try { const d = await open(); await new Promise<void>((res, rej) => { const t = d.transaction("kv", "readwrite"), s = t.objectStore("kv"); for (const k of keys) s.delete(k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); } catch { /* پاک نشد؛ دفعه بعد */ } }
export function lsGet<T>(k: string, d: T): T { try { const s = localStorage.getItem("parsis." + k); return s ? (JSON.parse(s) as T) : d; } catch { return d; } }
export function lsSet(k: string, v: unknown): void { localStorage.setItem("parsis." + k, JSON.stringify(v)); }
export type Settings = { brsKey: string; equity: number; risk: number; profile: "conservative" | "balanced" | "aggressive"; horizon: "d" | "w" | "m" | "q" | "y"; fee: "high" | "low"; wild: number; goal: number };
export const settings = (): Settings => ({ brsKey: "", equity: 5_000_000_000, wild: 300_000_000, goal: 0.3, risk: 0.01, profile: "balanced", horizon: "w", fee: "high", ...lsGet<Partial<Settings>>("settings", {}) });

/** کلیدهای یک پیشوند؛ برای شمردن بدون خواندن داده */
export async function kvKeys(prefix: string): Promise<Set<string>> { try { const d = await open(); return await new Promise((res, rej) => { const r = d.transaction("kv").objectStore("kv").getAllKeys(IDBKeyRange.bound(prefix, prefix + "\uffff")); r.onsuccess = () => res(new Set(r.result as string[])); r.onerror = () => rej(r.error); }); } catch { return new Set(); } }
