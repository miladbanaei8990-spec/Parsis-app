// اجرا در GitHub Actions یا روی هر کامپیوتر: node watch/watch.mjs   (یا node watch/watch.mjs loop برای چک ۳۰ ثانیه‌ای)
// هیچ نماد، مبلغ یا کلیدی چاپ نمی‌شود؛ گزارش اجراهای مخزن عمومی را همه می‌بینند.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Link, open_, seal, send, un64 } from "../src/data/webpush";
import { State, empty, norm, tick } from "./core";
import type { Sync } from "../src/engine/alerts";
const F = ".state/state.bin", raw = process.env.PARSIS_LINK ?? "", data = process.env.PARSIS_DATA ?? "";
async function brs(key: string) { const c = new AbortController(), t = setTimeout(() => c.abort(), 40000); try { const r = await fetch(`https://Api.BrsApi.ir/Tsetmc/AllSymbols.php?key=${encodeURIComponent(key)}`, { signal: c.signal }); if (!r.ok) throw new Error("brs " + r.status); const j: any = await r.json(), rows = (Array.isArray(j) ? j : j.data ?? []) as any[]; return new Map(rows.map((x) => [norm(x.l18), Number(x.pl) || Number(x.pc) || 0] as [string, number])); } finally { clearTimeout(t); } }
async function once() {
  if (!raw) { console.log("not linked yet"); return; }
  const L = JSON.parse(new TextDecoder().decode(un64(raw))) as Link; if (process.env.PARSIS_TEST === "1") { const m = (await tick(empty(), "test", new Date(), null)).out[0], s = await send(L, m).catch((e) => { console.log("network " + String((e as any)?.cause?.code ?? "").slice(0, 20)); return 0; }); console.log(`test push status ${s}`); if (s < 200 || s >= 300) process.exitCode = 1; return; }
  let st: State = empty(); if (existsSync(F)) try { st = await open_<State>(readFileSync(F, "utf8"), L.key); } catch { console.log("state reset"); }
  let inp: Sync | "test" | null = null; if (data) try { inp = await open_<Sync | "test">(data, L.key); } catch { console.log("payload rejected"); }
  let err = ""; const r = await tick(st, inp, new Date(), L.brs ? async () => { try { return await brs(L.brs); } catch (e) { err = (e as Error).message.slice(0, 20); return new Map(); } } : null, process.argv[2] === "loop" ? 480 : 90); let ok = 0, bad = 0; for (const m of r.out) { const s = await send(L, m).catch(() => 0); s >= 200 && s < 300 ? ok++ : bad++; if (s < 200 || s >= 300) console.log(`push status ${s}`); }
  mkdirSync(".state", { recursive: true }); writeFileSync(F, await seal(r.st, L.key)); console.log(`sent ${ok}, failed ${bad}${err ? ", prices unavailable" : ""}`); if (bad) process.exitCode = 1;
}
if (process.argv[2] === "loop") for (;;) { await once().catch(() => console.log("retry")); await new Promise((r) => setTimeout(r, 30000)); } else await once();
