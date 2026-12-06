import { test } from 'node:test';
import assert from 'node:assert/strict';

// Mirror of src/lib/finance.ts pure logic for node test (no DOM)
function fmtINR(p){ const neg=p<0; const a=Math.abs(Math.round(p)); const r=Math.floor(a/100); const c=a%100; const s=r.toLocaleString('en-IN'); const str='₹'+s+(c?'.'+String(c).padStart(2,'0'):''); return neg?'-'+str:str; }
function monthlyTotals(db, month){ let inc=0,exp=0; for(const t of db.transactions){ if(!t.dateISO.startsWith(month))continue; if(t.type==='income'||t.type==='dividend'||t.type==='sell')inc+=t.amountPaise; else if(t.type==='expense')exp+=t.amountPaise; else if(t.type==='refund')exp-=t.amountPaise;} return {income:inc, expense:Math.max(0,exp)}; }
function balance(db,id){ const a=db.accounts.find(x=>x.id===id); let b=a?.openingPaise??0; for(const t of db.transactions){ if(t.type==='transfer'){ if(t.accountId===id)b-=t.amountPaise; if(t.toAccountId===id)b+=t.amountPaise; continue;} if(t.accountId===id){ if(['income','refund','dividend','sell'].includes(t.type))b+=t.amountPaise; else if(['expense','buy'].includes(t.type))b-=t.amountPaise; } } return b; }

test('formats INR with Indian grouping',()=>{ assert.equal(fmtINR(10000000),'₹1,00,000'); assert.equal(fmtINR(125050),'₹1,250.50'); });
test('transfers do not count as income/expense',()=>{ const db={accounts:[{id:'a',openingPaise:0},{id:'b',openingPaise:0}],transactions:[{type:'transfer',accountId:'a',toAccountId:'b',amountPaise:100000,dateISO:new Date().toISOString()}]}; const m=monthlyTotals(db,new Date().toISOString().slice(0,7)); assert.equal(m.income,0); assert.equal(m.expense,0); assert.equal(balance(db,'a'),-100000); assert.equal(balance(db,'b'),100000); });
test('buys are not spending but affect balance',()=>{ const db={accounts:[{id:'a',openingPaise:500000}],transactions:[{type:'buy',accountId:'a',amountPaise:200000,dateISO:new Date().toISOString()}]}; const m=monthlyTotals(db,new Date().toISOString().slice(0,7)); assert.equal(m.expense,0); assert.equal(balance(db,'a'),300000); });
test('holding math: value, P&L, return',()=>{ const qty=10, avg=25000, cur=30000; const inv=qty*avg, val=qty*cur, pnl=val-inv; assert.equal(pnl,50000); assert.equal(((pnl/inv)*100).toFixed(1),'20.0'); });
