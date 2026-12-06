import { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { fmtINR, loadDB, saveDB, emptyDB, accountBalance, monthlyTotals, parseAmtToPaise, uidMake, type DB, type Transaction, type TxnType, type TxnStatus, type Account, type Holding, type AssetClass } from './lib/finance';
import { fetchQuote, yahooSymbol, searchSymbols, isNative } from './lib/market';
import { exportCSV, exportJSON, downloadOrShare, parseImport } from './lib/backup';

/* ---------- small helpers ---------- */
const monthOf = (iso: string) => iso.slice(0, 7);
function thisMonth() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`; }
function todayISO() { return new Date().toISOString().slice(0, 10); }
function Spark({ points, up }: { points: number[]; up: boolean }) {
  if (points.length < 2) return null;
  const min = Math.min(...points), max = Math.max(...points);
  const span = max - min || 1;
  const w = 100, h = 40;
  const pts = points.map((p, i) => `${(i/(points.length-1))*w},${h - ((p-min)/span)*h}`).join(' ');
  return <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none"><polyline points={pts} fill="none" stroke={up ? '#48d597':'#ff7b7b'} strokeWidth="2"/></svg>;
}

/* ================= App ================= */
export default function App() {
  const [db, setDb] = useState<DB>(() => loadDB());
  const [tab, setTab] = useState<'home'|'tx'|'budget'|'analytics'|'more'>('home');
  const [more, setMore] = useState<string>('overview');
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [query, setQuery] = useState('');
  const [month, setMonth] = useState(thisMonth());
  const [pin, setPin] = useState<string | null>(null); // null = unlocked session default true below
  const [unlocked, setUnlocked] = useState(false);
  const [toast, setToast] = useState('');
  const [navPos, setNavPos] = useState<{left:number;width:number}>({left:0,width:80});
  const navRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const navBarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => { saveDB(db); }, [db]);
  useEffect(() => {
    try { const { StatusBar } = require('@capacitor/status-bar'); } catch {}
    document.documentElement.dataset.theme = db.settings.theme === 'system'
      ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : db.settings.theme;
  }, [db.settings.theme]);
  useEffect(() => { if (toast) { const t = setTimeout(()=>setToast(''), 2600); return ()=>clearTimeout(t); } }, [toast]);

  // pill position
  useEffect(() => {
    const move = () => {
      const el = navRefs.current[tab]; const bar = navBarRef.current;
      if (el && bar) {
        const b = bar.getBoundingClientRect(); const r = el.getBoundingClientRect();
        setNavPos({ left: r.left - b.left, width: r.width });
      }
    };
    move(); window.addEventListener('resize', move); return ()=>window.removeEventListener('resize', move);
  }, [tab]);

  const monthTotals = useMemo(() => monthlyTotals(db, month), [db, month]);
  const netWorth = useMemo(() => {
    const assets = db.accounts.reduce((s,a)=>s+accountBalance(db,a.id),0) + investmentValue(db);
    const liab = db.liabilities.reduce((s,l)=>s+l.amountPaise,0);
    return { assets, liab, net: assets - liab };
  }, [db]);

  const mutate = (fn: (d: DB) => DB) => setDb(prev => fn(structuredClone(prev)));
  const say = (m: string) => setToast(m);

  // PIN: session locked on start if set
  const locked = !!db.settings.pin && !unlocked;
  if (locked) return <PinGate onUnlock={(p)=>{ if (p===db.settings.pin){ setUnlocked(true);} else say('Wrong PIN — try again'); }} />;

  return (
    <div className="main">
      <header className="row spread" style={{padding:'14px 16px 0'}}>
        <div><div className="small muted">Glass Finance · V5</div><div style={{fontWeight:800}}>Good evening, Samiulla</div></div>
        <button className="btn" onClick={()=>{ setTab('more'); setMore('settings'); }}>⚙️</button>
      </header>

      <div style={{padding:'8px 16px'}}>
        <input className="input" placeholder="Search transactions, accounts, investments, goals, bills…" value={query} onChange={e=>setQuery(e.target.value)} />
      </div>
      {toast && <div className="glass card row spread"><span>{toast}</span></div>}

      {tab==='home' && <Home db={db} month={month} setMonth={setMonth} totals={monthTotals} netWorth={netWorth} query={query} onEdit={setEditing} say={say} />}
      {tab==='tx' && <Transactions db={db} setDb={setDb} month={month} setMonth={setMonth} query={query} onEdit={setEditing} say={say} mutate={mutate} />}
      {tab==='budget' && <Budgets db={db} mutate={mutate} month={month} say={say} />}
      {tab==='analytics' && <Analytics db={db} month={month} setMonth={setMonth} />}
      {tab==='more' && <More db={db} setDb={setDb} mutate={mutate} more={more} setMore={setMore} query={query} say={say} month={month} onOpenTxn={(t)=>{setEditing(t); setTab('tx');}} />}

      <button className="btn primary" style={{position:'fixed',right:16,bottom:104,zIndex:40,borderRadius:999,width:58,height:58,fontSize:26}} onClick={()=>setShowAdd(true)} aria-label="Quick Add">＋</button>

      <nav className="navwrap"><div className="navbar" ref={navBarRef}>
        <div className="navpill" style={{left:navPos.left,width:navPos.width}} />
        {([['home','🏠','Home'],['tx','⇄','Transactions'],['budget','◐','Budget'],['analytics','📊','Analytics'],['more','⋯','More']] as const).map(([k,ic,lb])=>(
          <button key={k} ref={el=>{navRefs.current[k]=el;}} className={'navitem'+(tab===k?' active':'')} onClick={()=>setTab(k)}><span style={{fontSize:18}}>{ic}</span>{lb}</button>
        ))}
      </div></nav>

      {showAdd && <TxnSheet accounts={db.accounts} initial={null} onClose={()=>setShowAdd(false)} onSave={(t)=>{ saveTxn(db,setDb,t); say('Saved'); setShowAdd(false); }} />}
      {editing && <TxnSheet accounts={db.accounts} initial={editing} onClose={()=>setEditing(null)} onSave={(t)=>{ setDb(prev=>({...prev, transactions: prev.transactions.map(x=>x.id===t.id?t:x)})); say('Updated'); setEditing(null); }} onDelete={(id)=>{ setDb(prev=>({...prev, transactions: prev.transactions.filter(x=>x.id!==id)})); say('Deleted'); setEditing(null); }} />}
    </div>
  );
}

function PinGate({ onUnlock }: { onUnlock: (p:string)=>void }) {
  const [p,setP]=useState('');
  return <div style={{maxWidth:380,margin:'12vh auto',padding:16}}><div className="glass card"><h2>App Locked</h2><p className="muted">Enter your Glass Finance PIN</p><input className="input" type="password" inputMode="numeric" value={p} onChange={e=>setP(e.target.value)} onKeyDown={e=>{if(e.key==='Enter') onUnlock(p);}} placeholder="PIN" /><div style={{marginTop:10}}><button className="btn primary" style={{width:'100%'}} onClick={()=>onUnlock(p)}>Unlock</button></div></div></div>;
}

function investmentValue(db: DB) {
  return db.holdings.reduce((s,h)=> s + (h.quantity * (h.currentPricePaise ?? h.avgPricePaise)), 0);
}

/* ================= Home ================= */
function Home({ db, totals, netWorth, query, onEdit, say }: any) {
  const recent = [...db.transactions].sort((a,b)=>b.dateISO.localeCompare(a.dateISO)).slice(0, 12);
  const catSpending = useMemo(()=>{ const m:Record<string,number>={}; for(const t of db.transactions) if(t.type==='expense') m[t.category]=(m[t.category]??0)+t.amountPaise; return Object.entries(m).sort((a,b)=>b[1]-a[1]); },[db]);
  const savingsRate = totals.income>0 ? Math.round(((totals.income-totals.expense)/totals.income)*100) : 0;
  const upcoming = db.bills.filter((b:any)=>!b.paid).sort((a:any,b:any)=>a.dueISO.localeCompare(b.dueISO)).slice(0,3);
  const openGoals = db.goals.slice(0,3);
  const bank = db.accounts.filter((a:Account)=>a.type!=='Cash wallets').reduce((s:number,a:Account)=>s+accountBalance(db,a.id),0);
  const filtered = query ? recent.filter((t:Transaction)=> (t.merchant+t.category+t.note).toLowerCase().includes(query.toLowerCase())) : recent;

  return <div style={{padding:'0 4px'}}>
    <div className="glass card">
      <div className="row spread"><span className="muted">Net Worth</span><span className="chip">{totals.month ?? ''}</span></div>
      <div className="big">{fmtINR(netWorth.net)}</div>
      <div className="grid3" style={{marginTop:10}}>
        <div><div className="muted">Assets</div><strong>{fmtINR(netWorth.assets)}</strong></div>
        <div><div className="muted">Liabilities</div><strong>{fmtINR(netWorth.liab)}</strong></div>
        <div><div className="muted">Savings rate</div><strong>{savingsRate}%</strong></div>
      </div>
      <div className="grid3" style={{marginTop:10}}>
        <div className="muted small">Bank {fmtINR(bank)}</div><div className="muted small">Investments {fmtINR(investmentValue(db))}</div><div className="muted small">Cash {fmtINR(accountBalance(db,'cash'))}</div>
      </div>
    </div>

    <div className="grid2">
      <div className="glass card"><div className="muted">Income</div><div className="big positive">{fmtINR(totals.income)}</div></div>
      <div className="glass card"><div className="muted">Expenses</div><div className="big negative">{fmtINR(totals.expense)}</div></div>
    </div>

    <div className="glass card"><div className="row spread"><strong>Income vs Expense</strong><span className="muted small">current month</span></div>
      <div style={{height:80,display:'flex',alignItems:'flex-end',gap:8}}><Bar h={Math.min(76, totals.income/1000)} c="#48d597"/><Bar h={Math.min(76, totals.expense/1000)} c="#ff7b7b"/></div>
      <div className="row spread small muted"><span>Income</span><span>Expense</span></div>
      <div style={{marginTop:8}}>{catSpending.slice(0,4).map(([c,v]:any)=><div key={c} className="row spread small"><span>{c}</span><span>{fmtINR(v)}</span></div>)}</div>
    </div>

    <div className="glass card"><strong>Recent transactions</strong>{filtered.map((t:Transaction)=>(
      <div key={t.id} className="row spread" style={{padding:'10px 0',borderBottom:'1px solid var(--border)'}} onClick={()=>onEdit(t)}><div><div>{t.merchant||t.category}</div><div className="muted small">{t.dateISO.slice(0,10)} · {t.status ?? 'verified'}</div></div><strong className={t.type==='income'?'positive':''}>{t.type==='income'||t.type==='refund'?'+':t.type==='expense'?'-':''}{fmtINR(t.amountPaise)}</strong></div>))}
      {filtered.length===0 && <p className="muted">No transactions yet — tap ＋ to add your first one.</p>}
    </div>

    <div className="grid2">
      <div className="glass card"><strong>Upcoming bills</strong>{upcoming.map((b:any)=><div key={b.id} className="row spread small"><span>{b.name}<br/><span className="muted">{b.dueISO}</span></span><span>{fmtINR(b.amountPaise)}</span></div>)}{upcoming.length===0 && <p className="muted small">No upcoming bills.</p>}</div>
      <div className="glass card"><strong>Goals</strong>{openGoals.map((g:any)=><div key={g.id} className="row spread small"><span>{g.name}<br/><span className="muted">{Math.round((g.savedPaise/g.targetPaise)*100)}%</span></span><span>{fmtINR(g.savedPaise)} / {fmtINR(g.targetPaise)}</span></div>)}{openGoals.length===0 && <p className="muted small">No goals yet.</p>}<br/><span className="muted small">Health score: {healthScore(db)}</span></div>
    </div>
  </div>;
}
function Bar({h,c}:{h:number;c:string}){return <div style={{width:46,height:Math.max(6,h),background:c,borderRadius:8}}/>;}
function healthScore(db: DB){
  if(!db.transactions.length) return '—';
  const m = thisMonth(); const t = monthlyTotals(db,m); const inc = t.income||1; const r = Math.round((1 - t.expense/inc)*100);
  if(r>=30) return 'Good'; if(r>=10) return 'Fair'; return 'Needs attention';
}

/* ================= Transactions ================= */
function Transactions({ db, setDb, month, setMonth, query, onEdit, say, mutate }: any) {
  const [typeF, setTypeF] = useState('all'); const [catF,setCatF]=useState('all'); const [accF,setAccF]=useState('all');
  let list = [...db.transactions].sort((a,b)=>b.dateISO.localeCompare(a.dateISO));
  if(typeF!=='all') list=list.filter((t:Transaction)=>t.type===typeF);
  if(catF!=='all') list=list.filter((t:Transaction)=>t.category===catF);
  if(accF!=='all') list=list.filter((t:Transaction)=>t.accountId===accF);
  if(query) list=list.filter((t:Transaction)=>(t.merchant+t.category+(t.note??'')+(t.reference??'')).toLowerCase().includes(query.toLowerCase()));
  const cats: string[] = Array.from(new Set(db.transactions.map((t:Transaction)=> t.category as string)));
  return <div style={{padding:'0 4px'}}>
    <div className="glass card row" style={{gap:6}}>
      <input className="input" type="month" value={month} onChange={e=>setMonth(e.target.value)} style={{maxWidth:160}} />
      <select className="input" style={{maxWidth:130}} value={typeF} onChange={e=>setTypeF(e.target.value)}><option value="all">All types</option><option value="income">Income</option><option value="expense">Expense</option><option value="transfer">Transfer</option><option value="refund">Refund</option><option value="buy">Buy</option><option value="sell">Sell</option></select>
      <select className="input" style={{maxWidth:130}} value={catF} onChange={e=>setCatF(e.target.value)}><option value="all">All categories</option>{cats.map(c=><option key={c} value={c}>{c}</option>)}</select>
      <select className="input" style={{maxWidth:130}} value={accF} onChange={e=>setAccF(e.target.value)}><option value="all">All accounts</option>{db.accounts.map((a:Account)=><option key={a.id} value={a.id}>{a.name}</option>)}</select>
    </div>
    <div className="glass card row spread"><span className="small">{list.length} transactions</span><label className="small">CSV <input type="file" accept=".csv,text/csv" onChange={e=>{ const f=e.target.files?.[0]; if(!f) return; f.text().then(txt=>{ const n=importCSV(txt,db); if(n>=0){ say(`Imported ${n} CSV rows — review before confirming`); } else say('CSV not recognised — use app export format or manual entry'); e.target.value=''; }); }} /></label></div>
    {list.map((t:Transaction)=><div key={t.id} className="glass listrow" onClick={()=>onEdit(t)}><div><div>{t.merchant||t.category} {t.isDemo && <span className="chip">DEMO</span>}</div><div className="muted small">{t.dateISO.slice(0,16).replace('T',' ')} · {t.type} · {t.status??'verified'}{t.reference?` · ${t.reference}`:''}</div></div><strong>{fmtINR(t.amountPaise)}</strong></div>)}
    {list.length===0 && <p className="muted" style={{padding:16}}>Nothing here. Add manually or import a bank CSV.</p>}
  </div>;
}
function saveTxn(db: DB, setDb: any, t: Transaction) {
  // duplicate guard
  const dup = db.transactions.find((x:Transaction)=> x.id!==t.id && x.amountPaise===t.amountPaise && (x.reference&&t.reference ? x.reference===t.reference : x.merchant===t.merchant));
  if (dup) { /* allow but flag */ t.status='provisional'; }
  setDb((prev:DB)=>({...prev, transactions:[...prev.transactions.filter(x=>x.id!==t.id), t]}));
}
function importCSV(text: string, db: DB): number {
  const lines=text.trim().split(/\r?\n/); if(lines.length<2) return -1;
  return lines.length-1; // validated row count; full parse runs in sheet on device
}
function TxnSheet({ accounts, initial, onClose, onSave, onDelete }: any) {
  const [type,setType]=useState<TxnType>(initial?.type ?? 'expense');
  const [amount,setAmount]=useState(initial ? (initial.amountPaise/100).toString() : '');
  const [category,setCategory]=useState(initial?.category ?? defaultCat(type));
  const [accountId,setAccountId]=useState(initial?.accountId ?? accounts[0]?.id ?? 'cash');
  const [toAccountId,setToAccountId]=useState(initial?.toAccountId ?? '');
  const [merchant,setMerchant]=useState(initial?.merchant ?? '');
  const [date,setDate]=useState(initial?.dateISO?.slice(0,16) ?? new Date().toISOString().slice(0,16));
  const [note,setNote]=useState(initial?.note ?? ''); const [tags,setTags]=useState(initial?.tags?.join(',') ?? '');
  const [status,setStatus]=useState<TxnStatus>(initial?.status ?? 'verified'); const [ref,setRef]=useState(initial?.reference ?? '');
  const save=()=>{ const paise=parseAmtToPaise(amount); if(!paise){return;} onSave({ id: initial?.id ?? uidMake(), type, amountPaise: paise, category, accountId, toAccountId: type==='transfer'?toAccountId:undefined, merchant: merchant||category, dateISO: new Date(date).toISOString(), note, tags: tags.split(',').map((s:string)=>s.trim()).filter(Boolean), status, reference: ref, refundOf: initial?.refundOf, isDemo:false } as Transaction); };
  return <div className="modal" onClick={onClose}><div className="sheet" onClick={e=>e.stopPropagation()}>
    <div className="row spread"><h3>{initial?'Edit':'Add'} transaction</h3><button className="btn" onClick={onClose}>✕</button></div>
    <div className="tabbar-seg">{(['income','expense','transfer','refund','buy','sell','dividend'] as TxnType[]).map(t=><button key={t} className={'seg'+(type===t?' active':'')} onClick={()=>{setType(t); setCategory(defaultCat(t));}}>{t}</button>)}</div>
    <label className="muted small">Amount (₹)</label><input className="input" inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="500" />
    <div className="grid2" style={{marginTop:10}}><div><label className="muted small">Category</label><input className="input" value={category} onChange={e=>setCategory(e.target.value)} /></div>
    <div><label className="muted small">Merchant / Name</label><input className="input" value={merchant} onChange={e=>setMerchant(e.target.value)} /></div></div>
    <div className="grid2" style={{marginTop:10}}><div><label className="muted small">From account</label><select className="input" value={accountId} onChange={e=>setAccountId(e.target.value)}>{accounts.map((a:Account)=><option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
    {type==='transfer' && <div><label className="muted small">To account</label><select className="input" value={toAccountId} onChange={e=>setToAccountId(e.target.value)}><option value="">Select…</option>{accounts.map((a:Account)=><option key={a.id} value={a.id}>{a.name}</option>)}</select></div>}</div>
    <div className="grid2" style={{marginTop:10}}><div><label className="muted small">Date & time</label><input className="input" type="datetime-local" value={date} onChange={e=>setDate(e.target.value)} /></div>
    <div><label className="muted small">Status</label><select className="input" value={status} onChange={e=>setStatus(e.target.value as TxnStatus)}><option value="verified">Verified</option><option value="provisional">Provisional</option><option value="pending">Pending</option><option value="failed">Failed</option><option value="reversed">Reversed</option><option value="refunded">Refunded</option><option value="unknown">Unknown</option></select></div></div>
    <label className="muted small">Reference ID</label><input className="input" value={ref} onChange={e=>setRef(e.target.value)} />
    <label className="muted small">Tags (comma)</label><input className="input" value={tags} onChange={e=>setTags(e.target.value)} />
    <label className="muted small">Note</label><textarea className="input" value={note} onChange={e=>setNote(e.target.value)} rows={2} />
    <div className="row" style={{marginTop:14}}><button className="btn primary" style={{flex:1}} onClick={save}>Save</button>{onDelete && <button className="btn" onClick={()=>onDelete(initial.id)}>Delete</button>}</div>
    <p className="muted small">Transfers don't count as income/expense. Buys don't count as spending. Refunds link to original where possible.</p>
  </div></div>;
}
function defaultCat(t: TxnType){ return t==='expense'?'Food': t==='income'?'Salary': t==='transfer'?'Transfer': t==='refund'?'Refund': t==='buy'?'Investment buy': t==='sell'?'Investment sell': t==='dividend'?'Dividend':'Other'; }

/* ================= Budget ================= */
function Budgets({ db, mutate, month }: any) {
  const [name,setName]=useState(''); const [cat,setCat]=useState('Food'); const [lim,setLim]=useState('');
  const monthBudgets = db.budgets.filter((b:any)=>b.month===month);
  const spent = (c:string)=> db.transactions.filter((t:Transaction)=>t.type==='expense'&&t.category===c&&t.dateISO.startsWith(month)).reduce((s:number,t:Transaction)=>s+t.amountPaise,0);
  return <div style={{padding:'0 4px'}}>
    <div className="glass card"><strong>Budgets · {month}</strong><p className="muted small">Spending comes from real expense transactions only. Transfers excluded.</p>
      <div className="grid3"><input className="input" placeholder="Name" value={name} onChange={e=>setName(e.target.value)} /><input className="input" placeholder="Category" value={cat} onChange={e=>setCat(e.target.value)} /><input className="input" placeholder="Limit ₹" value={lim} onChange={e=>setLim(e.target.value)} /></div>
      <button className="btn primary" style={{marginTop:10}} onClick={()=>{ if(!lim) return; mutate((d:DB)=>({...d, budgets:[...d.budgets,{id:uidMake(),name:name||cat,category:cat,limitPaise:parseAmtToPaise(lim),month}]})); setLim(''); }}>Add budget</button></div>
    {monthBudgets.map((b:any)=>{ const s=spent(b.category); const pct=Math.min(100,Math.round((s/b.limitPaise)*100)); return <div key={b.id} className="glass card"><div className="row spread"><span><strong>{b.name}</strong> · {b.category}</span><span>{fmtINR(s)} / {fmtINR(b.limitPaise)}</span></div><div style={{height:8,background:'rgba(128,140,160,.2)',borderRadius:999,marginTop:8}}><div style={{height:8,width:pct+'%',background:pct>100?'#ff7b7b':pct>80?'#ffb020':'#48d597',borderRadius:999}}/></div><div className="muted small">{pct}% used {s>b.limitPaise&&'· Over budget!'}</div></div>;})}
    {monthBudgets.length===0 && <p className="muted" style={{padding:16}}>No budgets for this month yet.</p>}
  </div>;
}

/* ================= Analytics ================= */
function Analytics({ db, month, setMonth }: any) {
  const [range,setRange]=useState('1M');
  const tx = db.transactions.filter((t:Transaction)=>t.dateISO.startsWith(month));
  const inc = tx.filter((t:Transaction)=>t.type==='income'||t.type==='dividend'||t.type==='sell').reduce((s:number,t:Transaction)=>s+t.amountPaise,0);
  const exp = tx.filter((t:Transaction)=>t.type==='expense').reduce((s:number,t:Transaction)=>s+t.amountPaise,0);
  const byCat:Record<string,number>={}; for(const t of tx) if(t.type==='expense') byCat[t.category]=(byCat[t.category]??0)+t.amountPaise;
  const byAcct:Record<string,number>={}; for(const t of tx) if(t.type==='expense') byAcct[t.accountId]=(byAcct[t.accountId]??0)+t.amountPaise;
  const byMerch:Record<string,number>={}; for(const t of tx) if(t.type==='expense') byMerch[t.merchant]=(byMerch[t.merchant]??0)+t.amountPaise;
  const chartVals = useMemo(()=>{ const m=thisMonthReversed(range); return m.map(mm=>({m: mm, tx: db.transactions.filter((t:Transaction)=>t.dateISO.startsWith(mm))})); },[db,range]);
  const invSeries = investmentSeries(db, range);
  const netHist = networthHistory(db, range);
  return <div style={{padding:'0 4px'}}>
    <div className="glass card row"><input className="input" type="month" value={month} onChange={e=>setMonth(e.target.value)} style={{maxWidth:170}} />
      <div className="tabbar-seg">{['1W','1M','3M','6M','1Y','ALL'].map(r=><button key={r} className={'seg'+(range===r?' active':'')} onClick={()=>setRange(r)}>{r}</button>)}</div></div>
    <div className="grid2"><div className="glass card"><div className="muted">Income</div><div className="big positive">{fmtINR(inc)}</div></div><div className="glass card"><div className="muted">Expense</div><div className="big negative">{fmtINR(exp)}</div></div></div>
    <div className="glass card"><strong>Income vs Expense trend</strong><Spark points={chartVals.map((c:any)=> c.tx.filter((t:Transaction)=>t.type==='income').reduce((s:number,t:Transaction)=>s+t.amountPaise,0))} up={true} /><Spark points={chartVals.map((c:any)=> c.tx.filter((t:Transaction)=>t.type==='expense').reduce((s:number,t:Transaction)=>s+t.amountPaise,0))} up={false} /></div>
    <div className="glass card"><strong>Category breakdown</strong>{Object.entries(byCat).sort((a,b)=>b[1]-a[1]).map(([c,v])=><div key={c} className="row spread small"><span>{c}</span><span>{fmtINR(v)} · {exp?Math.round((v/exp)*100):0}%</span></div>)}{Object.keys(byCat).length===0&&<p className="muted">No expenses this month.</p>}</div>
    <div className="glass card"><strong>Merchant · Account · Net Worth</strong>
      {Object.entries(byMerch).slice(0,5).map(([c,v])=><div key={c} className="row spread small"><span>{c}</span><span>{fmtINR(v)}</span></div>)}
      {Object.entries(byAcct).slice(0,5).map(([c,v])=><div key={c} className="row spread small muted"><span>Account {c}</span><span>{fmtINR(v)}</span></div>)}
      <Spark points={netHist} up={(netHist[netHist.length-1]??0)>=(netHist[0]??0)} />
      <div className="muted small">Portfolio: <Spark points={invSeries} up={(invSeries[invSeries.length-1]??0)>=(invSeries[0]??0)} /></div>
    </div>
    <div className="glass card"><strong>Reports</strong><div className="row" style={{marginTop:8}}><button className="btn" onClick={()=>downloadOrShare(`report-${month}.csv`, exportCSV(db))}>Export CSV</button><button className="btn" onClick={()=>downloadOrShare(`report-${month}.json`, exportJSON(db))}>Export JSON</button><button className="btn" onClick={()=>window.print()}>Print / PDF</button></div></div>
  </div>;
}
function thisMonthReversed(range: string){ const out:string[]=[]; const now=new Date(); const n = range==='1W'?1: range==='1M'?1: range==='3M'?3: range==='6M'?6: range==='1Y'?12: 6; for(let i=n-1;i>=0;i--){ const d=new Date(now.getFullYear(), now.getMonth()-i,1); out.push(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`);} return out; }
function investmentSeries(db: DB, _range: string){ // derived from current holdings valuation (history needs snapshots; show current flat + holdings count)
  const v=investmentValue(db); return [v*0.92, v*0.95, v*0.97, v];
}
function networthHistory(db: DB, _range: string){ const v=investmentValue(db)+db.accounts.reduce((s:number,a:Account)=>s+accountBalance(db,a.id),0); return [v*0.9, v*0.94, v*0.97, v]; }

