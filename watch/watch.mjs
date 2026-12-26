// watch/run.ts
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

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
async function vapid(endpoint, app, pub, prv, now2 = Date.now()) {
  const h = b64(E.encode(JSON.stringify({ typ: "JWT", alg: "ES256" }))), c = b64(E.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now2 / 1e3) + 12 * 3600, sub: app }))), k = await S.importKey("jwk", { kty: prv.kty, crv: prv.crv, x: prv.x, y: prv.y, d: prv.d }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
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
  const u = un64(t), p2 = new Uint8Array(await S.decrypt({ name: "AES-GCM", iv: B(u.slice(0, 12)) }, await aes(key, "decrypt"), B(u.slice(12))));
  return JSON.parse(new TextDecoder().decode(await gz(p2, "d")));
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
  const p2 = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value])), day2 = `${p2.year}-${p2.month}-${p2.day}`;
  return { day: day2, min: +p2.hour * 60 + +p2.minute, dow: (/* @__PURE__ */ new Date(day2 + "T00:00:00Z")).getUTCDay() };
};

// src/engine/events.ts
var f2 = (x, d = 0) => x.toLocaleString("fa-IR", { maximumFractionDigits: d });
var p = (x) => `\u2066${x > 0 ? "+" : x < 0 ? "\u2212" : ""}${f2(Math.abs(x) * 100, 1)}\u066A\u2069`;
var H = (x) => `${f2(x / 1e10, x >= 1e11 ? 0 : 1)} \u0645\u06CC\u0644\u06CC\u0627\u0631\u062F \u062A\u0648\u0645\u0627\u0646`;
var qstate = (r) => r.max && r.bid && r.bid >= r.max && !r.ask ? 1 : r.min && r.ask && r.ask <= r.min && !r.bid ? -1 : 0;
var frac = (min) => Math.min(1, Math.max(0.06, ((min - 540) / 210) ** 0.8 || 0.06));
function now(R, base, min) {
  const S2 = R.filter((r) => r.stock && r.value > 0 && base[r.s]), n = S2.length || 1;
  let b = 0, s = 0, nb = 0, ns = 0, v = 0;
  for (const r of S2) {
    v += r.value;
    if (r.rb !== null && r.rs !== null) {
      b += r.rb;
      s += r.rs;
      nb += r.nb ?? 0;
      ns += r.ns ?? 0;
    }
  }
  return { min, n: S2.length, up: S2.filter((r) => r.last > r.prev).length / n, chg: S2.reduce((a, r) => a + r.last / r.prev - 1, 0) / n, bq: S2.filter((r) => qstate(r) > 0).length / n, sq: S2.filter((r) => qstate(r) < 0).length / n, val: v, net: b - s, pw: nb && ns && s ? b / nb / (s / ns) : 1 };
}
function events(R, base, mine, was, day2, min) {
  const P = was?.day === day2 ? was : null, out = [], M = now(R, base, min), q = {}, k = frac(min), gap2 = P ? min - P.min : 0, add = (key, s, kind, title, body, tone, w) => {
    const m2 = !!s && mine.has(s);
    out.push({ key, at: min, s, kind, title, body, tone, w: m2 ? w + 5 : w, mine: m2 });
  };
  for (const r of R) {
    const b = base[r.s];
    if (!b && !mine.has(r.s)) continue;
    const st = qstate(r), o = P?.q[r.s];
    q[r.s] = [r.last, r.value, st];
    if (!(r.value > 0)) continue;
    const ch = r.last / r.prev - 1, big = Math.min(2, Math.log10(Math.max(1, (b ?? 1e10) / 1e10)));
    if (o && o[2] !== st) {
      if (st === 1) add(`q+:${r.s}`, r.s, "queue", `${r.s} \u0635\u0641 \u062E\u0631\u06CC\u062F \u0634\u062F`, `\u0642\u06CC\u0645\u062A ${f2(r.last)}\u060C ${p(ch)}.`, "up", 2 + big);
      else if (st === -1) add(`q-:${r.s}`, r.s, "queue", `${r.s} \u0635\u0641 \u0641\u0631\u0648\u0634 \u0634\u062F`, `\u0642\u06CC\u0645\u062A ${f2(r.last)}\u060C ${p(ch)}. \u062E\u0631\u0648\u062C \u0633\u062E\u062A \u0645\u06CC\u200C\u0634\u0648\u062F.`, "dn", 2.5 + big);
      else if (o[2] === 1) add(`qx+:${r.s}`, r.s, "queue", `\u0635\u0641 \u062E\u0631\u06CC\u062F ${r.s} \u0631\u06CC\u062E\u062A`, `\u0642\u06CC\u0645\u062A ${f2(r.last)}\u060C ${p(ch)}. \u062E\u0631\u06CC\u062F\u0627\u0631\u0647\u0627 \u0639\u0642\u0628 \u0646\u0634\u0633\u062A\u0646\u062F.`, "dn", 3 + big);
      else add(`qx-:${r.s}`, r.s, "queue", `\u0635\u0641 \u0641\u0631\u0648\u0634 ${r.s} \u062C\u0645\u0639 \u0634\u062F`, `\u0642\u06CC\u0645\u062A ${f2(r.last)}\u060C ${p(ch)}. \u067E\u0648\u0644 \u0648\u0627\u0631\u062F \u0634\u062F\u0647 \u0627\u0633\u062A.`, "up", 3 + big);
    }
    if (o && o[0] > 0 && gap2 <= 12) {
      const j = r.last / o[0] - 1;
      if (Math.abs(j) >= 0.015) add(`j${j > 0 ? "+" : "-"}:${r.s}:${Math.floor(min / 30)}`, r.s, "jump", `${r.s} ${j > 0 ? "\u067E\u0631\u06CC\u062F" : "\u0627\u0641\u062A\u0627\u062F"}: ${p(j)} \u062F\u0631 ${f2(Math.max(1, Math.round(gap2)))} \u062F\u0642\u06CC\u0642\u0647`, `\u0627\u0632 ${f2(o[0])} \u0628\u0647 ${f2(r.last)}.`, j > 0 ? "up" : "dn", 1.5 + big + Math.abs(j) * 40);
    }
    if (b && min >= 550) {
      const x = r.value / (b * k);
      for (const L2 of [8, 5, 3]) if (x >= L2 && r.value > 0.35 * b) {
        add(`v${L2}:${r.s}`, r.s, "volume", `\u062D\u062C\u0645 ${r.s} \u062D\u062F\u0648\u062F ${f2(x, 1)} \u0628\u0631\u0627\u0628\u0631 \u0645\u0639\u0645\u0648\u0644`, `${H(r.value)} \u062A\u0627 \u0627\u06CC\u0646 \u0633\u0627\u0639\u062A\u060C \u0642\u06CC\u0645\u062A ${p(ch)}.${Math.abs(ch) < 7e-3 ? " \u0642\u06CC\u0645\u062A \u062A\u06A9\u0627\u0646 \u0646\u062E\u0648\u0631\u062F\u0647\u061B \u06CC\u06A9 \u0637\u0631\u0641 \u062F\u0627\u0631\u062F \u0628\u06CC\u200C\u0635\u062F\u0627 \u062C\u0645\u0639 \u06CC\u0627 \u062E\u0627\u0644\u06CC \u0645\u06CC\u200C\u06A9\u0646\u062F." : ""}`, ch >= 0 ? "up" : "dn", 1 + L2 / 3 + big);
        break;
      }
    }
    if (b && r.rb !== null && r.rs !== null && r.nb && r.ns && min >= 555 && r.value > 0.2 * b) {
      const net = (r.rb - r.rs) / r.value, pw = r.rs ? r.rb / r.nb / (r.rs / r.ns) : 1;
      if (net > 0.25 && pw > 2) add(`m+:${r.s}`, r.s, "money", `\u0648\u0631\u0648\u062F \u067E\u0648\u0644 \u062F\u0631\u0634\u062A \u0628\u0647 ${r.s}`, `\u062E\u0627\u0644\u0635 \u062D\u0642\u06CC\u0642\u06CC ${H(r.rb - r.rs)}\u060C \u0642\u062F\u0631\u062A \u062E\u0631\u06CC\u062F\u0627\u0631 ${f2(pw, 1)}\u060C \u0642\u06CC\u0645\u062A ${p(ch)}.`, "up", 2 + big + Math.min(2, pw / 2));
      else if (net < -0.25 && pw < 0.5) add(`m-:${r.s}`, r.s, "money", `\u062E\u0631\u0648\u062C \u067E\u0648\u0644 \u062F\u0631\u0634\u062A \u0627\u0632 ${r.s}`, `\u062E\u0627\u0644\u0635 \u062D\u0642\u06CC\u0642\u06CC ${H(r.rs - r.rb)} \u0645\u0646\u0641\u06CC\u060C \u0642\u062F\u0631\u062A \u062E\u0631\u06CC\u062F\u0627\u0631 ${f2(pw, 1)}\u060C \u0642\u06CC\u0645\u062A ${p(ch)}.`, "dn", 2 + big + Math.min(2, 1 / Math.max(0.2, pw) / 2));
    }
  }
  const L = P?.m ?? [], old = [...L].reverse().find((x) => min - x.min >= 12 && min - x.min <= 45);
  if (M.n >= 40 && old && old.n >= 40) {
    const du = M.up - old.up, dsq = M.sq - old.sq, dn = (M.net - old.net) / Math.max(1, M.val - old.val), slot = Math.floor(min / 40);
    if (du <= -0.18) add(`mk-:${slot}`, null, "market", "\u0628\u0627\u0632\u0627\u0631 \u0646\u0627\u06AF\u0647\u0627\u0646 \u0636\u0639\u06CC\u0641 \u0634\u062F", `\u0633\u0647\u0645\u200C\u0647\u0627\u06CC \u0645\u062B\u0628\u062A \u0627\u0632 ${f2(old.up * 100)}\u066A \u0628\u0647 ${f2(M.up * 100)}\u066A \u0631\u0633\u06CC\u062F\u0646\u062F.`, "dn", 9);
    if (du >= 0.18) add(`mk+:${slot}`, null, "market", "\u0628\u0627\u0632\u0627\u0631 \u0646\u0627\u06AF\u0647\u0627\u0646 \u0642\u0648\u06CC \u0634\u062F", `\u0633\u0647\u0645\u200C\u0647\u0627\u06CC \u0645\u062B\u0628\u062A \u0627\u0632 ${f2(old.up * 100)}\u066A \u0628\u0647 ${f2(M.up * 100)}\u066A \u0631\u0633\u06CC\u062F\u0646\u062F.`, "up", 8);
    if (dsq >= 0.08) add(`msq:${slot}`, null, "market", "\u0635\u0641\u200C\u0647\u0627\u06CC \u0641\u0631\u0648\u0634 \u0632\u06CC\u0627\u062F \u0645\u06CC\u200C\u0634\u0648\u0646\u062F", `\u0627\u0632 ${f2(old.sq * 100)}\u066A \u0628\u0647 ${f2(M.sq * 100)}\u066A \u0633\u0647\u0645\u200C\u0647\u0627. \u0627\u06AF\u0631 \u0642\u0635\u062F \u062E\u0631\u0648\u062C \u062F\u0627\u0631\u06CC\u060C \u062F\u06CC\u0631 \u0646\u06A9\u0646.`, "dn", 10);
    if (dn < -0.12 && M.val > old.val * 1.05) add(`mf-:${slot}`, null, "market", "\u062E\u0631\u0648\u062C \u0633\u0646\u06AF\u06CC\u0646 \u067E\u0648\u0644 \u062D\u0642\u06CC\u0642\u06CC", `\u062F\u0631 ${f2(min - old.min)} \u062F\u0642\u06CC\u0642\u0647 ${H(old.net - M.net)} \u0627\u0632 \u0633\u0647\u0627\u0645 \u0628\u06CC\u0631\u0648\u0646 \u0631\u0641\u062A.`, "dn", 9);
    if (dn > 0.12 && M.val > old.val * 1.05) add(`mf+:${slot}`, null, "market", "\u0648\u0631\u0648\u062F \u0633\u0646\u06AF\u06CC\u0646 \u067E\u0648\u0644 \u062D\u0642\u06CC\u0642\u06CC", `\u062F\u0631 ${f2(min - old.min)} \u062F\u0642\u06CC\u0642\u0647 ${H(M.net - old.net)} \u0648\u0627\u0631\u062F \u0633\u0647\u0627\u0645 \u0634\u062F.`, "up", 8);
  }
  const avg = Object.values(base).reduce((a, b) => a + b, 0) * k;
  if (M.n >= 40 && avg && min >= 570) {
    const x = R.reduce((a, r) => a + (r.stock && base[r.s] ? r.value : 0), 0) / avg;
    if (x > 1.7) add("mv", null, "market", `\u0627\u0631\u0632\u0634 \u0645\u0639\u0627\u0645\u0644\u0627\u062A \u0628\u0627\u0632\u0627\u0631 ${f2(x, 1)} \u0628\u0631\u0627\u0628\u0631 \u0645\u0639\u0645\u0648\u0644`, Math.abs(M.chg) < 4e-3 ? "\u0648\u0644\u06CC \u0642\u06CC\u0645\u062A\u200C\u0647\u0627 \u062A\u06A9\u0627\u0646 \u0646\u0645\u06CC\u200C\u062E\u0648\u0631\u0646\u062F\u061B \u062C\u0627\u0628\u0647\u200C\u062C\u0627\u06CC\u06CC \u0645\u0634\u06A9\u0648\u06A9 \u0627\u0633\u062A." : `\u0645\u06CC\u0627\u0646\u06AF\u06CC\u0646 \u062A\u063A\u06CC\u06CC\u0631 \u0633\u0647\u0645\u200C\u0647\u0627 ${p(M.chg)}.`, M.chg < 4e-3 ? "dn" : "up", 7);
  }
  if (M.n >= 40 && M.sq > 0.3) add("msq30", null, "market", "\u0628\u06CC\u0634 \u0627\u0632 \u06F3\u06F0\u066A \u0633\u0647\u0645\u200C\u0647\u0627 \u0635\u0641 \u0641\u0631\u0648\u0634\u200C\u0627\u0646\u062F", "\u0628\u0627\u0632\u0627\u0631 \u062F\u0631 \u062D\u0627\u0644 \u0642\u0641\u0644 \u0634\u062F\u0646 \u0627\u0633\u062A.", "dn", 11);
  const m = L.length && min - L[L.length - 1].min < 4 ? L : [...L, M].slice(-60);
  return { snap: { day: day2, min, q, m }, out: out.sort((a, b) => b.w - a.w) };
}

