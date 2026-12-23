// watch/run.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

// src/data/webpush.ts
var E = new TextEncoder();
var S = globalThis.crypto?.subtle;
var cat = (...a) => {
  const o = new Uint8Array(a.reduce((s, x) => s + x.length, 0));
  let i = 0;
  for (const x of a) {
    o.set(x, i);
    i += x.length;
  }
  return o;
};
var b64 = (u) => {
  let s = "";
  for (const x of u) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
var un64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
var B = (u) => u;
async function vapid(endpoint, app, pub, prv, now = Date.now()) {
  const h = b64(E.encode(JSON.stringify({ typ: "JWT", alg: "ES256" }))), c = b64(E.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1e3) + 12 * 3600, sub: app }))), k = await S.importKey("jwk", { kty: prv.kty, crv: prv.crv, x: prv.x, y: prv.y, d: prv.d }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  return `vapid t=${h}.${c}.${b64(new Uint8Array(await S.sign({ name: "ECDSA", hash: "SHA-256" }, k, B(E.encode(`${h}.${c}`)))))}, k=${pub}`;
}
var hkdf = async (salt, ikm, info, n) => new Uint8Array(await S.deriveBits({ name: "HKDF", hash: "SHA-256", salt: B(salt), info: B(info) }, await S.importKey("raw", B(ikm), "HKDF", false, ["deriveBits"]), n * 8));
async function encrypt(text, sub, salt = crypto.getRandomValues(new Uint8Array(16)), eph) {
  const ec = { name: "ECDH", namedCurve: "P-256" }, me = eph ?? await S.generateKey(ec, true, ["deriveBits"]), ua = un64(sub.keys.p256dh), as = new Uint8Array(await S.exportKey("raw", me.publicKey)), sec = new Uint8Array(await S.deriveBits({ name: "ECDH", public: await S.importKey("raw", B(ua), ec, false, []) }, me.privateKey, 256));
  const ikm = await hkdf(un64(sub.keys.auth), sec, cat(E.encode("WebPush: info\0"), ua, as), 32), cek = await hkdf(salt, ikm, E.encode("Content-Encoding: aes128gcm\0"), 16), iv = await hkdf(salt, ikm, E.encode("Content-Encoding: nonce\0"), 12);
  const ct = new Uint8Array(await S.encrypt({ name: "AES-GCM", iv: B(iv) }, await S.importKey("raw", B(cek), "AES-GCM", false, ["encrypt"]), B(cat(E.encode(text), new Uint8Array([2])))));
  return cat(salt, new Uint8Array([0, 0, 16, 0, as.length]), as, ct);
}
async function send(L, msg) {
  const body = await encrypt(JSON.stringify({ ...msg, title: msg.title.slice(0, 120), body: msg.body.slice(0, 900) }), L.sub);
  const r = await fetch(L.sub.endpoint, { method: "POST", headers: { Authorization: await vapid(L.sub.endpoint, L.app, L.pub, L.prv), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "7200", Urgency: "high" }, body: B(body) });
  return r.status;
}
var aes = (k, u) => S.importKey("raw", B(un64(k)), "AES-GCM", false, [u]);
var gz = async (u, m) => new Uint8Array(await new Response(new Blob([B(u)]).stream().pipeThrough(m === "c" ? new CompressionStream("gzip") : new DecompressionStream("gzip"))).arrayBuffer());
async function seal(o, key) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return b64(cat(iv, new Uint8Array(await S.encrypt({ name: "AES-GCM", iv: B(iv) }, await aes(key, "encrypt"), B(await gz(E.encode(JSON.stringify(o)), "c"))))));
}
async function open_(t, key) {
  const u = un64(t), p = new Uint8Array(await S.decrypt({ name: "AES-GCM", iv: B(u.slice(0, 12)) }, await aes(key, "decrypt"), B(u.slice(12))));
  return JSON.parse(new TextDecoder().decode(await gz(p, "d")));
}

