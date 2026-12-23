import type { Kind, Num } from "./math";
/** یک ردیف بازار (سهم یا صندوق)، ریال */
export type Row = { symbol: string; name: string; ins: string; sector: string; stock: boolean; last: number; close: number; prev: number; volume: number; value: number;
  /** نقدشوندگی مبنا: ارزش معاملات آخرین جلسه کامل (اول صبح و بیرون از ساعت بازار، value امروز صفر یا ناقص است) */ liq?: number; mcap: Num; nav: Num;
  max: Num; min: Num; pe: Num; bid: Num; ask: Num; bidVol: Num; askVol: Num; b5: Num; a5: Num; rb: Num; rs: Num; nb: Num; ns: Num; lb: Num; ls: Num };
export type Tape = { power: Num; per_buy: Num; per_sell: Num; real_net: Num; real_net_pct: Num; legal_net: Num; spread: Num; imbalance: Num; bid: Num; ask: Num; ask_vol: Num; bid_vol: Num };
export type Opt = { symbol: string; underlying: string; kind: Kind; strike: number; expiry: string; days_left: number; size: number; bid: Num; ask: Num; bidVol: Num; askVol: Num; value: number; oi: number; last: number;
  spot: number; uaAsk: Num; uaBlocked: boolean; ins?: string; etf: boolean; premium: Num; iv: Num; delta: Num };
export type Block = { name: string; v: Num; why: string };
export type Position = { id: number; symbol: string; kind: "stock" | "gold" | "fund" | "option"; cls?: string; side: 1 | -1; qty: number; size: number; price: number; opened: string; stop: Num; target: Num; t1?: number; note: string; status: "open" | "closed"; close_price?: number; closed?: string };
