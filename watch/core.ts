// یک نوبت پایش: برنامه تازه را می‌گیرد، صبح خبر می‌دهد و در ساعت بازار قیمت‌ها را با سطح‌ها می‌سنجد.
import { Ev, Sync, check, fresh, tehran } from "../src/engine/alerts"; import { Q, Snap, events } from "../src/engine/events"; import { addDays, faDate, isOff, nextWork, offInfo, prevWork, setMarks } from "../src/engine/calendar";
export type Board = { px: Map<string, number>; rows: Q[] };
export type State = { plan: Sync | null; day: string; sent: string[]; morning: boolean; calls: number; snap?: Snap | null; seen?: string[]; told?: string[] };
export type Msg = { title: string; body: string; tag: string; urgent: boolean };
export const empty = (): State => ({ plan: null, day: "", sent: [], morning: false, calls: 0 });
export const norm = (t: unknown) => String(t ?? "").replace(/[يى]/g, "ی").replace(/ك/g, "ک").split(/\s+/).filter(Boolean).join(" ");
/** قدم بعدی نگهبان. sleep: ثانیه تا چک بعدی؛ nap: امروز کاری نمانده یا هنوز زود است، نوبت بعدی یک ساعت دیگر؛ now: سقف زمان این اجرا پر شده */
export const START = 495, LAST = 765, AHEAD = 75;
export function next(P: Sync | null, now: Date, ran: number): { sleep: number } | "nap" | "now" {
  const t = tehran(now); if (isOff(t.day)) return "nap"; const end = Math.max(LAST, ...(P?.levels ?? []).filter((l) => P!.day === t.day || l.id.startsWith("pos:")).map((l) => l.till));
  if (t.min > end) return "nap"; if (t.min < START) return START - t.min > AHEAD ? "nap" : { sleep: Math.max(20, (START - t.min) * 60) }; if (ran > 335) return "now"; return { sleep: t.min < 538 ? 120 : t.min <= 750 ? 60 : 180 };
}
export async function tick(st: State, input: Sync | "test" | null, now: Date, prices: (() => Promise<Map<string, number> | Board>) | null, max = 90): Promise<{ st: State; out: Msg[] }> {
  const t = tehran(now), s: State = st.day === t.day ? { ...st, sent: [...st.sent], seen: [...(st.seen ?? [])] }   : { ...empty(), plan: st.plan, day: t.day, told: st.told }, out: Msg[] = [];
  if (input === "test") return { st: s, out: [{ title: "پارسیس وصل شد", body: "از این به بعد برنامه صبح و هشدارها همین‌جا می‌آید.", tag: "test", urgent: false }] };
  // برنامه تازه: هشدارهایی که امروز برای همان سطح رفته، با عوض شدن حد ضرر دوباره مجاز می‌شوند
  if (input) { const old = new Map((s.plan?.levels ?? []).map((l) => [l.id, l])); s.sent = s.sent.filter((k) => { const id = k.replace(/:(dn|up|in|out)(:(near|hit))?$/, ""), a = old.get(id), b = input.levels.find((l) => l.id === id); return !a || !b || (a.dn === b.dn && a.up === b.up && String(a.in) === String(b.in)); }); s.plan = input; }
  setMarks((s.plan?.off ?? []).map((x) => ({ ...x, src: "manual" as const })));
  const once = (k: string, m: Msg) => { if (s.told?.includes(k)) return; s.told = [...(s.told ?? []), k].slice(-120); out.push(m); };
  // خبر تعطیلی غیر آخر هفته، عصر روز قبل
  const tm = addDays(t.day, 1), ot = offInfo(tm); if (!isOff(t.day) && ot && ot.kind !== "weekend" && t.min >= 750) once("off:" + tm, { title: `فردا بورس تعطیل است: ${ot.name}`, body: `بازار ${faDate(nextWork(t.day))} باز می‌شود.`, tag: "off", urgent: false });
  // سررسید و مهلت‌ها: حتی اگر اپ چند روز باز نشده باشد. مهلتی که به روز تعطیل بخورد، جلسه قبلش خبر داده می‌شود
  if (t.min >= 495) for (const d of s.plan?.due ?? []) if ((isOff(d.day) ? prevWork(d.day) : d.day) <= t.day && d.day >= t.day) once(`due:${d.id}:${d.day}`, { title: d.title, body: d.body, tag: "due:" + d.id, urgent: d.urgent });
  if (isOff(t.day)) return { st: s, out };
  const P = s.plan?.day === t.day ? s.plan : null;
  if (!s.morning && t.min >= 495 && t.min < 600) { s.morning = true; out.push(P ? { title: P.title, body: P.body, tag: "plan", urgent: false } : { title: "برنامه امروز آماده ساخت است", body: "اپ را باز کن تا با آخرین قیمت‌ها ساخته شود. حدود یک دقیقه طول می‌کشد.", tag: "plan", urgent: false }); }
  // حد ضرر دارایی‌ها حتی اگر برنامه امروز ساخته نشده باشد پابرجاست
  const L = P ? P.levels : (s.plan?.levels ?? []).filter((l) => l.id.startsWith("pos:")), live = L.filter((l) => t.min >= l.from && t.min <= l.till);
  const eye = !!s.plan?.base && t.min >= 545 && t.min <= 750;
  if (prices && (live.length || eye) && s.calls < max) { s.calls++; const B = await prices(), q = B instanceof Map ? B : B.px;
    if (!(B instanceof Map) && B.rows.length > 300 && t.min >= 565 && t.min <= 750 && !B.rows.some((r) => r.value > 0)) { once("shut:" + t.day, { title: "امروز بورس معامله ندارد", body: `تا این ساعت هیچ نمادی معامله نشده. تا روشن شدن وضعیت، هشدار قیمت نمی‌فرستم.`, tag: "off", urgent: true }); return { st: s, out }; }
    const sent = new Set(s.sent), E: Ev[] = []; for (const l of live) { const p = q.get(norm(l.s)); if (p) E.push(...fresh(check(l, p, t.min), sent)); } s.sent = [...sent]; const U = E.filter((e) => e.urgent), R = E.filter((e) => !e.urgent); for (const e of U) out.push({ title: e.title, body: e.body, tag: e.key, urgent: true }); if (R.length > 2) out.push({ title: `${R.length} نماد به بازه یا سطح مهم رسیدند`, body: R.map((e) => `${e.title}، ${e.body}`).join("\n"), tag: "near", urgent: false }); else for (const e of R) out.push({ title: e.title, body: e.body, tag: e.key, urgent: false });
    // چشم دائم: اتفاق‌های بزرگ کل بازار و هر اتفاق مهم در دارایی خودم
    if (eye && !(B instanceof Map) && B.rows.length > 100) { const base = Object.fromEntries(Object.entries(s.plan!.base!).map(([k, v]) => [k, v * 1e6])), r = events(B.rows, base, new Set(s.plan!.mine ?? []), s.snap ?? null, t.day, t.min); s.snap = { ...r.snap, m: r.snap.m.slice(-14) }; const L = r.out.filter((x) => !s.seen?.includes(x.key) && ((x.kind === "market" && x.w >= 8) || (x.mine && x.kind !== "volume"))).slice(0, 3); for (const x of L) { (s.seen ??= []).push(x.key); out.push({ title: x.title, body: x.body, tag: x.key, urgent: x.kind === "market" && x.tone === "dn" }); } } }
  return { st: s, out };
}