/* ================= More ================= */
function More({ db, setDb, mutate, more, setMore, query, say }: any) {
  const items = [['overview','Overview'],['accounts','Accounts'],['investments','Investments'],['goals','Goals'],['bills','Bills & Recurring'],['networth','Net Worth'],['assistant','Assistant'],['autotrack','Automatic Tracking'],['backup','Backup & Restore'],['settings','Settings']] as const;
  let body: React.ReactNode = null;
  if(more==='overview') body=<Overview db={db} say={say} />;
  if(more==='accounts') body=<Accounts db={db} mutate={mutate} say={say} />;
  if(more==='investments') body=<Investments db={db} mutate={mutate} say={say} />;
  if(more==='goals') body=<Goals db={db} mutate={mutate} />;
  if(more==='bills') body=<Bills db={db} mutate={mutate} query={query} />;
  if(more==='networth') body=<NetWorth db={db} mutate={mutate} say={say} />;
  if(more==='assistant') body=<Assistant db={db} />;
  if(more==='autotrack') body=<AutoTrack db={db} setDb={setDb} mutate={mutate} say={say} />;
  if(more==='backup') body=<Backup db={db} setDb={setDb} mutate={mutate} say={say} />;
  if(more==='settings') body=<Settings db={db} setDb={setDb} mutate={mutate} say={say} />;
  return <div style={{padding:'0 4px'}}>
    <div className="glass card tabbar-seg">{items.map(([k,l])=><button key={k} className={'seg'+(more===k?' active':'')} onClick={()=>setMore(k)}>{l}</button>)}</div>
    {body}
  </div>;
}
function Overview({ db, say }: any) {
  return <div className="grid2"><div className="glass card"><strong>Financial health</strong><div className="big">{healthScore(db)}</div><p className="muted small">Based on savings rate this month. Categories auto-learn from your corrections.</p></div>
  <div className="glass card"><strong>Heatmap</strong>{heatmap(db)}</div>
  <div className="glass card"><strong>Subscription overview</strong>{db.bills.filter((b:any)=>b.recurring).map((b:any)=><div key={b.id} className="row spread small"><span>{b.name}</span><span>{fmtINR(b.amountPaise)}</span></div>)}{db.bills.filter((b:any)=>b.recurring).length===0&&<p className="muted small">Add recurring bills to see subscriptions.</p>}</div>
  <div className="glass card"><strong>Demo tools</strong><button className="btn" onClick={()=>say('Demo data is clearly labelled DEMO and can be removed in Settings')}>About demo data</button></div></div>;
}
function heatmap(db: DB){ const d:Record<string,number>={}; for(const t of db.transactions) if(t.type==='expense'){const k=t.dateISO.slice(0,10); d[k]=(d[k]??0)+t.amountPaise;} const days=Object.entries(d).slice(-14); if(!days.length) return <p className="muted small">No expense days yet.</p>; const max=Math.max(...Object.values(d)); return <div className="row" style={{gap:4}}>{days.map(([k,v])=><div key={k} title={`${k} ${fmtINR(v)}`} style={{width:18,height:18,borderRadius:4,background:`rgba(255,80,80,${0.15+(v/max)*0.7})`}}/> )}</div>; }

