export type DataSource = 'tsetmc' | 'brsapi' | 'paste' | 'manual';

export interface OptionQuote {
  symbol: string;
  name: string;
  kind: 'call' | 'put';
  underlying: string;
  strike: number;
  /** سررسید میلادی yyyymmdd */
  expiry: string;
  daysLeft: number;
  contractSize: number;
  bid: number | null;
  ask: number | null;
  bidQty: number | null;
  askQty: number | null;
  last: number | null;
  close: number | null;
  prevClose: number | null;
  volume: number;
  openInterest: number | null;
}

export interface UnderlyingQuote {
  symbol: string;
  last: number;
  close: number | null;
  prevClose: number | null;
}

export interface Snapshot {
  source: DataSource;
  fetchedAt: number;
  options: OptionQuote[];
  underlyings: Record<string, UnderlyingQuote>;
  warnings: string[];
}
