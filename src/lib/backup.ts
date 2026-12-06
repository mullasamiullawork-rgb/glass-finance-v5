import { Capacitor } from '@capacitor/core';
import type { DB } from './finance';

export function exportJSON(db: DB): string { return JSON.stringify({ app: 'glass-finance-v5', exportedAt: new Date().toISOString(), db }, null, 2); }
export function exportCSV(db: DB): string {
  const rows = [['date','type','amount','category','account','merchant','note','status','reference']];
  for (const t of db.transactions) rows.push([t.dateISO, t.type, (t.amountPaise/100).toFixed(2), t.category, t.accountId, t.merchant, t.note ?? '', t.status ?? '', t.reference ?? '']);
  return rows.map(r => r.map(c => `"${String(c).replace(/"/g,'""')}"`).join(',')).join('\n');
}
export function parseImport(text: string): DB | null {
  const t = text.trim();
  if (t.startsWith('{')) { try { const j = JSON.parse(t); if (j.db) return j.db; if (j.accounts) return j; } catch { return null; } }
  // CSV import
  const lines = t.split(/\r?\n/).filter(Boolean);
  if (lines.length > 1 && lines[0].includes('amount')) {
    // validated on caller side
    return null;
  }
  return null;
}
export async function downloadOrShare(filename: string, text: string) {
  if (Capacitor.isNativePlatform()) {
    try {
      const { Filesystem, Directory } = await import('@capacitor/filesystem');
      const { Share } = await import('@capacitor/share');
      const r = await Filesystem.writeFile({ path: filename, data: text, directory: Directory.Cache, encoding: 'utf8' as any });
      await Share.share({ title: 'Glass Finance export', url: r.uri });
      return true;
    } catch { /* fall through to browser */ }
  }
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  return true;
}