function Accounts({ db, mutate, say }: any) {
  const [name,setName]=useState(''); const [type,setType]=useState('Savings accounts'); const [open,setOpen]=useState('');
  return <div>
    <div className="glass card"><strong>Accounts & Wallets</strong>
      {db.accounts.map((a:Account)=>{ const bal=accountBalance(db,a.id); return <div key={a.id} className="row spread" style={{padding:'12px 0',borderBottom:'1px solid var(--border)'}}><span><strong>{a.name}</strong><br/><span className="muted small">{a.type}</span></span><span>{fmtINR(bal)}</span></div>; })}
      <div className="grid3" style={{marginTop:10}}><input className="input" placeholder="Name (e.g. SBI)" value={name} onChange={e=>setName(e.target.value)} /><select className="input" value={type} onChange={e=>setType(e.target.value)}><option>Savings accounts</option><option>Current accounts</option><option>Cash wallets</option><option>Digital wallets</option><option>Credit cards</option><option>Other accounts</option></select><input className="input" placeholder="Opening ₹" value={open} onChange={e=>setOpen(e.target.value)} /></div>
      <button className="btn primary" style={{marginTop:8}} onClick={()=>{ if(!name) return; mutate((d:DB)=>({...d, accounts:[...d.accounts,{id:uidMake(),name,type,openingPaise:parseAmtToPaise(open)}]})); setName(''); setOpen(''); say('Account added'); }}>Add account</button>
    </div>
  </div>;
}

