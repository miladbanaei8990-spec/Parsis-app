// رمزنگاری مشترک گوشی و پایشگر: Web Push (RFC 8291 و VAPID) و بسته رمزشده برنامه. فقط WebCrypto.
const E = new TextEncoder(), S = globalThis.crypto?.subtle, cat = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
export const b64 = (u: Uint8Array) => { let s = ""; for (const x of u) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
export const un64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
export type Sub = { endpoint: string; keys: { p256dh: string; auth: string } };
export type Link = { sub: Sub; pub: string; prv: JsonWebKey; key: string; brs: string; app: string };
/** دستگاه دوم: فقط نشانی اعلان خودش؛ نه برنامه را می‌خواند، نه به گیت‌هاب دسترسی دارد */
export type Mate = Pick<Link, "sub" | "pub" | "prv" | "app">;
const MARK = "parsis2.";
export const mateCode = (m: Mate): string => MARK + b64(E.encode(JSON.stringify(m)));
export function readMate(t: string): Mate {
  const x = t.replace(/\s+/g, ""), i = x.indexOf(MARK); let m: Mate | null = null; try { m = i < 0 ? null : (JSON.parse(new TextDecoder().decode(un64(x.slice(i + MARK.length)))) as Mate); } catch { m = null; }
  if (!m?.sub?.endpoint?.startsWith("https://") || !m.sub.keys?.p256dh || !m.sub.keys.auth || !m.pub || !m.prv?.d) throw new Error("این کد کامل نیست. در دستگاه دوم «کپی کد» را بزن و همه‌اش را همین‌جا بچسبان."); return { sub: m.sub, pub: m.pub, prv: m.prv, app: m.app };
}
const B = (u: Uint8Array) => u as unknown as BufferSource;
export async function newVapid(): Promise<{ pub: string; prv: JsonWebKey }> { const k = await S.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]); return { pub: b64(new Uint8Array(await S.exportKey("raw", k.publicKey))), prv: await S.exportKey("jwk", k.privateKey) }; }
export async function vapid(endpoint: string, app: string, pub: string, prv: JsonWebKey, now = Date.now()): Promise<string> {
  const h = b64(E.encode(JSON.stringify({ typ: "JWT", alg: "ES256" }))), c = b64(E.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: app }))), k = await S.importKey("jwk", { kty: prv.kty, crv: prv.crv, x: prv.x, y: prv.y, d: prv.d }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  return `vapid t=${h}.${c}.${b64(new Uint8Array(await S.sign({ name: "ECDSA", hash: "SHA-256" }, k, B(E.encode(`${h}.${c}`)))))}, k=${pub}`;
}
const hkdf = async (salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, n: number) => new Uint8Array(await S.deriveBits({ name: "HKDF", hash: "SHA-256", salt: B(salt), info: B(info) }, await S.importKey("raw", B(ikm), "HKDF", false, ["deriveBits"]), n * 8));
/** بدنه aes128gcm؛ salt و کلید موقت فقط برای آزمون با بردار استاندارد از بیرون داده می‌شوند */
export async function encrypt(text: string, sub: Sub, salt = crypto.getRandomValues(new Uint8Array(16)), eph?: CryptoKeyPair): Promise<Uint8Array> {
  const ec = { name: "ECDH", namedCurve: "P-256" }, me = eph ?? ((await S.generateKey(ec, true, ["deriveBits"])) as CryptoKeyPair), ua = un64(sub.keys.p256dh), as = new Uint8Array(await S.exportKey("raw", me.publicKey)), sec = new Uint8Array(await S.deriveBits({ name: "ECDH", public: await S.importKey("raw", B(ua), ec, false, []) }, me.privateKey, 256));
  const ikm = await hkdf(un64(sub.keys.auth), sec, cat(E.encode("WebPush: info\0"), ua, as), 32), cek = await hkdf(salt, ikm, E.encode("Content-Encoding: aes128gcm\0"), 16), iv = await hkdf(salt, ikm, E.encode("Content-Encoding: nonce\0"), 12);
  const ct = new Uint8Array(await S.encrypt({ name: "AES-GCM", iv: B(iv) }, await S.importKey("raw", B(cek), "AES-GCM", false, ["encrypt"]), B(cat(E.encode(text), new Uint8Array([2]))))); return cat(salt, new Uint8Array([0, 0, 16, 0, as.length]), as, ct);
}
export async function send(L: Mate, msg: { title: string; body: string; tag?: string; urgent?: boolean; url?: string }): Promise<number> {
  const body = await encrypt(JSON.stringify({ ...msg, title: msg.title.slice(0, 120), body: msg.body.slice(0, 900) }), L.sub); const r = await fetch(L.sub.endpoint, { method: "POST", headers: { Authorization: await vapid(L.sub.endpoint, L.app, L.pub, L.prv), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "7200", Urgency: "high" }, body: B(body) as BodyInit }); return r.status;
}
// ---------- بسته برنامه (AES-GCM با کلیدی که فقط گوشی و راز مخزن دارند) ----------
const aes = (k: string, u: KeyUsage) => S.importKey("raw", B(un64(k)), "AES-GCM", false, [u]);
const gz = async (u: Uint8Array, m: "c" | "d") => new Uint8Array(await new Response(new Blob([B(u) as BlobPart]).stream().pipeThrough(m === "c" ? new CompressionStream("gzip") : new DecompressionStream("gzip"))).arrayBuffer());
export async function seal(o: unknown, key: string): Promise<string> { const iv = crypto.getRandomValues(new Uint8Array(12)); return b64(cat(iv, new Uint8Array(await S.encrypt({ name: "AES-GCM", iv: B(iv) }, await aes(key, "encrypt"), B(await gz(E.encode(JSON.stringify(o)), "c")))))); }
export async function open_<T>(t: string, key: string): Promise<T> { const u = un64(t), p = new Uint8Array(await S.decrypt({ name: "AES-GCM", iv: B(u.slice(0, 12)) }, await aes(key, "decrypt"), B(u.slice(12)))); return JSON.parse(new TextDecoder().decode(await gz(p, "d"))) as T; }
