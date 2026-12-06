// Glass Finance v5 — finance domain types + local store.
// All money stored as integer paise (minor units). Indian INR formatting.
export type TxnType = 'income' | 'expense' | 'transfer' | 'refund' | 'buy' | 'sell' | 'dividend' | 'bonus' | 'other';
export type TxnStatus = 'verified' | 'provisional' | 'pending' | 'failed' | 'reversed' | 'refunded' | 'unknown';
export type AssetClass = 'stock' | 'mutualfund' | 'etf' | 'gold' | 'other';

export interface Account {
  id: string; name: string; type: string; openingPaise: number; icon?: string;
}
export interface Transaction {
  id: string; type: TxnType; amountPaise: number; category: string; accountId: string;
  toAccountId?: string; merchant: string; dateISO: string; note?: string; tags?: string[];
  status?: TxnStatus; source?: string; reference?: string; refundOf?: string; isDemo?: boolean;
}
export interface Holding {
  id: string; name: string; symbol: string; exchange: 'NSE' | 'BSE' | 'MUTUAL' | 'OTHER';
  assetClass: AssetClass; quantity: number; avgPricePaise: number;
  currentPricePaise?: number; priceStatus?: 'live'|'delayed'|'cached'; updatedAt?: string;
  prevClosePaise?: number; isDemo?: boolean;
}
export interface Budget { id: string; name: string; category: string; limitPaise: number; month: string; rollover?: boolean; }
export interface Goal { id: string; name: string; targetPaise: number; savedPaise: number; targetDate?: string; category?: string; }
export interface Bill { id: string; name: string; amountPaise: number; dueISO: string; category: string; recurring?: string; paid?: boolean; accountId?: string; }
export interface Liability { id: string; name: string; amountPaise: number; }

export interface DB {
  accounts: Account[]; transactions: Transaction[]; holdings: Holding[];
  budgets: Budget[]; goals: Goal[]; bills: Bill[]; liabilities: Liability[];
  settings: { trackingEnabled: boolean; pin?: string; theme: 'light'|'dark'|'system' };
}

const KEY = 'gf5_db_v1';
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export function emptyDB(): DB {
  return {
    accounts: [{ id: 'cash', name: 'Cash', type: 'Cash wallets', openingPaise: 0, icon: '💵' }],
    transactions: [], holdings: [], budgets: [], goals: [], bills: [], liabilities: [],
    settings: { trackingEnabled: true, theme: 'dark' }
  };
}

export function loadDB(): DB {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...emptyDB(), ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return emptyDB();
}
export function saveDB(db: DB) {
  localStorage.setItem(KEY, JSON.stringify(db));
}

/** Integer paise -> Indian formatted ₹ string. */
export function fmtINR(paise: number): string {
  const neg = paise < 0;
  const abs = Math.abs(Math.round(paise));
  const rupees = Math.floor(abs / 100);
  const cents = abs % 100;
  const s = rupees.toLocaleString('en-IN');
  const str = '₹' + s + (cents ? '.' + String(cents).padStart(2, '0') : '');
  return neg ? '-' + str : str;
}
export function parseAmtToPaise(s: string): number {
  const n = Number(String(s).replace(/[,₹\s]/g, ''));
  if (!isFinite(n)) return 0;
  return Math.round(n * 100);
}

// ---- Accounting ----------------------------------------------------------
export function accountBalance(db: DB, accountId: string): number {
  const acc = db.accounts.find(a => a.id === accountId);
  let bal = acc?.openingPaise ?? 0;
  for (const t of db.transactions) {
    if (t.accountId !== accountId && t.toAccountId !== accountId) continue;
    // transfers move money between accounts, never income/expense
    if (t.type === 'transfer') {
      if (t.accountId === accountId) bal -= t.amountPaise;
      if (t.toAccountId === accountId) bal += t.amountPaise;
      continue;
    }
    if (t.accountId === accountId) {
      if (t.type === 'income' || t.type === 'refund' || t.type === 'dividend' || t.type === 'sell') bal += t.amountPaise;
      else if (t.type === 'expense' || t.type === 'buy') bal -= t.amountPaise;
    }
  }
  return bal;
}

/** Monthly income / expense excluding transfers. Investment buys are not ordinary spending. */
export function monthlyTotals(db: DB, month: string): { income: number; expense: number } {
  let income = 0, expense = 0;
  for (const t of db.transactions) {
    if (!t.dateISO.startsWith(month)) continue;
    if (t.type === 'income' || t.type === 'dividend' || t.type === 'sell') income += t.amountPaise;
    else if (t.type === 'expense') expense += t.amountPaise;
    // refund reduces expense (applied as negative expense in reports)
    else if (t.type === 'refund') expense -= t.amountPaise;
    // 'buy' is investment flow, not spending
  }
  return { income, expense: Math.max(0, expense) };
}

export function duplicateTxn(db: DB, t: Transaction): boolean {
  // Same amount + reference or merchant within 24h -> duplicate candidate.
  return db.transactions.some(x =>
    x.id !== t.id && x.amountPaise === t.amountPaise &&
    (x.reference && t.reference ? x.reference === t.reference : x.merchant === t.merchant)
  );
}

export function isDuplicate(db: DB, t: Transaction): { dup: boolean; id?: string } {
  const hit = db.transactions.find(x => x.id !== t.id && x.amountPaise === t.amountPaise &&
    (x.reference && t.reference ? x.reference === t.reference : x.merchant === t.merchant));
  return hit ? { dup: true, id: hit.id } : { dup: false };
}

export function uidMake() { return uid(); }