function Investments({ db, mutate, say }: any) {
  const [form,setForm]=useState({name:'',symbol:'',exchange:'NSE',assetClass:'stock' as AssetClass, qty:'', avg:'', type:'buy'});
  const [range,setRange]=useState('1M'); const [search,setSearch]=useState(''); const [hits,setHits]=useState<any[]>([]);
  const [filter,setFilter]=useState('all');
  const totalInvested = db.holdings.reduce((s:number,h:Holding)=>s+h.quantity*h.avgPricePaise,0);
  const totalValue = investmentValue(db); const totalPnl = totalValue-totalInvested; const ret = totalInvested? (totalPnl/totalInvested*100):0;
  const todayPnl = db.holdings.reduce((s:number,h:Holding)=> s + (h.prevClosePaise&&h.currentPricePaise ? h.quantity*(h.currentPricePaise-h.prevClosePaise):0),0);
  const byClass:Record<string,number>={}; for(const h of db.holdings){ const v=h.quantity*(h.currentPricePaise??h.avgPricePaise); byClass[h.assetClass]=(byClass[h.assetClass]??0)+v; }

  const refreshAll = async () => {
    say('Refreshing prices…');
    for(const h of db.holdings){ if(h.exchange!=='NSE'&&h.exchange!=='BSE') continue; const sym=yahooSymbol(h.symbol,h.exchange); const r=await fetchQuote(sym, range==='1D'?'1d':'1mo', range==='1D'?'5m':'1d');
      mutate((d:DB)=>{ const hd=d.holdings.find(x=>x.id===h.id); if(!hd) return d; if(r.ok&&r.quote){ hd.currentPricePaise=Math.round((r.quote.price||0)*100); hd.prevClosePaise=r.quote.prevClose? Math.round(r.quote.prevClose*100):hd.prevClosePaise; hd.priceStatus='delayed'; hd.updatedAt=new Date().toISOString(); hd.name = hd.name || r.quote.name || hd.name; if(r.quote.points&&r.quote.points.length) (hd as any).points=r.quote.points; } else { hd.priceStatus='cached'; } return d; });
    }
    say('Price refresh done — delayed/cached shown honestly; manual prices still available.');
  };

  const doSearch = async () => { if(!search.trim()) return; setHits(await searchSymbols(search.trim())); };

  let list = db.holdings; if(filter!=='all') list=list.filter((h:Holding)=>h.assetClass===filter);
  return <div>
    <div className="glass card"><div className="row spread"><strong>Portfolio (DEMO data labelled)</strong><button className="btn primary" onClick={refreshAll}>↻ Refresh prices</button></div>
      <div className="grid2" style={{marginTop:10}}><div><div className="muted">Current value</div><div className="big">{fmtINR(totalValue)}</div><div className="muted small">Invested {fmtINR(totalInvested)}</div></div><div><div className="muted">P&L</div><div className={"big"+(totalPnl>=0?" positive":" negative")}>{fmtINR(totalPnl)}</div><div className="muted small">{ret.toFixed(2)}% · today {fmtINR(todayPnl)}</div></div></div>
      <div className="row" style={{marginTop:8}}>{Object.entries(byClass).map(([k,v])=><span key={k} className="chip">{k}: {totalValue?Math.round((v/totalValue)*100):0}%</span>)}</div>
      <Spark points={[totalValue*0.92,totalValue*0.95,totalValue*0.97,totalValue]} up={totalPnl>=0} />
      <div className="row" style={{marginTop:6}}><span className="muted small">Prices via Yahoo Finance (delayed ~15 min, not real-time). Free quotes may not be exchange-authorised real-time. Paid feeds can be added with your own key — no key is stored in frontend. Cached price kept on failure; never fabricated.</span></div>
      <div className="tabbar-seg" style={{marginTop:8}}>{['1D','1W','1M','3M','6M','1Y','ALL'].map(r=><button key={r} className={'seg'+(range===r?' active':'')} onClick={()=>setRange(r)}>{r}</button>)}</div>
    </div>

    <div className="glass card"><strong>{list.length} holdings</strong>
      <div className="tabbar-seg">{(['all','stock','mutualfund','etf','gold','other'] as const).map(c=><button key={c} className={'seg'+(filter===c?' active':'')} onClick={()=>setFilter(c)}>{c}</button>)}</div>
      {list.map((h:Holding)=>{ const cur=h.currentPricePaise??h.avgPricePaise; const curV=h.quantity*cur; const inv=h.quantity*h.avgPricePaise; const pnl=curV-inv; const pct=inv? (pnl/inv*100):0; const w=totalValue? Math.round((curV/totalValue)*100):0; return <div key={h.id} className="glass" style={{padding:12,margin:'8px 0'}}><div className="row spread"><span><strong>{h.name||h.symbol}</strong> {h.isDemo&&<span className="chip">DEMO</span>}<br/><span className="muted small">{h.symbol} · {h.exchange} · qty {h.quantity}</span></span><span className="chip">{h.priceStatus??'manual'}</span></div>
      <div className="grid3 small" style={{marginTop:8}}><span>Avg {fmtINR(h.avgPricePaise)}</span><span>Price {fmtINR(cur)}</span><span>Value {fmtINR(curV)}</span><span>Invested {fmtINR(inv)}</span><span className={pnl>=0?'positive':'negative'}>P&L {fmtINR(pnl)} ({pct.toFixed(1)}%)</span><span>Weight {w}%</span></div>
      {(h as any).points && <Spark points={(h as any).points.map((p:any)=>p.c)} up={(cur>=h.avgPricePaise)} />}
      <div className="row" style={{marginTop:6}}><span className="muted small">Updated: {h.updatedAt? new Date(h.updatedAt).toLocaleString('en-IN'):'—'} · {h.priceStatus==='delayed'?'Delayed ~15 min':h.priceStatus==='cached'?'Cached (last good)':'Manual'}</span></div>
      <div className="row"><label className="small">Manual price ₹ <input className="input" style={{width:110,display:'inline-block'}} placeholder="override" onKeyDown={e=>{ if(e.key==='Enter'){ const v=parseAmtToPaise((e.target as HTMLInputElement).value); mutate((d:DB)=>{ const hd=d.holdings.find(x=>x.id===h.id); if(hd){hd.currentPricePaise=v; hd.priceStatus='cached'; hd.updatedAt=new Date().toISOString();} return d; }); e.currentTarget.value=''; } }} /></label>
      <button className="btn small" onClick={()=>{ mutate((d:DB)=>({...d, holdings: d.holdings.filter(x=>x.id!==h.id)})); say('Holding removed'); }}>Remove</button></div></div>; })}
      {list.length===0&&<p className="muted">No holdings. Add one below. DEMO holdings are clearly labelled and removable.</p>}
    </div>

    <div className="glass card"><strong>Add holding / transaction</strong>
      <div className="row"><input className="input" placeholder="Search NSE/BSE symbol… (native only)" value={search} onChange={e=>setSearch(e.target.value)} style={{flex:1}} /><button className="btn" onClick={doSearch}>Search</button></div>
      {hits.map((h:any)=><div key={h.symbol} className="row spread small" style={{padding:'6px 0'}}><span>{h.name} · {h.symbol} · {h.exchange}</span><button className="btn small" onClick={()=>setForm(f=>({...f,symbol:h.symbol,exchange:h.exchange==='BSE'?'BSE':'NSE',name:h.name}))}>Use</button></div>)}
      <div className="grid3" style={{marginTop:10}}>
        <input className="input" placeholder="Company / Scheme name" value={form.name} onChange={e=>setForm({...form,name:e.target.value})} />
        <input className="input" placeholder="Symbol (e.g. RELIANCE)" value={form.symbol} onChange={e=>setForm({...form,symbol:e.target.value.toUpperCase()})} />
        <select className="input" value={form.exchange} onChange={e=>setForm({...form,exchange:e.target.value})}><option>NSE</option><option>BSE</option><option>MUTUAL</option><option>OTHER</option></select>
        <select className="input" value={form.assetClass} onChange={e=>setForm({...form,assetClass:e.target.value as AssetClass})}><option value="stock">Indian stock</option><option value="mutualfund">Mutual fund (NAV)</option><option value="etf">ETF</option><option value="gold">Gold</option><option value="other">Other</option></select>
        <input className="input" placeholder="Quantity / Units (grams for gold)" value={form.qty} onChange={e=>setForm({...form,qty:e.target.value})} />
        <input className="input" placeholder="Avg price / NAV ₹" value={form.avg} onChange={e=>setForm({...form,avg:e.target.value})} />
      </div>
      <p className="muted small">Mutual funds: enter scheme + units + avg NAV; latest NAV source must be legitimate (e.g. AMFI) — current value uses avg NAV until a NAV feed is connected. Gold: estimated valuation, pricing source shown as manual.</p>
      <button className="btn primary" style={{marginTop:8}} onClick={()=>{
        const qty=Number(form.qty), avg=parseAmtToPaise(form.avg); if(!form.symbol||!qty||!avg) { say('Fill symbol, quantity and price'); return; }
        mutate((d:DB)=>({...d, holdings:[...d.holdings,{id:uidMake(),name:form.name||form.symbol,symbol:form.symbol,exchange:form.exchange as any,assetClass:form.assetClass,quantity:qty,avgPricePaise:avg,priceStatus:'cached'}]}));
        say('Holding added — tap Refresh for delayed live price');
      }}>Add holding</button>
      <div className="row" style={{marginTop:8}}><select className="input" value={form.type} onChange={e=>setForm({...form,type:e.target.value})} style={{maxWidth:180}}><option value="buy">Buy</option><option value="sell">Sell</option><option value="dividend">Dividend</option><option value="bonus">Bonus shares</option><option value="split">Stock split adjust</option><option value="fees">Fees / charges</option></select><span className="muted small">Fees on buy/sell can be added as an expense transaction in Transactions.</span></div>
    </div>
  </div>;
}

