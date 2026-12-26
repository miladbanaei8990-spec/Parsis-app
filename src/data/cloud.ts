// اتصال اعلان: اشتراک Push گوشی + کلید گیت‌هاب محدود به همین مخزن (فقط Actions و Secrets).
import { blake2b } from "blakejs"; import nacl from "tweetnacl";
import type { Sync } from "../engine/alerts"; import { lsGet, lsSet, settings } from "./db"; import { Link, b64, newVapid, seal, un64 } from "./webpush";
export type Cloud = { token: string; key: string; pub: string; prv: JsonWebKey | null; hash: string; at: number; brs: boolean };
const NONE: Cloud = { token: "", key: "", pub: "", prv: null, hash: "", at: 0, brs: false }; export const cloud = (): Cloud => ({ ...NONE, ...lsGet<Partial<Cloud>>("cloud", {}) }); const put = (c: Partial<Cloud>) => lsSet("cloud", { ...cloud(), ...c });
export const repo = (): { owner: string; name: string } => { const h = location.hostname; return h.endsWith(".github.io") ? { owner: h.split(".")[0], name: location.pathname.split("/")[1] } : { owner: "miladbanaei8990-spec", name: "Parsis-app" }; };
export const tokenUrl = () => { const r = repo(); return `https://github.com/settings/personal-access-tokens/new?name=Parsis+alerts&description=Alerts+for+${r.name}&target_name=${r.owner}&expires_in=366&actions=write&secrets=write`; };
/** رمز گیت‌هاب برای Secret: جعبه مهرشده libsodium */
export function sealedBox(msg: Uint8Array, pk: Uint8Array): Uint8Array { const e = nacl.box.keyPair(), n = blake2b(new Uint8Array([...e.publicKey, ...pk]), undefined, 24), c = nacl.box(msg, n, pk, e.secretKey); return new Uint8Array([...e.publicKey, ...c]); }
async function gh(token: string, method: string, path: string, body?: unknown): Promise<any> {
  const r = repo(); let x: Response; try { x = await fetch(`https://api.github.com/repos/${r.owner}/${r.name}${path}`, { method, headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" }, body: body ? JSON.stringify(body) : undefined }); } catch { throw new Error("به گیت‌هاب وصل نشدم. اینترنت را چک کن و دوباره بزن."); }
  if (x.status === 401) throw new Error("کلید گیت‌هاب نامعتبر یا منقضی است."); if (x.status === 403 || x.status === 404) throw new Error(`کلید به این مخزن دسترسی ندارد. موقع ساختن، «Only select repositories» را بزن و ${r.name} را انتخاب کن.`); if (!x.ok) throw new Error(`گیت‌هاب پاسخ ${x.status} داد.`); return x.status === 204 ? null : x.json().catch(() => null);
}
export const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
export const permission = () => ("Notification" in window ? Notification.permission : "denied");
const std64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
export async function connect(tokenIn: string): Promise<void> {
  const token = tokenIn.trim(); if (!/^github_pat_\w+$/.test(token)) throw new Error("کلید باید با github_pat_ شروع شود."); if (!supported()) throw new Error("این مرورگر اعلان ندارد. در آیفون، اپ باید از آیکن صفحه اصلی باز شود.");
  if ((await Notification.requestPermission()) !== "granted") throw new Error("اجازه اعلان داده نشد. از تنظیمات گوشی، اعلان پارسیس را روشن کن.");
  await gh(token, "GET", "/actions/workflows/watch.yml"); let c = cloud(); if (!c.prv || !c.key) { const v = await newVapid(); c = { ...c, ...v, key: b64(crypto.getRandomValues(new Uint8Array(32))) }; }
  const reg = await navigator.serviceWorker.ready, old = await reg.pushManager.getSubscription(); if (old && (!old.options.applicationServerKey || b64(new Uint8Array(old.options.applicationServerKey)) !== c.pub)) await old.unsubscribe(); let sub: PushSubscription; try { sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: un64(c.pub) as unknown as BufferSource }); } catch { throw new Error("گوشی نتوانست سرویس اعلان را فعال کند. در اندروید یک بار با فیلترشکن امتحان کن."); }
  const brs = settings().brsKey, L: Link = { sub: sub.toJSON() as Link["sub"], pub: c.pub, prv: c.prv!, key: c.key, brs, app: location.origin + location.pathname }, pk = await gh(token, "GET", "/actions/secrets/public-key");
  await gh(token, "PUT", "/actions/secrets/PARSIS_LINK", { encrypted_value: std64(sealedBox(new TextEncoder().encode(b64(new TextEncoder().encode(JSON.stringify(L)))), Uint8Array.from(atob(pk.key), (x) => x.charCodeAt(0)))), key_id: pk.key_id });
  put({ ...c, token, brs: !!brs, hash: "" }); await gh(token, "PUT", "/actions/workflows/watch.yml/enable"); put({ hash: "" }); await test();
}
const dispatch = async (o: Sync) => { const c = cloud(); await gh(c.token, "POST", "/actions/workflows/watch.yml/dispatches", { ref: "main", inputs: { data: await seal(o, c.key) } }); };
/** آزمایش در صف جدا اجرا می‌شود تا فرستادن برنامه جایش را نگیرد */
export const test = async () => { await gh(cloud().token, "POST", "/actions/workflows/watch.yml/dispatches", { ref: "main", inputs: { test: "1" } }); };
export type Run = { at: number; kind: "plan" | "auto" | "test"; state: "ok" | "bad" | "wait" | "on" | "nap" | "skip" };
export async function runs(): Promise<Run[]> { const c = cloud(); if (!c.token) return []; const j = await gh(c.token, "GET", "/actions/workflows/watch.yml/runs?per_page=6"); return (j.workflow_runs as any[]).map((r) => ({ at: Date.parse(r.created_at), kind: /test$/.test(r.display_title) ? "test" : /plan$/.test(r.display_title) ? "plan" : "auto", state: r.status === "in_progress" ? "on" : r.status === "waiting" ? "nap" : r.status !== "completed" ? "wait" : r.conclusion === "success" ? "ok" : r.conclusion === "cancelled" ? "skip" : "bad" })); }
export async function disconnect(): Promise<void> { const c = cloud(); lsSet("cloud", {}); await (await navigator.serviceWorker?.ready)?.pushManager.getSubscription().then((s) => s?.unsubscribe()); if (c.token) { await gh(c.token, "PUT", "/actions/workflows/watch.yml/disable").catch(() => null); await gh(c.token, "DELETE", "/actions/secrets/PARSIS_LINK").catch(() => null); } }
/** وقتی برنامه یا سطح‌ها عوض شده باشد، یا هر دو ساعت یک بار (گاهی گیت‌هاب اجرای منتظر را دور می‌اندازد) */
export async function sync(s: Sync): Promise<boolean> { const c = cloud(); if (!c.token) return false; const h = JSON.stringify([s.day, s.body, s.levels.map((l) => [l.id, l.dn, l.up, l.in]), s.due, s.off, s.mine, Object.keys(s.base ?? {}).length > 0]); if (h === c.hash && Date.now() - c.at < 2 * 3600_000) return false; await gh(c.token, "PUT", "/actions/workflows/watch.yml/enable"); await dispatch(s); put({ hash: h, at: Date.now() }); return true; }