// src/engine/alerts.ts
var f = (x) => Math.round(x).toLocaleString("fa-IR");
function check(L, price, min) {
  if (!(price > 0) || min < L.from || min > L.till) return [];
  const out = [], add = (k, title, body, urgent) => out.push({ key: `${L.id}:${k}`, title, body, urgent });
  if (L.dn !== null) {
    if (price <= L.dn) add("dn:hit", `${L.s}: ${L.dnL}`, `\u0642\u06CC\u0645\u062A ${f(price)} \u0634\u062F \u0648 \u0628\u0647 ${f(L.dn)} \u0631\u0633\u06CC\u062F.`, true);
    else if (price <= L.dn * (1 + L.near)) add("dn:near", `${L.s} \u0646\u0632\u062F\u06CC\u06A9 ${L.dnL}`, `\u0642\u06CC\u0645\u062A ${f(price)}\u060C ${L.dnL} ${f(L.dn)}.`, false);
  }
  if (L.up !== null) {
    if (price >= L.up) add("up:hit", `${L.s}: ${L.upL}`, `\u0642\u06CC\u0645\u062A ${f(price)} \u0634\u062F \u0648 \u0628\u0647 ${f(L.up)} \u0631\u0633\u06CC\u062F.`, true);
    else if (price >= L.up * (1 - L.near)) add("up:near", `${L.s} \u0646\u0632\u062F\u06CC\u06A9 ${L.upL}`, `\u0642\u06CC\u0645\u062A ${f(price)}\u060C ${L.upL} ${f(L.up)}.`, false);
  }
  if (L.in && price >= L.in[0] && price <= L.in[1]) add("in", `${L.s}: ${L.inL}`, `\u0642\u06CC\u0645\u062A ${f(price)}\u060C \u0628\u0627\u0632\u0647 ${f(L.in[0])} \u062A\u0627 ${f(L.in[1])}.`, false);
  if (L.in && (price < L.in[0] || price > L.in[1])) out.push({ key: `${L.id}:out`, title: "", body: "", urgent: false, silent: true });
  return out;
}
function fresh(E2, sent) {
  return E2.filter((e) => {
    if (sent.has(e.key)) return false;
    if (e.silent) {
      sent.add(e.key);
      return false;
    }
    if (e.key.endsWith(":in") && !sent.has(e.key.replace(/:in$/, ":out"))) return false;
    if (e.key.endsWith(":near") && sent.has(e.key.replace(":near", ":hit"))) return false;
    sent.add(e.key);
    return true;
  });
}
var tehran = (d = /* @__PURE__ */ new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value])), day = `${p.year}-${p.month}-${p.day}`;
  return { day, min: +p.hour * 60 + +p.minute, dow: (/* @__PURE__ */ new Date(day + "T00:00:00Z")).getUTCDay() };
};

// watch/core.ts
var empty = () => ({ plan: null, day: "", sent: [], morning: false, calls: 0 });
var norm = (t) => String(t ?? "").replace(/[يى]/g, "\u06CC").replace(/ك/g, "\u06A9").split(/\s+/).filter(Boolean).join(" ");
async function tick(st, input, now, prices, max = 90) {
  const t = tehran(now), s = st.day === t.day ? { ...st, sent: [...st.sent] } : { ...empty(), plan: st.plan, day: t.day }, out = [];
  if (input === "test") return { st: s, out: [{ title: "\u067E\u0627\u0631\u0633\u06CC\u0633 \u0648\u0635\u0644 \u0634\u062F", body: "\u0627\u0632 \u0627\u06CC\u0646 \u0628\u0647 \u0628\u0639\u062F \u0628\u0631\u0646\u0627\u0645\u0647 \u0635\u0628\u062D \u0648 \u0647\u0634\u062F\u0627\u0631\u0647\u0627 \u0647\u0645\u06CC\u0646\u200C\u062C\u0627 \u0645\u06CC\u200C\u0622\u06CC\u062F.", tag: "test", urgent: false }] };
  if (input) {
    const old = new Map((s.plan?.levels ?? []).map((l) => [l.id, l]));
    s.sent = s.sent.filter((k) => {
      const id = k.replace(/:(dn|up|in|out)(:(near|hit))?$/, ""), a = old.get(id), b = input.levels.find((l) => l.id === id);
      return !a || !b || a.dn === b.dn && a.up === b.up && String(a.in) === String(b.in);
    });
    s.plan = input;
  }
  if (t.dow === 4 || t.dow === 5) return { st: s, out };
  const P = s.plan?.day === t.day ? s.plan : null;
  if (!s.morning && t.min >= 495 && t.min < 600) {
    s.morning = true;
    out.push(P ? { title: P.title, body: P.body, tag: "plan", urgent: false } : { title: "\u0628\u0631\u0646\u0627\u0645\u0647 \u0627\u0645\u0631\u0648\u0632 \u0622\u0645\u0627\u062F\u0647 \u0633\u0627\u062E\u062A \u0627\u0633\u062A", body: "\u0627\u067E \u0631\u0627 \u0628\u0627\u0632 \u06A9\u0646 \u062A\u0627 \u0628\u0627 \u0622\u062E\u0631\u06CC\u0646 \u0642\u06CC\u0645\u062A\u200C\u0647\u0627 \u0633\u0627\u062E\u062A\u0647 \u0634\u0648\u062F. \u062D\u062F\u0648\u062F \u06CC\u06A9 \u062F\u0642\u06CC\u0642\u0647 \u0637\u0648\u0644 \u0645\u06CC\u200C\u06A9\u0634\u062F.", tag: "plan", urgent: false });
  }
  const L = P ? P.levels : (s.plan?.levels ?? []).filter((l) => l.id.startsWith("pos:")), live = L.filter((l) => t.min >= l.from && t.min <= l.till);
  if (prices && live.length && s.calls < max) {
    s.calls++;
    const q = await prices(), sent = new Set(s.sent), E2 = [];
    for (const l of live) {
      const p = q.get(norm(l.s));
      if (p) E2.push(...fresh(check(l, p, t.min), sent));
    }
    s.sent = [...sent];
    const U = E2.filter((e) => e.urgent), R = E2.filter((e) => !e.urgent);
    for (const e of U) out.push({ title: e.title, body: e.body, tag: e.key, urgent: true });
    if (R.length > 2) out.push({ title: `${R.length} \u0646\u0645\u0627\u062F \u0628\u0647 \u0628\u0627\u0632\u0647 \u06CC\u0627 \u0633\u0637\u062D \u0645\u0647\u0645 \u0631\u0633\u06CC\u062F\u0646\u062F`, body: R.map((e) => `${e.title}\u060C ${e.body}`).join("\n"), tag: "near", urgent: false });
    else for (const e of R) out.push({ title: e.title, body: e.body, tag: e.key, urgent: false });
  }
  return { st: s, out };
}

