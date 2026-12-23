import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { Num } from "./engine/math";
const nf = (d: number) => new Intl.NumberFormat("fa-IR", { maximumFractionDigits: d, minimumFractionDigits: d });
const has = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
export const num = (v: Num | undefined, d = 0) => (has(v) ? nf(d).format(v) : "—"), rial = (v: Num | undefined) => num(has(v) ? Math.round(v) : null);
export const pct = (v: Num | undefined, d = 1, sign = true) => { if (!has(v)) return "—"; const x = Number((v * 100).toFixed(d)); return `\u2066${sign && x > 0 ? "+" : x < 0 ? "−" : ""}${nf(d).format(Math.abs(x))}٪\u2069`; };
export const tone = (v: Num | undefined) => (!has(v) || v === 0 ? "" : v > 0 ? "up" : "dn");
/** رقم‌های متن‌های موتور به فارسی و چپ‌چین؛ نام نماد دست نمی‌خورد */
export const fa = (s: string) => s.replace(/[+-]?\d[\d,]*(?:\.\d+)?%?/g, (m) => "\u2066" + m.replace(/%$/, "٪").replace(/^-/, "−").replace(/,/g, "٬").replace(/\./g, "٫").replace(/\d/g, (c) => "۰۱۲۳۴۵۶۷۸۹"[+c]) + "\u2069");
export const latin = (s: string) => s.replace(/[۰-۹]/g, (c) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(c))).replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c))).replace(/٫/g, ".").replace(/[^\d.]/g, "");
export const jdate = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("fa-IR-u-ca-persian", { timeZone: "UTC", day: "numeric", month: "short", year: "2-digit" });
export const P = ({ v, d = 1 }: { v: Num | undefined; d?: number }) => <span className={tone(v)}>{pct(v, d)}</span>;