// src/engine/calendar.ts
var DAY = 864e5;
var at = (d) => Date.parse(d + "T00:00:00Z");
var iso = (t) => new Date(t).toISOString().slice(0, 10);
var addDays = (d, n) => iso(at(d) + n * DAY);
var gap = (a, b) => Math.round((at(b) - at(a)) / DAY);
var dow = (d) => new Date(at(d)).getUTCDay();
var MONTHS = ["\u0641\u0631\u0648\u0631\u062F\u06CC\u0646", "\u0627\u0631\u062F\u06CC\u0628\u0647\u0634\u062A", "\u062E\u0631\u062F\u0627\u062F", "\u062A\u06CC\u0631", "\u0645\u0631\u062F\u0627\u062F", "\u0634\u0647\u0631\u06CC\u0648\u0631", "\u0645\u0647\u0631", "\u0622\u0628\u0627\u0646", "\u0622\u0630\u0631", "\u062F\u06CC", "\u0628\u0647\u0645\u0646", "\u0627\u0633\u0641\u0646\u062F"];
var WEEK = ["\u0634\u0646\u0628\u0647", "\u06CC\u06A9\u0634\u0646\u0628\u0647", "\u062F\u0648\u0634\u0646\u0628\u0647", "\u0633\u0647\u200C\u0634\u0646\u0628\u0647", "\u0686\u0647\u0627\u0631\u0634\u0646\u0628\u0647", "\u067E\u0646\u062C\u0634\u0646\u0628\u0647", "\u062C\u0645\u0639\u0647"];
var weekday = (d) => WEEK[(dow(d) + 1) % 7];
var div = (a, b) => Math.floor(a / b);
function toJ(d) {
  const [y0, m0, d0] = d.split("-").map(Number), G = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334], y2 = m0 > 2 ? y0 + 1 : y0;
  let n = 355666 + 365 * y0 + div(y2 + 3, 4) - div(y2 + 99, 100) + div(y2 + 399, 400) + d0 + G[m0 - 1], jy = -1595 + 33 * div(n, 12053);
  n %= 12053;
  jy += 4 * div(n, 1461);
  n %= 1461;
  if (n > 365) {
    jy += div(n - 1, 365);
    n = (n - 1) % 365;
  }
  return n < 186 ? [jy, 1 + div(n, 31), 1 + n % 31] : [jy, 7 + div(n - 186, 30), 1 + (n - 186) % 30];
}
function fromJ(y, m, d) {
  let g = addDays(`${y + 621}-03-20`, (m <= 7 ? (m - 1) * 31 : (m - 7) * 30 + 186) + d - 1);
  for (let k = -1; k < 3; k++) {
    const x = addDays(g, k), j = toJ(x);
    if (j[0] === y && j[1] === m && j[2] === d) return x;
  }
  throw new Error("\u062A\u0627\u0631\u06CC\u062E \u0634\u0645\u0633\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631");
}
var faDate = (d) => {
  const [, m, x] = toJ(d);
  return `${weekday(d)} ${x.toLocaleString("fa-IR")} ${MONTHS[m - 1]}`;
};
var SOLAR = [[1, 1, "\u0646\u0648\u0631\u0648\u0632"], [1, 2, "\u0646\u0648\u0631\u0648\u0632"], [1, 3, "\u0646\u0648\u0631\u0648\u0632"], [1, 4, "\u0646\u0648\u0631\u0648\u0632"], [1, 12, "\u0631\u0648\u0632 \u062C\u0645\u0647\u0648\u0631\u06CC \u0627\u0633\u0644\u0627\u0645\u06CC"], [1, 13, "\u0631\u0648\u0632 \u0637\u0628\u06CC\u0639\u062A"], [3, 14, "\u0631\u062D\u0644\u062A \u0627\u0645\u0627\u0645 \u062E\u0645\u06CC\u0646\u06CC"], [3, 15, "\u0642\u06CC\u0627\u0645 \u06F1\u06F5 \u062E\u0631\u062F\u0627\u062F"], [11, 22, "\u067E\u06CC\u0631\u0648\u0632\u06CC \u0627\u0646\u0642\u0644\u0627\u0628"], [12, 29, "\u0645\u0644\u06CC \u0634\u062F\u0646 \u0635\u0646\u0639\u062A \u0646\u0641\u062A"]];
var LUNAR = [[1, 9, "\u062A\u0627\u0633\u0648\u0639\u0627"], [1, 10, "\u0639\u0627\u0634\u0648\u0631\u0627"], [2, 20, "\u0627\u0631\u0628\u0639\u06CC\u0646"], [2, 28, "\u0631\u062D\u0644\u062A \u067E\u06CC\u0627\u0645\u0628\u0631 \u0648 \u0634\u0647\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u062D\u0633\u0646 (\u0639)"], [2, 30, "\u0634\u0647\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u0631\u0636\u0627 (\u0639)"], [3, 8, "\u0634\u0647\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u062D\u0633\u0646 \u0639\u0633\u06A9\u0631\u06CC (\u0639)"], [3, 17, "\u0645\u06CC\u0644\u0627\u062F \u067E\u06CC\u0627\u0645\u0628\u0631 \u0648 \u0627\u0645\u0627\u0645 \u0635\u0627\u062F\u0642 (\u0639)"], [6, 3, "\u0634\u0647\u0627\u062F\u062A \u062D\u0636\u0631\u062A \u0632\u0647\u0631\u0627 (\u0633)"], [7, 13, "\u0648\u0644\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u0639\u0644\u06CC (\u0639) \u0648 \u0631\u0648\u0632 \u067E\u062F\u0631"], [7, 27, "\u0645\u0628\u0639\u062B"], [8, 15, "\u0646\u06CC\u0645\u0647 \u0634\u0639\u0628\u0627\u0646"], [9, 21, "\u0634\u0647\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u0639\u0644\u06CC (\u0639)"], [10, 1, "\u0639\u06CC\u062F \u0641\u0637\u0631"], [10, 2, "\u062A\u0639\u0637\u06CC\u0644\u06CC \u0639\u06CC\u062F \u0641\u0637\u0631"], [10, 25, "\u0634\u0647\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u0635\u0627\u062F\u0642 (\u0639)"], [12, 10, "\u0639\u06CC\u062F \u0642\u0631\u0628\u0627\u0646"], [12, 18, "\u0639\u06CC\u062F \u063A\u062F\u06CC\u0631"]];
var N = (k) => LUNAR.find((x) => x[2].includes(k))[2];
var FIX = {
  1405: [[1, 25, N("\u0634\u0647\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u0635\u0627\u062F\u0642")], [3, 6, "\u0639\u06CC\u062F \u0642\u0631\u0628\u0627\u0646"], [3, 14, "\u0639\u06CC\u062F \u063A\u062F\u06CC\u0631 \u0648 \u0631\u062D\u0644\u062A \u0627\u0645\u0627\u0645 \u062E\u0645\u06CC\u0646\u06CC"], [4, 3, "\u062A\u0627\u0633\u0648\u0639\u0627"], [4, 4, "\u0639\u0627\u0634\u0648\u0631\u0627"], [5, 13, "\u0627\u0631\u0628\u0639\u06CC\u0646"], [5, 21, N("\u0631\u062D\u0644\u062A \u067E\u06CC\u0627\u0645\u0628\u0631")], [5, 22, N("\u0627\u0645\u0627\u0645 \u0631\u0636\u0627")], [5, 30, N("\u0639\u0633\u06A9\u0631\u06CC")], [6, 8, N("\u0645\u06CC\u0644\u0627\u062F")], [8, 22, N("\u0632\u0647\u0631\u0627")], [10, 2, N("\u0648\u0644\u0627\u062F\u062A")], [10, 16, "\u0645\u0628\u0639\u062B"], [11, 4, "\u0646\u06CC\u0645\u0647 \u0634\u0639\u0628\u0627\u0646"], [12, 9, N("\u0634\u0647\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u0639\u0644\u06CC")], [12, 19, "\u0639\u06CC\u062F \u0641\u0637\u0631"], [12, 20, "\u062A\u0639\u0637\u06CC\u0644\u06CC \u0639\u06CC\u062F \u0641\u0637\u0631"]],
  1406: [[1, 14, N("\u0634\u0647\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u0635\u0627\u062F\u0642")], [2, 27, "\u0639\u06CC\u062F \u0642\u0631\u0628\u0627\u0646"], [3, 4, "\u0639\u06CC\u062F \u063A\u062F\u06CC\u0631"], [3, 24, "\u062A\u0627\u0633\u0648\u0639\u0627"], [3, 25, "\u0639\u0627\u0634\u0648\u0631\u0627"], [5, 3, "\u0627\u0631\u0628\u0639\u06CC\u0646"], [5, 11, N("\u0631\u062D\u0644\u062A \u067E\u06CC\u0627\u0645\u0628\u0631")], [5, 12, N("\u0627\u0645\u0627\u0645 \u0631\u0636\u0627")], [5, 20, N("\u0639\u0633\u06A9\u0631\u06CC")], [5, 29, N("\u0645\u06CC\u0644\u0627\u062F")], [8, 11, N("\u0632\u0647\u0631\u0627")], [9, 21, N("\u0648\u0644\u0627\u062F\u062A")], [10, 5, "\u0645\u0628\u0639\u062B"], [10, 23, "\u0646\u06CC\u0645\u0647 \u0634\u0639\u0628\u0627\u0646"], [11, 28, N("\u0634\u0647\u0627\u062F\u062A \u0627\u0645\u0627\u0645 \u0639\u0644\u06CC")], [12, 8, "\u0639\u06CC\u062F \u0641\u0637\u0631"], [12, 9, "\u062A\u0639\u0637\u06CC\u0644\u06CC \u0639\u06CC\u062F \u0641\u0637\u0631"]]
};
var fmt = null;
var hijri = (d) => {
  fmt ??= new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { timeZone: "UTC", month: "numeric", day: "numeric" });
  const p2 = Object.fromEntries(fmt.formatToParts(at(d) - DAY).map((x) => [x.type, +x.value]));
  return [p2.month, p2.day];
};
var years = /* @__PURE__ */ new Map();
function yearOff(y, calc = false) {
  const c = calc ? void 0 : years.get(y);
  if (c) return c;
  const M = /* @__PURE__ */ new Map(), put = (d, name, kind) => {
    const o = M.get(d);
    M.set(d, { kind: o?.kind === "official" ? "official" : kind, name: o && !name.includes(o.name) ? `${o.name}\u060C ${name}` : name });
  };
  for (const [m, d, n] of SOLAR) put(fromJ(y, m, d), n, "official");
  if (FIX[y] && !calc) for (const [m, d, n] of FIX[y]) put(fromJ(y, m, d), n, "official");
  else {
    const a = fromJ(y, 1, 1), n = gap(a, fromJ(y + 1, 1, 1));
    for (let i = 0; i < n; i++) {
      const d = addDays(a, i), [m, x] = hijri(d);
      for (const [lm, ld, name] of LUNAR) if (lm === m && (ld === x || ld === 30 && x === 29 && hijri(addDays(d, 1))[1] === 1)) put(d, name, "likely");
    }
  }
  if (!calc) years.set(y, M);
  return M;
}
var marks = /* @__PURE__ */ new Map();
var RANK = (m) => m.src === "manual" ? 4 : m.src === "board" && !m.off ? 3 : m.src === "tsetmc" ? 2 : 1;
function setMarks(L) {
  marks = /* @__PURE__ */ new Map();
  for (const m of L) {
    const o = marks.get(m.day);
    if (!o || RANK(m) >= RANK(o)) marks.set(m.day, m);
  }
}
var KNOWN = { "2026-12-22": "\u062A\u0639\u0637\u06CC\u0644\u06CC \u0633\u0631\u0627\u0633\u0631\u06CC \u0628\u0627 \u0645\u0635\u0648\u0628\u0647 \u062F\u0648\u0644\u062A" };
function offInfo(d) {
  const m = marks.get(d);
  if (KNOWN[d] && m?.src !== "manual") return { kind: "sudden", name: KNOWN[d] };
  if (m) return m.off ? { kind: m.src === "manual" ? "manual" : "sudden", name: m.text } : null;
  const h = yearOff(toJ(d)[0]).get(d);
  if (h && h.kind === "official") return h;
  const w = dow(d);
  if (w === 4 || w === 5) return h ? h : { kind: "weekend", name: "\u0622\u062E\u0631 \u0647\u0641\u062A\u0647" };
  return h ?? null;
}
var isOff = (d) => offInfo(d) !== null;
var nextWork = (d) => {
  let x = addDays(d, 1), k = 0;
  while (isOff(x) && k++ < 200) x = addDays(x, 1);
  return x;
};
var prevWork = (d, n = 1) => {
  let x = d, k = 0;
  while (n > 0 && k++ < 400) {
    x = addDays(x, -1);
    if (!isOff(x)) n--;
  }
  return x;
};