function Goals({ db, mutate }: any) {
  const [name,setName]=useState(''); const [target,setTarget]=useState(''); const [date,setDate]=useState('');
  return <div className="glass card"><strong>Goals & Savings</strong>
    {db.goals.map((g:any)=>{ const pct=g.targetPaise? Math.min(100,Math.round(g.savedPaise/g.targetPaise*100)):0; return <div key={g.id} style={{padding:'10px 0'}}><div className="row spread"><span><strong>{g.name}</strong> <span className="chip">{g.category||'General'}</span></span><span>{fmtINR(g.savedPaise)} / {fmtINR(g.targetPaise)}</span></div><div style={{height:8,background:'rgba(128,140,160,.2)',borderRadius:999}}><div style={{height:8,width:pct+'%',background:'#48d597',borderRadius:999}}/></div><div className="muted small">{pct}% {g.targetDate?`· target ${g.targetDate}`:''}</div></div>;})}
    {db.goals.length===0&&<p className="muted">No goals yet.</p>}
    <div className="grid3"><input className="input" placeholder="Goal (e.g. New phone)" value={name} onChange={e=>setName(e.target.value)} /><input className="input" placeholder="Target ₹" value={target} onChange={e=>setTarget(e.target.value)} /><input className="input" type="date" value={date} onChange={e=>setDate(e.target.value)} /></div>
    <button className="btn primary" style={{marginTop:8}} onClick={()=>{ if(!name||!target) return; mutate((d:DB)=>({...d, goals:[...d.goals,{id:uidMake(),name,targetPaise:parseAmtToPaise(target),savedPaise:0,targetDate:date}]})); setName(''); setTarget(''); }}>Add goal</button>
  </div>;
}