export function useLoad<T>(f: () => Promise<T>, deps: unknown[]) {
  const [s, set] = useState<{ d: T | null; e: string | null; ok: boolean }>({ d: null, e: null, ok: false }), id = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(() => { const me = ++id.current; set((x) => ({ ...x, e: null })); f().then((d) => me === id.current && set({ d, e: null, ok: true }), (e) => me === id.current && set({ d: null, e: (e as Error).message, ok: false })); }, deps);
  useEffect(() => { run(); return () => { id.current++; }; }, [run]); return { ...s, reload: run };
}
export function Load<T>({ f, k, children }: { f: () => Promise<T>; k: unknown[]; children: (d: T, reload: () => void) => ReactNode }) {
  const r = useLoad(f, k); if (r.e) return <div className="card err"><b>داده نرسید</b><p>{r.e}</p><button className="btn" onClick={r.reload}>تلاش دوباره</button></div>;
  return r.ok ? <>{children(r.d as T, r.reload)}</> : <div aria-busy="true" aria-label="در حال دریافت">{[0, 1, 2, 3].map((i) => <div className="skel" key={i} />)}</div>;
}
export const Card = ({ title, sub, right, children }: { title?: ReactNode; sub?: ReactNode; right?: ReactNode; children: ReactNode }) => <section className="card">{(title || right) && <header><div><h2>{title}</h2>{sub && <p className="sub">{sub}</p>}</div>{right}</header>}{children}</section>;
export const Stats = ({ items }: { items: { l: string; v: ReactNode; s?: ReactNode }[] }) => <dl className="stats">{items.map((x) => <div key={x.l}><dt>{x.l}</dt><dd>{x.v}</dd>{x.s && <small>{x.s}</small>}</div>)}</dl>;
export const Seg = ({ v, set, o, label }: { v: string; set: (v: string) => void; o: [string, string][]; label: string }) => <div className="seg" role="group" aria-label={label}>{o.map(([k, l]) => <button key={k} aria-pressed={k === v} onClick={() => set(k)}>{l}</button>)}</div>;
/** ردیف دوخطی: نام و توضیح در راست، عدد اصلی و عدد دوم در چپ */
export const Row = ({ a, b, c, d, mid, foot, onClick }: { a: ReactNode; b?: ReactNode; c: ReactNode; d?: ReactNode; mid?: ReactNode; foot?: ReactNode; onClick?: () => void }) => { const x = <><span className="r-a"><b>{a}</b>{b && <small>{b}</small>}</span>{mid}<span className="r-c"><b>{c}</b>{d && <small>{d}</small>}</span>{foot && <span className="foot">{foot}</span>}</>; return onClick ? <button className={foot ? "row wrap" : "row"} onClick={onClick}>{x}</button> : <div className="row">{x}</div>; };
export function Sheet({ title, close, children, full }: { title: ReactNode; close: () => void; children: ReactNode; full?: boolean }) {
  const c = useRef(close); c.current = close;
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && history.back(), back = () => c.current(); history.pushState({ sheet: 1 }, ""); window.addEventListener("keydown", k); window.addEventListener("popstate", back); document.body.style.overflow = "hidden"; return () => { window.removeEventListener("keydown", k); window.removeEventListener("popstate", back); document.body.style.overflow = ""; }; }, []);
  return <div className="sheet-bg" onClick={() => history.back()}><div className={full ? "sheet full" : "sheet"} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}><header><h2>{title}</h2><button className="x" autoFocus aria-label="بستن" onClick={() => history.back()}>✕</button></header>{children}</div></div>;
}
export const Spark = ({ v }: { v: number[] }) => { if (v.length < 2) return <span className="spark" />; const lo = Math.min(...v), hi = Math.max(...v), r = hi - lo || 1; return <svg className="spark" viewBox="0 0 60 22" aria-hidden="true"><polyline fill="none" stroke={v[v.length - 1] >= v[0] ? "var(--up)" : "var(--dn)"} strokeWidth="1.6" points={v.map((x, i) => `${(i / (v.length - 1)) * 60},${20 - ((x - lo) / r) * 18}`).join(" ")} /></svg>; };
export function Line({ s, f, h = 180 }: { s: { n: string; c: string; d: [string, number][] }[]; f: (v: number) => string; h?: number }) {
  const [i, setI] = useState<number | null>(null), A = s[0].d; if (A.length < 2) return <p className="muted">داده کافی برای نمودار نیست.</p>;
  const at = s.map((x) => new Map(x.d)), all = s.flatMap((x) => x.d.map((p) => p[1])), lo = Math.min(...all), hi = Math.max(...all), r = hi - lo || 1, X = (k: number) => (k / (A.length - 1)) * 340, Y = (v: number) => 8 + (1 - (v - lo) / r) * (h - 16), k = i ?? A.length - 1, ix = new Map(A.map((p, j) => [p[0], j]));
  const mv = (e: React.PointerEvent<SVGSVGElement>) => { const b = e.currentTarget.getBoundingClientRect(); setI(Math.max(0, Math.min(A.length - 1, Math.round(((e.clientX - b.left) / b.width) * (A.length - 1))))); };
  return <figure className="chart"><figcaption><span className="muted">{jdate(A[k][0])}</span>{s.map((x, j) => <span key={x.n}><i style={{ background: x.c }} />{x.n} <b>{at[j].has(A[k][0]) ? f(at[j].get(A[k][0])!) : "—"}</b></span>)}</figcaption>
    <svg viewBox={`0 0 340 ${h}`} preserveAspectRatio="none" style={{ height: h }} onPointerMove={mv} onPointerDown={mv} onPointerLeave={() => setI(null)} role="img" aria-label={s.map((x) => x.n).join(" و ")}>{lo < 0 && hi > 0 && <line x1="0" x2="340" y1={Y(0)} y2={Y(0)} className="zero" />}{s.map((x) => <polyline key={x.n} fill="none" stroke={x.c} strokeWidth="1.8" vectorEffect="non-scaling-stroke" points={x.d.filter((p) => ix.has(p[0])).map((p) => `${X(ix.get(p[0])!)},${Y(p[1])}`).join(" ")} />)}<line x1={X(k)} x2={X(k)} y1="0" y2={h} className="cur" /></svg></figure>;
}
export const Field = ({ l, v, set, text }: { l: string; v: string; set: (v: string) => void; text?: boolean }) => <label className="fld"><span>{l}</span><input inputMode={text ? undefined : "decimal"} value={text || !v ? v : v.endsWith(".") ? v : Number(v).toLocaleString("fa-IR", { maximumFractionDigits: 6 })} onChange={(e) => set(text ? e.target.value : latin(e.target.value))} /></label>;
export const Range = ({ l, v, set, min, max, step, u }: { l: string; v: number; set: (v: number) => void; min: number; max: number; step: number; u: string }) => <label className="fld rng"><span>{l}<b>{num(v, step < 1 ? 1 : 0)}{u}</b></span><input type="range" min={min} max={max} step={step} value={v} onChange={(e) => set(+e.target.value)} /></label>;
