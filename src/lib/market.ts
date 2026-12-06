import { registerPlugin } from '@capacitor/core';
export interface Quote { price: number; prevClose?: number|null; dayChange?: number|null; dayChangePct?: number|null; marketTime?: string|null; exchange?: string|null; name?: string|null; points?: {t:number;c:number}[] }
export interface QuoteResult { ok: boolean; error?: string; quote?: Quote }
interface MarketDataPlugin { fetchChart(o:{symbol:string;range?:string;interval?:string}):Promise<any>; fetchMany(o:{symbols:string[];range?:string;interval?:string}):Promise<any>; search(o:{query:string}):Promise<any> }
const Market = registerPlugin<MarketDataPlugin>('MarketData');

export function isNative() { return (window as any).Capacitor?.isNativePlatform?.() ?? false; }

/** Fetch one symbol. On web (no native) returns ok:false so UI falls back to cached/manual — never fake prices. */
export async function fetchQuote(symbol: string, range = '1mo', interval = '1d'): Promise<QuoteResult> {
  if (!isNative()) return { ok: false, error: 'Market plugin unavailable on web — showing cached/manual price' };
  try {
    const r: any = await Market.fetchChart({ symbol, range, interval });
    if (r?.ok) return { ok: true, quote: { price: r.price, prevClose: r.prevClose, dayChange: r.dayChange, dayChangePct: r.dayChangePct, marketTime: r.marketTime, exchange: r.exchange, name: r.name, points: r.points } };
    return { ok: false, error: r?.error ?? 'No data for symbol' };
  } catch (e: any) { return { ok: false, error: e?.message ?? 'Network error' }; }
}

export async function searchSymbols(query: string) {
  if (!isNative()) return [];
  try { const r: any = await Market.search({ query }); return r?.results ?? []; } catch { return []; }
}

export function yahooSymbol(symbol: string, exchange: string): string {
  if (symbol.includes('.')) return symbol;
  if (exchange === 'BSE') return `${symbol}.BO`;
  if (exchange === 'NSE') return `${symbol}.NS`;
  return symbol;
}