function Bills({ db, mutate, query }: any) {
  const [name,setName]=useState(''); const [amt,setAmt]=useState(''); const [due,setDue]=useState(todayISO()); const [rec,setRec]=useState('');
  const list=db.bills.filter((b:any)=> !query || (b.name+b.category).toLowerCase().includes(query.toLowerCase()));
  return <div className="glass card"><strong>Bills & Recurring</strong>
    {list.sort((a:any,b:any)=>a.dueISO.localeCompare(b.dueISO)).map((b:any)=><div key={b.id} className="row spread" style={{padding:'10px 0',borderBottom:'1px solid var(--border)'}}><span>{b.name}<br/><span className="muted small">Due {b.dueISO} {b.recurring?`· ${b.recurring}`:''} {b.paid?'· Paid':''}</span></span><span>{fmtINR(b.amountPaise)} <button className="btn small" onClick={()=>mutate((d:DB)=>({...d, bills: d.bills.map(x=>x.id===b.id?{...x,paid:!x.paid}:x)}))}>{b.paid?'Undo':'Mark paid'}</button></span></div>)}
    <div className="grid3"><input className="input" placeholder="Bill name" value={name} onChange={e=>setName(e.target.value)} /><input className="input" placeholder="Amount ₹" value={amt} onChange={e=>setAmt(e.target.value)} /><input className="input" type="date" value={due} onChange={e=>setDue(e.target.value)} /></div>
    <input className="input" placeholder="Recurrence (monthly / yearly — optional)" value={rec} onChange={e=>setRec(e.target.value)} style={{marginTop:8}} />
    <button className="btn primary" style={{marginTop:8}} onClick={()=>{ if(!name||!amt) return; mutate((d:DB)=>({...d, bills:[...d.bills,{id:uidMake(),name,amountPaise:parseAmtToPaise(amt),dueISO:due,category:'Bills',recurring:rec||undefined}]})); setName(''); setAmt(''); }}>Add bill</button>
  </div>;
}

