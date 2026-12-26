// اجرا در GitHub Actions یا روی هر کامپیوتر: node watch/watch.mjs   (یا node watch/watch.mjs loop برای چک ۳۰ ثانیه‌ای)
// در گیت‌هاب: node watch/watch.mjs day   (کل ساعت بازار بیدار می‌ماند و در پایان می‌گوید نوبت بعدی کی باشد)
// هیچ نماد، مبلغ یا کلیدی چاپ نمی‌شود؛ گزارش اجراهای مخزن عمومی را همه می‌بینند.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Link, Mate, open_, seal, send, un64 } from "../src/data/webpush";
import { Board, State, empty, next, norm, tick } from "./core";
import type { Sync } from "../src/engine/alerts";
const F = ".state/state.bin", raw = process.env.PARSIS_LINK ?? "", data = process.env.PARSIS_DATA ?? "";
async function brs(key: string): Promise<Board> { const c = new AbortController(), t = setTimeout(() => c.abort(), 40000); try { const r = await fetch(`https://Api.BrsApi.ir/Tsetmc/AllSymbols.php?key=${encodeURIComponent(key)}`, { signal: c.signal }); if (!r.ok) throw new Error("brs " + r.status); const j: any = await r.json(), rows = (Array.isArray(j) ? j : j.data ?? []) as any[]; const N = (v: unknown) => Number(v) || 0, Z = (v: unknown) => Number(v) || null; return { px: new Map(rows.map((x) => [norm(x.l18), N(x.pl) || N(x.pc)] as [string, number])), rows: rows.filter((x) => N(x.py) > 0).map((x) => { const last = N(x.pl) || N(x.pc), c = N(x.Buy_CountI) + N(x.Sell_CountI) > 0; return { s: norm(x.l18), last, prev: N(x.py), value: N(x.tval), max: Z(x.tmax), min: Z(x.tmin), bid: Z(x.pd1), ask: Z(x.po1), rb: c ? N(x.Buy_I_Volume) * last : null, rs: c ? N(x.Sell_I_Volume) * last : null, nb: c ? N(x.Buy_CountI) : null, ns: c ? N(x.Sell_CountI) : null, stock: true }; }) }; } finally { clearTimeout(t); } }
/** دستگاه دوم همان پیام‌ها را می‌گیرد؛ خرابی یا کندی‌اش به دستگاه اصلی و وضعیت اجرا کاری ندارد */
let mate: Mate | null = null; try { const t = process.env.PARSIS_LINK2; if (t) mate = JSON.parse(new TextDecoder().decode(un64(t))) as Mate; } catch { console.log("second device unreadable"); }
const second = async (m: Parameters<typeof send>[1]): Promise<boolean> => { const s = await Promise.race([send(mate!, m).catch(() => 0), new Promise<number>((r) => setTimeout(() => r(0), 15000).unref())]); if (s < 200 || s >= 300) console.log(`second device push status ${s}`); return s >= 200 && s < 300; };
let said = "";
async function once(data: string): Promise<State | null> {
  if (!raw) { console.log("not linked yet"); return null; }
  const L = JSON.parse(new TextDecoder().decode(un64(raw))) as Link; if (process.env.PARSIS_TEST === "1") { const m = (await tick(empty(), "test", new Date(), null)).out[0], s = await send(L, m).catch((e) => { console.log("network " + String((e as any)?.cause?.code ?? "").slice(0, 20)); return 0; }); console.log(`test push status ${s}`); if (mate && (await second(m))) console.log("second device ok"); if (s < 200 || s >= 300) process.exitCode = 1; return null; }
  let st: State = empty(); if (existsSync(F)) try { st = await open_<State>(readFileSync(F, "utf8"), L.key); } catch { console.log("state reset"); }
  let inp: Sync | "test" | null = null; if (data) try { inp = await open_<Sync | "test">(data, L.key); } catch { console.log("payload rejected"); }
  let err = ""; const r = await tick(st, inp, new Date(), L.brs ? async () => { try { return await brs(L.brs); } catch (e) { err = (e as Error).message.slice(0, 20); return new Map(); } } : null, process.argv[2] ? 700 : 90); let ok = 0, bad = 0; for (const m of r.out) { const s = await send(L, m).catch(() => 0); s >= 200 && s < 300 ? ok++ : bad++; if (s < 200 || s >= 300) console.log(`push status ${s}`); if (mate) await second(m); }
  mkdirSync(".state", { recursive: true }); writeFileSync(F, await seal(r.st, L.key)); const line = `sent ${ok}, failed ${bad}, ${L.brs ? (err ? "prices unavailable" : "prices ok") : "no price key"}`; if (line !== said || ok || bad) console.log(line); said = line; if (bad) process.exitCode = 1; return r.st;
}
async function day() {
  const t0 = Date.now(), nap = Number(process.env.PARSIS_NAP) || 0; let stop = false, wake = () => {}; for (const k of ["SIGINT", "SIGTERM"] as const) process.on(k, () => { stop = true; wake(); });
  let send_ = data, st: State | null = null; for (;;) { try { st = await once(send_); if (!st) return; send_ = ""; } catch { console.log("retry"); } if (stop) return;
    const n = next(st?.plan ?? null, new Date(), (Date.now() - t0) / 60000);
    if (typeof n === "string") { // اگر محیط nap زمان‌سنج نداشته باشد، زنجیره باید بایستد وگرنه بی‌وقفه تکرار می‌شود
      if (n === "nap" && nap && t0 - nap < 20 * 60000) { console.log("nap has no wait timer; chain stopped"); return; } console.log("next " + n); if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `next=${n}\nat=${Date.now()}\n`); return; }
    await new Promise<void>((r) => { const t = setTimeout(r, n.sleep * 1000); wake = () => { clearTimeout(t); r(); }; }); if (stop) return; } }
const mode = process.argv[2]; if (mode === "day") await day(); else if (mode === "loop") for (;;) { await once(data).catch(() => console.log("retry")); await new Promise((r) => setTimeout(r, 30000)); } else await once(data);