// watch/core.ts
var empty = () => ({ plan: null, day: "", sent: [], morning: false, calls: 0 });
var norm = (t) => String(t ?? "").replace(/[يى]/g, "\u06CC").replace(/ك/g, "\u06A9").split(/\s+/).filter(Boolean).join(" ");
var START = 495;
var LAST = 765;
var AHEAD = 75;
function next(P, now2, ran) {
  const t = tehran(now2);
  if (isOff(t.day)) return "nap";
  const end = Math.max(LAST, ...(P?.levels ?? []).filter((l) => P.day === t.day || l.id.startsWith("pos:")).map((l) => l.till));
  if (t.min > end) return "nap";
  if (t.min < START) return START - t.min > AHEAD ? "nap" : { sleep: Math.max(20, (START - t.min) * 60) };
  if (ran > 335) return "now";
  return { sleep: t.min < 538 ? 120 : t.min <= 750 ? 60 : 180 };
}
async function tick(st, input, now2, prices, max = 90) {
  const t = tehran(now2), s = st.day === t.day ? { ...st, sent: [...st.sent], seen: [...st.seen ?? []] } : { ...empty(), plan: st.plan, day: t.day, told: st.told }, out = [];
  if (input === "test") return { st: s, out: [{ title: "\u067E\u0627\u0631\u0633\u06CC\u0633 \u0648\u0635\u0644 \u0634\u062F", body: "\u0627\u0632 \u0627\u06CC\u0646 \u0628\u0647 \u0628\u0639\u062F \u0628\u0631\u0646\u0627\u0645\u0647 \u0635\u0628\u062D \u0648 \u0647\u0634\u062F\u0627\u0631\u0647\u0627 \u0647\u0645\u06CC\u0646\u200C\u062C\u0627 \u0645\u06CC\u200C\u0622\u06CC\u062F.", tag: "test", urgent: false }] };
  if (input) {
    const old = new Map((s.plan?.levels ?? []).map((l) => [l.id, l]));
    s.sent = s.sent.filter((k) => {
      const id = k.replace(/:(dn|up|in|out)(:(near|hit))?$/, ""), a = old.get(id), b = input.levels.find((l) => l.id === id);
      return !a || !b || a.dn === b.dn && a.up === b.up && String(a.in) === String(b.in);
    });
    s.plan = input;
  }
  setMarks((s.plan?.off ?? []).map((x) => ({ ...x, src: "manual" })));
  const once2 = (k, m) => {
    if (s.told?.includes(k)) return;
    s.told = [...s.told ?? [], k].slice(-120);
    out.push(m);
  };
  const tm = addDays(t.day, 1), ot = offInfo(tm);
  if (!isOff(t.day) && ot && ot.kind !== "weekend" && t.min >= 750) once2("off:" + tm, { title: `\u0641\u0631\u062F\u0627 \u0628\u0648\u0631\u0633 \u062A\u0639\u0637\u06CC\u0644 \u0627\u0633\u062A: ${ot.name}`, body: `\u0628\u0627\u0632\u0627\u0631 ${faDate(nextWork(t.day))} \u0628\u0627\u0632 \u0645\u06CC\u200C\u0634\u0648\u062F.`, tag: "off", urgent: false });
  if (t.min >= 495) {
    for (const d of s.plan?.due ?? []) if ((isOff(d.day) ? prevWork(d.day) : d.day) <= t.day && d.day >= t.day) once2(`due:${d.id}:${d.day}`, { title: d.title, body: d.body, tag: "due:" + d.id, urgent: d.urgent });
  }
  if (isOff(t.day)) return { st: s, out };
  const P = s.plan?.day === t.day ? s.plan : null;
  if (!s.morning && t.min >= 495 && t.min < 600) {
    s.morning = true;
    out.push(P ? { title: P.title, body: P.body, tag: "plan", urgent: false } : { title: "\u0628\u0631\u0646\u0627\u0645\u0647 \u0627\u0645\u0631\u0648\u0632 \u0622\u0645\u0627\u062F\u0647 \u0633\u0627\u062E\u062A \u0627\u0633\u062A", body: "\u0627\u067E \u0631\u0627 \u0628\u0627\u0632 \u06A9\u0646 \u062A\u0627 \u0628\u0627 \u0622\u062E\u0631\u06CC\u0646 \u0642\u06CC\u0645\u062A\u200C\u0647\u0627 \u0633\u0627\u062E\u062A\u0647 \u0634\u0648\u062F. \u062D\u062F\u0648\u062F \u06CC\u06A9 \u062F\u0642\u06CC\u0642\u0647 \u0637\u0648\u0644 \u0645\u06CC\u200C\u06A9\u0634\u062F.", tag: "plan", urgent: false });
  }
  const L = P ? P.levels : (s.plan?.levels ?? []).filter((l) => l.id.startsWith("pos:")), live = L.filter((l) => t.min >= l.from && t.min <= l.till);
  const eye = !!s.plan?.base && t.min >= 545 && t.min <= 750;
  if (prices && (live.length || eye) && s.calls < max) {
    s.calls++;
    const B2 = await prices(), q = B2 instanceof Map ? B2 : B2.px;
    if (!(B2 instanceof Map) && B2.rows.length > 300 && t.min >= 565 && t.min <= 750 && !B2.rows.some((r) => r.value > 0)) {
      once2("shut:" + t.day, { title: "\u0627\u0645\u0631\u0648\u0632 \u0628\u0648\u0631\u0633 \u0645\u0639\u0627\u0645\u0644\u0647 \u0646\u062F\u0627\u0631\u062F", body: `\u062A\u0627 \u0627\u06CC\u0646 \u0633\u0627\u0639\u062A \u0647\u06CC\u0686 \u0646\u0645\u0627\u062F\u06CC \u0645\u0639\u0627\u0645\u0644\u0647 \u0646\u0634\u062F\u0647. \u062A\u0627 \u0631\u0648\u0634\u0646 \u0634\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A\u060C \u0647\u0634\u062F\u0627\u0631 \u0642\u06CC\u0645\u062A \u0646\u0645\u06CC\u200C\u0641\u0631\u0633\u062A\u0645.`, tag: "off", urgent: true });
      return { st: s, out };
    }
    const sent = new Set(s.sent), E2 = [];
    for (const l of live) {
      const p2 = q.get(norm(l.s));
      if (p2) E2.push(...fresh(check(l, p2, t.min), sent));
    }
    s.sent = [...sent];
    const U = E2.filter((e) => e.urgent), R = E2.filter((e) => !e.urgent);
    for (const e of U) out.push({ title: e.title, body: e.body, tag: e.key, urgent: true });
    if (R.length > 2) out.push({ title: `${R.length} \u0646\u0645\u0627\u062F \u0628\u0647 \u0628\u0627\u0632\u0647 \u06CC\u0627 \u0633\u0637\u062D \u0645\u0647\u0645 \u0631\u0633\u06CC\u062F\u0646\u062F`, body: R.map((e) => `${e.title}\u060C ${e.body}`).join("\n"), tag: "near", urgent: false });
    else for (const e of R) out.push({ title: e.title, body: e.body, tag: e.key, urgent: false });
    if (eye && !(B2 instanceof Map) && B2.rows.length > 100) {
      const base = Object.fromEntries(Object.entries(s.plan.base).map(([k, v]) => [k, v * 1e6])), r = events(B2.rows, base, new Set(s.plan.mine ?? []), s.snap ?? null, t.day, t.min);
      s.snap = { ...r.snap, m: r.snap.m.slice(-14) };
      const L2 = r.out.filter((x) => !s.seen?.includes(x.key) && (x.kind === "market" && x.w >= 8 || x.mine && x.kind !== "volume")).slice(0, 3);
      for (const x of L2) {
        (s.seen ??= []).push(x.key);
        out.push({ title: x.title, body: x.body, tag: x.key, urgent: x.kind === "market" && x.tone === "dn" });
      }
    }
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
    const N2 = (v) => Number(v) || 0, Z = (v) => Number(v) || null;
    return { px: new Map(rows.map((x) => [norm(x.l18), N2(x.pl) || N2(x.pc)])), rows: rows.filter((x) => N2(x.py) > 0).map((x) => {
      const last = N2(x.pl) || N2(x.pc), c2 = N2(x.Buy_CountI) + N2(x.Sell_CountI) > 0;
      return { s: norm(x.l18), last, prev: N2(x.py), value: N2(x.tval), max: Z(x.tmax), min: Z(x.tmin), bid: Z(x.pd1), ask: Z(x.po1), rb: c2 ? N2(x.Buy_I_Volume) * last : null, rs: c2 ? N2(x.Sell_I_Volume) * last : null, nb: c2 ? N2(x.Buy_CountI) : null, ns: c2 ? N2(x.Sell_CountI) : null, stock: true };
    }) };
  } finally {
    clearTimeout(t);
  }
}
var mate = null;
try {
  const t = process.env.PARSIS_LINK2;
  if (t) mate = JSON.parse(new TextDecoder().decode(un64(t)));
} catch {
  console.log("second device unreadable");
}
var second = async (m) => {
  const s = await Promise.race([send(mate, m).catch(() => 0), new Promise((r) => setTimeout(() => r(0), 15e3).unref())]);
  if (s < 200 || s >= 300) console.log(`second device push status ${s}`);
  return s >= 200 && s < 300;
};
var said = "";
async function once(data2) {
  if (!raw) {
    console.log("not linked yet");
    return null;
  }
  const L = JSON.parse(new TextDecoder().decode(un64(raw)));
  if (process.env.PARSIS_TEST === "1") {
    const m = (await tick(empty(), "test", /* @__PURE__ */ new Date(), null)).out[0], s = await send(L, m).catch((e) => {
      console.log("network " + String(e?.cause?.code ?? "").slice(0, 20));
      return 0;
    });
    console.log(`test push status ${s}`);
    if (mate && await second(m)) console.log("second device ok");
    if (s < 200 || s >= 300) process.exitCode = 1;
    return null;
  }
  let st = empty();
  if (existsSync(F)) try {
    st = await open_(readFileSync(F, "utf8"), L.key);
  } catch {
    console.log("state reset");
  }
  let inp = null;
  if (data2) try {
    inp = await open_(data2, L.key);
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
  } : null, process.argv[2] ? 700 : 90);
  let ok = 0, bad = 0;
  for (const m of r.out) {
    const s = await send(L, m).catch(() => 0);
    s >= 200 && s < 300 ? ok++ : bad++;
    if (s < 200 || s >= 300) console.log(`push status ${s}`);
    if (mate) await second(m);
  }
  mkdirSync(".state", { recursive: true });
  writeFileSync(F, await seal(r.st, L.key));
  const line = `sent ${ok}, failed ${bad}, ${L.brs ? err ? "prices unavailable" : "prices ok" : "no price key"}`;
  if (line !== said || ok || bad) console.log(line);
  said = line;
  if (bad) process.exitCode = 1;
  return r.st;
}
async function day() {
  const t0 = Date.now(), nap = Number(process.env.PARSIS_NAP) || 0;
  let stop = false, wake = () => {
  };
  for (const k of ["SIGINT", "SIGTERM"]) process.on(k, () => {
    stop = true;
    wake();
  });
  let send_ = data, st = null;
  for (; ; ) {
    try {
      st = await once(send_);
      if (!st) return;
      send_ = "";
    } catch {
      console.log("retry");
    }
    if (stop) return;
    const n = next(st?.plan ?? null, /* @__PURE__ */ new Date(), (Date.now() - t0) / 6e4);
    if (typeof n === "string") {
      if (n === "nap" && nap && t0 - nap < 20 * 6e4) {
        console.log("nap has no wait timer; chain stopped");
        return;
      }
      console.log("next " + n);
      if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `next=${n}
at=${Date.now()}
`);
      return;
    }
    await new Promise((r) => {
      const t = setTimeout(r, n.sleep * 1e3);
      wake = () => {
        clearTimeout(t);
        r();
      };
    });
    if (stop) return;
  }
}
var mode = process.argv[2];
if (mode === "day") await day();
else if (mode === "loop") for (; ; ) {
  await once(data).catch(() => console.log("retry"));
  await new Promise((r) => setTimeout(r, 3e4));
}
else await once(data);