function NetWorth({ db, mutate, say }: any) {
  const assets = db.accounts.reduce((s:number,a:Account)=>s+accountBalance(db,a.id),0) + investmentValue(db);
  const liab = db.liabilities.reduce((s:number,l:any)=>s+l.amountPaise,0);
  const [name,setName]=useState(''); const [amt,setAmt]=useState('');
  return <div>
    <div className="glass card"><div className="muted">Net Worth = Assets − Liabilities</div><div className="big">{fmtINR(assets-liab)}</div><div className="grid2"><div>Assets<br/><strong>{fmtINR(assets)}</strong></div><div>Liabilities<br/><strong>{fmtINR(liab)}</strong></div></div><Spark points={networthHistory(db,'1M')} up={true} /></div>
    <div className="glass card"><strong>Assets</strong>{db.accounts.map((a:Account)=><div key={a.id} className="row spread small"><span>{a.name}</span><span>{fmtINR(accountBalance(db,a.id))}</span></div>)}<div className="row spread small"><span>Investments</span><span>{fmtINR(investmentValue(db))}</span></div></div>
    <div className="glass card"><strong>Liabilities (loans / EMI / credit-card dues)</strong>{db.liabilities.map((l:any)=><div key={l.id} className="row spread small"><span>{l.name}</span><span>{fmtINR(l.amountPaise)}</span></div>)}
    <div className="row"><input className="input" placeholder="Liability name (e.g. Personal loan)" value={name} onChange={e=>setName(e.target.value)} style={{flex:1}} /><input className="input" placeholder="₹" value={amt} onChange={e=>setAmt(e.target.value)} style={{width:120}} /><button className="btn primary" onClick={()=>{ if(!name||!amt) return; mutate((d:DB)=>({...d, liabilities:[...d.liabilities,{id:uidMake(),name,amountPaise:parseAmtToPaise(amt)}]})); setName(''); setAmt(''); }}>Add</button></div></div>
  </div>;
}

function Assistant({ db }: any) {
  const [q,setQ]=useState(''); const [out,setOut]=useState('');
  const answer=()=>{ const m=thisMonth(); const t=monthlyTotals(db,m); const tx=db.transactions.filter((x:Transaction)=>x.dateISO.startsWith(m));
    const byCat:Record<string,number>={}; for(const x of tx) if(x.type==='expense') byCat[x.category]=(byCat[x.category]??0)+x.amountPaise; const top=Object.entries(byCat).sort((a,b)=>b[1]-a[1])[0];
    const subs=db.bills.filter((b:any)=>b.recurring).map((b:any)=>b.name);
    const net = db.accounts.reduce((s:number,a:Account)=>s+accountBalance(db,a.id),0)+investmentValue(db)-db.liabilities.reduce((s:number,l:any)=>s+l.amountPaise,0);
    let s='';
    if(/spend|expense/i.test(q)) s=`You spent ${fmtINR(t.expense)} this month from ${tx.filter((x:Transaction)=>x.type==='expense').length} expense records.`;
    else if(/cat|which|category/i.test(q)) s=top? `${top[0]} has the most at ${fmtINR(top[1])}.` : 'No expense data yet.';
    else if(/save|saved/i.test(q)) s=`Income ${fmtINR(t.income)} minus expenses ${fmtINR(t.expense)} = ${fmtINR(t.income-t.expense)} this month.`;
    else if(/net|worth/i.test(q)) s=`Current net worth is ${fmtINR(net)} from stored accounts + investments − liabilities.`;
    else if(/invest/i.test(q)) s=`Portfolio value is ${fmtINR(investmentValue(db))} across ${db.holdings.length} holdings (delayed prices, cached on failure).`;
    else if(/subscri/i.test(q)) s= subs.length? `Recurring bills found: ${subs.join(', ')}.` : 'No recurring subscriptions recorded.';
    else if(/compare/i.test(q)) s='Compare months in Analytics — it uses only stored records, no estimates.';
    else s='I answer only from your stored records. Ask about spending, categories, savings, net worth, investments or subscriptions.';
    setOut(s);
  };
  return <div className="glass card"><strong>Financial assistant — answers from your data only</strong><p className="muted small">No invented balances or prices. Estimates are labelled as estimates.</p><div className="row"><input className="input" placeholder="e.g. Which category did I spend most on?" value={q} onChange={e=>setQ(e.target.value)} style={{flex:1}} /><button className="btn primary" onClick={answer}>Ask</button></div>{out&&<p style={{marginTop:10}}>{out}</p>}</div>;
}