// watch/run.ts
var F = ".state/state.bin";
var raw = process.env.PARSIS_LINK ?? "";
var data = process.env.PARSIS_DATA ?? "";
async function brs(key) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 4e4);
  try {
    const r = await fetch(`https://Api.BrsApi.ir/Tsetmc/AllSymbols.php?key=${encodeURIComponent(key)}`, { signal: c.signal });
    if (!r.ok) throw new Error("brs " + r.status);
    const j = await r.json(), rows = Array.isArray(j) ? j : j.data ?? [];
    return new Map(rows.map((x) => [norm(x.l18), Number(x.pl) || Number(x.pc) || 0]));
  } finally {
    clearTimeout(t);
  }
}
async function once() {
  if (!raw) {
    console.log("not linked yet");
    return;
  }
  const L = JSON.parse(new TextDecoder().decode(un64(raw)));
  if (process.env.PARSIS_TEST === "1") {
    const m = (await tick(empty(), "test", /* @__PURE__ */ new Date(), null)).out[0], s = await send(L, m).catch((e) => {
      console.log("network " + String(e?.cause?.code ?? "").slice(0, 20));
      return 0;
    });
    console.log(`test push status ${s}`);
    if (s < 200 || s >= 300) process.exitCode = 1;
    return;
  }
  let st = empty();
  if (existsSync(F)) try {
    st = await open_(readFileSync(F, "utf8"), L.key);
  } catch {
    console.log("state reset");
  }
  let inp = null;
  if (data) try {
    inp = await open_(data, L.key);
  } catch {
    console.log("payload rejected");
  }
  let err = "";
  const r = await tick(st, inp, /* @__PURE__ */ new Date(), L.brs ? async () => {
    try {
      return await brs(L.brs);
    } catch (e) {
      err = e.message.slice(0, 20);
      return /* @__PURE__ */ new Map();
    }
  } : null, process.argv[2] === "loop" ? 480 : 90);
  let ok = 0, bad = 0;
  for (const m of r.out) {
    const s = await send(L, m).catch(() => 0);
    s >= 200 && s < 300 ? ok++ : bad++;
    if (s < 200 || s >= 300) console.log(`push status ${s}`);
  }
  mkdirSync(".state", { recursive: true });
  writeFileSync(F, await seal(r.st, L.key));
  console.log(`sent ${ok}, failed ${bad}${err ? ", prices unavailable" : ""}`);
  if (bad) process.exitCode = 1;
}
if (process.argv[2] === "loop") for (; ; ) {
  await once().catch(() => console.log("retry"));
  await new Promise((r) => setTimeout(r, 3e4));
}
else await once();
