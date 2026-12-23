// یک نوبت پایش: برنامه تازه را می‌گیرد، صبح خبر می‌دهد و در ساعت بازار قیمت‌ها را با سطح‌ها می‌سنجد.
import { Ev, Sync, check, fresh, tehran } from "../src/engine/alerts";
export type State = { plan: Sync | null; day: string; sent: string[]; morning: boolean; calls: number };
export type Msg = { title: string; body: string; tag: string; urgent: boolean };
export const empty = (): State => ({ plan: null, day: "", sent: [], morning: false, calls: 0 });
export const norm = (t: unknown) => String(t ?? "").replace(/[يى]/g, "ی").replace(/ك/g, "ک").split(/\s+/).filter(Boolean).join(" ");
export async function tick(st: State, input: Sync | "test" | null, now: Date, prices: (() => Promise<Map<string, number>>) | null, max = 90): Promise<{ st: State; out: Msg[] }> {
  const t = tehran(now), s: State = st.day === t.day ? { ...st, sent: [...st.sent] } : { ...empty(), plan: st.plan, day: t.day }, out: Msg[] = [];
  if (input === "test") return { st: s, out: [{ title: "پارسیس وصل شد", body: "از این به بعد برنامه صبح و هشدارها همین‌جا می‌آید.", tag: "test", urgent: false }] };
  // برنامه تازه: هشدارهایی که امروز برای همان سطح رفته، با عوض شدن حد ضرر دوباره مجاز می‌شوند
  if (input) { const old = new Map((s.plan?.levels ?? []).map((l) => [l.id, l])); s.sent = s.sent.filter((k) => { const id = k.replace(/:(dn|up|in|out)(:(near|hit))?$/, ""), a = old.get(id), b = input.levels.find((l) => l.id === id); return !a || !b || (a.dn === b.dn && a.up === b.up && String(a.in) === String(b.in)); }); s.plan = input; }
  if (t.dow === 4 || t.dow === 5) return { st: s, out };
  const P = s.plan?.day === t.day ? s.plan : null;
  if (!s.morning && t.min >= 495 && t.min < 600) { s.morning = true; out.push(P ? { title: P.title, body: P.body, tag: "plan", urgent: false } : { title: "برنامه امروز آماده ساخت است", body: "اپ را باز کن تا با آخرین قیمت‌ها ساخته شود. حدود یک دقیقه طول می‌کشد.", tag: "plan", urgent: false }); }
  // حد ضرر دارایی‌ها حتی اگر برنامه امروز ساخته نشده باشد پابرجاست
  const L = P ? P.levels : (s.plan?.levels ?? []).filter((l) => l.id.startsWith("pos:")), live = L.filter((l) => t.min >= l.from && t.min <= l.till);
  if (prices && live.length && s.calls < max) { s.calls++; const q = await prices(), sent = new Set(s.sent), E: Ev[] = []; for (const l of live) { const p = q.get(norm(l.s)); if (p) E.push(...fresh(check(l, p, t.min), sent)); } s.sent = [...sent]; const U = E.filter((e) => e.urgent), R = E.filter((e) => !e.urgent); for (const e of U) out.push({ title: e.title, body: e.body, tag: e.key, urgent: true }); if (R.length > 2) out.push({ title: `${R.length} نماد به بازه یا سطح مهم رسیدند`, body: R.map((e) => `${e.title}، ${e.body}`).join("\n"), tag: "near", urgent: false }); else for (const e of R) out.push({ title: e.title, body: e.body, tag: e.key, urgent: false }); }
  return { st: s, out };
}