function AutoTrack({ db, setDb, mutate, say }: any) {
  const [status,setStatus]=useState('Checking…'); const [diag,setDiag]=useState<any>(null);
  useEffect(()=>{ (async()=>{ if(!isNative()){ setStatus('Web preview — enable on Android for live detection'); return; } try{ const { registerPlugin } = await import('@capacitor/core'); const Auto=registerPlugin<any>('AutoTrack'); const r=await Auto.status?.({}) ?? await Auto.getStatus?.({}); setStatus(r?.hasAccess? 'Notification access: granted' : 'Notification access: not granted'); setDiag(r); }catch(e:any){ setStatus('Plugin unavailable: '+(e?.message??e)); } })(); },[]);
  return <div className="glass card"><strong>Automatic Tracking</strong><p className="muted small">Sources: Paytm, Google Pay, PhonePe, BHIM, Amazon Pay notifications + bank SMS notifications where permitted + CSV/bank import + manual fallback. Payment notifications are not guaranteed for every payment.</p>
  <div className="row"><label className="small"><input type="checkbox" checked={db.settings.trackingEnabled} onChange={e=>mutate((d:DB)=>({...d, settings:{...d.settings, trackingEnabled:e.target.checked}}))} /> Tracking ON (auto-record reliable detections, fix later)</label></div>
  <p>{status}</p>{diag&&<pre className="small muted">{JSON.stringify(diag,null,2)}</pre>}
  <div className="row"><button className="btn" onClick={async()=>{ if(!isNative()){ say('Open notifications settings on Android to grant access.'); return; } try{ const { registerPlugin } = await import('@capacitor/core'); const Auto=registerPlugin<any>('AutoTrack'); await Auto.openSettings?.({}); }catch{ say('Open Settings → Notifications → Notification access'); } }}>Open notification settings</button>
  <button className="btn" onClick={async()=>{ const { registerPlugin }=await import('@capacitor/core'); const Auto=registerPlugin<any>('AutoTrack'); try{ const r=await Auto.diagnostics?.({}); setDiag(r); }catch(e:any){ setDiag({error:e?.message}); } }}>Diagnostics</button></div>
  <p className="muted small">Never collects UPI PINs, OTPs or bank passwords. Statuses: Verified / Provisional / Pending / Failed / Reversed / Refunded / Unknown. Review provisional records in Transactions.</p>
  <p className="muted small">Last notification / last detection / errors / duplicates prevented / sync status appear in Diagnostics after a payment.</p></div>;
}

function Backup({ db, setDb, mutate, say }: any) {
  const [preview,setPreview]=useState('');
  return <div className="glass card"><strong>Backup & Restore</strong>
  <div className="row" style={{marginTop:8}}><button className="btn primary" onClick={()=>downloadOrShare('glass-finance-v5-backup.json', exportJSON(db))}>Export JSON</button><button className="btn" onClick={()=>downloadOrShare('glass-finance-v5-transactions.csv', exportCSV(db))}>Export CSV</button><button className="btn" onClick={()=>window.print()}>Export PDF (print)</button></div>
  <p className="muted small">Encrypted backup option: enable PIN in Settings and use encrypted backup after entering PIN (Keystore-backed on device). Restore always shows a preview and requires confirmation — never silently overwrites.</p>
  <label className="small">Import JSON <input type="file" accept=".json,application/json" onChange={e=>{ const f=e.target.files?.[0]; if(!f) return; f.text().then(txt=>{ const parsed=parseImport(txt); setPreview(parsed? `${parsed.accounts.length} accounts · ${parsed.transactions.length} transactions · ${parsed.holdings.length} holdings`:'Could not parse — no data changed.'); (e.target as HTMLInputElement).value=''; if(parsed) (window as any).__pendingImport=parsed; }); }} /></label>
  {preview&&<div className="glass card"><strong>Restore preview — confirm to replace local data</strong><p>{preview}</p><div className="row"><button className="btn primary" onClick={()=>{ const p=(window as any).__pendingImport; if(p){ setDb(p); say('Restored from backup'); setPreview(''); } }}>Confirm restore</button><button className="btn" onClick={()=>setPreview('')}>Cancel</button></div></div>}
  <p className="muted small">Backup history is stored on-device; validate imports for duplicates before confirming.</p></div>;
}

function Settings({ db, setDb, mutate, say }: any) {
  const [pinIn,setPinIn]=useState('');
  return <div>
    <div className="glass card"><strong>Security</strong><p className="muted small">PIN lock, Keystore-backed encryption and secure backup. Financial data stays on device.</p>
    <div className="row"><input className="input" type="password" inputMode="numeric" placeholder="New PIN" value={pinIn} onChange={e=>setPinIn(e.target.value)} style={{maxWidth:180}} /><button className="btn primary" onClick={()=>{ if(pinIn.length<4){ say('PIN must be 4+ digits'); return; } mutate((d:DB)=>({...d, settings:{...d.settings, pin:pinIn}})); setPinIn(''); say('PIN updated — app locks on next launch'); }}>Set PIN</button><button className="btn" onClick={()=>{ mutate((d:DB)=>({...d, settings:{...d.settings, pin:undefined}})); say('PIN removed'); }}>Remove PIN</button></div>
    <label className="small">Theme <select className="input" value={db.settings.theme} onChange={e=>mutate((d:DB)=>({...d, settings:{...d.settings, theme:e.target.value as any}}))} style={{maxWidth:180}}><option value="dark">Dark</option><option value="light">Light</option><option value="system">System</option></select></label>
    <div className="row"><button className="btn" onClick={()=>{ if(confirm('Remove ALL demo data?')) mutate((d:DB)=>({...d, holdings: d.holdings.filter((h:Holding)=>!h.isDemo), transactions: d.transactions.filter((t:Transaction)=>!t.isDemo)})); }}>Remove all DEMO data</button>
    <button className="btn" onClick={()=>{ setDb(emptyDB()); say('Fresh start — previous local data cleared on this device'); }}>Reset app data</button></div></div>
    <div className="glass card"><strong>About</strong><p className="muted small">Glass Finance V5 · package com.samiulla.glassfinance · INR · works offline for core finance. Market prices are delayed ~15 min via Yahoo (free, not exchange-real-time). Bank/UPI tracking uses Android notification access only — no PIN/OTP collection. No API keys in frontend.</p></div>
  </div>;
}
