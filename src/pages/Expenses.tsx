import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { deleteDoc, doc } from 'firebase/firestore';
import { ArrowDownLeft, Download, Plus, Receipt, Scale, Trash2, Wallet } from 'lucide-react';
import { BudgetForm, ExpenseForm, MoneyForm } from '../components/AccountForms';
import { Badge, Button, Card, Empty, PageHeader, Select, Spinner, Stat, cx, errorText, useToast } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { ALL, useData } from '../context/DataContext';
import { DEFAULT_REMIT, type RemitSettings } from '../lib/collections';
import { downloadExcel } from '../lib/csv';
import { db } from '../lib/firebase';
import { monthKey, monthLabel, money, prettyDate, shiftMonth } from '../lib/format';
import { balances, movements, useAccounts, useBudgets, useCellLogsAll, useCollections, useExpenses, useGifts, useLedger, type Budget, type Movement } from '../lib/ledger';
import { can } from '../lib/roles';
import { useSettingsDoc } from '../lib/settings';

type Tab = 'balances' | 'expenses' | 'money' | 'budgets' | 'statement';
const n2 = (v: number) => v.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const monthEnd = (m: string) => { const [y, mo] = m.split('-').map(Number); return `${m}-${String(new Date(y, mo, 0).getDate()).padStart(2, '0')}`; };

/** Every account the church keeps money in: what came in, what went out, and what is left. */
export default function Expenses() {
  const { profile } = useAuth();
  const { scope, branchName } = useData();
  const toast = useToast();
  const remit = useSettingsDoc<RemitSettings>('remittance', DEFAULT_REMIT);
  const { accounts, label } = useAccounts();
  const canWrite = can(profile?.role, 'giving.write');
  const [month, setMonth] = useState(monthKey());
  const [tab, setTab] = useState<Tab>('balances');
  const [account, setAccount] = useState('');
  const [form, setForm] = useState<null | 'expense' | 'money' | 'opening' | 'budget'>(null);
  const [editBudget, setEditBudget] = useState<Budget | null>(null);
  const collections = useCollections(); const gifts = useGifts(); const cellLogs = useCellLogsAll(); const ledger = useLedger(); const expenses = useExpenses(); const budgets = useBudgets();
  const loading = !collections || !gifts || !cellLogs || !ledger || !expenses;
  const moves = useMemo(() => movements({ collections, gifts, cellLogs, ledger, expenses, remit }), [collections, gifts, cellLogs, ledger, expenses, remit]);
  const start = `${month}-01`, end = monthEnd(month);
  const bal = useMemo(() => balances(moves, start, end), [moves, start, end]);
  const rows = accounts.map((a) => ({ a, b: bal.get(a.key) })).filter((x) => x.b && (x.b.broughtForward || x.b.in || x.b.out || x.b.remit || x.b.adjust || x.b.balance));
  // accounts that appear in the records but are not in the list (old or removed)
  [...bal.keys()].filter((k) => !accounts.some((a) => a.key === k)).forEach((k) => rows.push({ a: { key: k, label: label(k), group: 'Your accounts' }, b: bal.get(k) }));
  const tot = rows.reduce((t, { b }) => ({ bf: t.bf + b!.broughtForward, in: t.in + b!.in, remit: t.remit + b!.remit, out: t.out + b!.out, adjust: t.adjust + b!.adjust, bal: t.bal + b!.balance }), { bf: 0, in: 0, remit: 0, out: 0, adjust: 0, bal: 0 });
  const period = moves.filter((m) => m.date >= start && m.date <= end && (!account || m.account === account)).sort((a, b) => b.date.localeCompare(a.date));
  const outs = period.filter((m) => m.kind === 'out');
  const ins = (ledger ?? []).filter((e) => e.date >= start && e.date <= end && (!account || e.account === account)).sort((a, b) => b.date.localeCompare(a.date));
  const ownExpenses = (expenses ?? []).filter((e) => e.date >= start && e.date <= end && (!account || e.account === account)).sort((a, b) => b.date.localeCompare(a.date));
  const monthBudgets = (budgets ?? []).filter((b) => b.month === month);

  async function remove(col: 'expenses' | 'ledger', id: string) {
    if (!confirm('Delete this entry?')) return;
    try { await deleteDoc(doc(db, col, id)); } catch (e) { toast('err', errorText(e)); }
  }
  function exportXlsx() {
    downloadExcel(`togg-accounts-${month}.xlsx`, [
      { name: 'Balances', rows: rows.map(({ a, b }) => ({ Account: a.label, Group: a.group, 'Brought forward': b!.broughtForward, 'Money in': b!.in, [remit.label || '30%']: b!.remit, Expenses: b!.out, Adjustments: b!.adjust, Balance: b!.balance })) },
      { name: 'Movements', rows: period.map((m) => ({ Date: m.date, Account: label(m.account), What: m.what, In: m.kind === 'in' ? m.amount : '', Out: m.kind === 'out' || m.kind === 'remit' ? m.amount : '', Adjustment: m.kind === 'adjust' ? m.amount : '', Branch: branchName(m.branchId) })) },
    ]);
  }
  const tabs: [Tab, string][] = [['balances', 'Balances'], ['expenses', 'Expenses'], ['money', 'Money in & adjustments'], ['budgets', 'Budgets'], ['statement', 'Statement']];

  return (
    <div>
      <PageHeader title="Accounts & expenses" subtitle={`${monthLabel(month)} · ${(profile?.branchId ?? scope) === ALL ? 'all branches' : branchName(profile?.branchId ?? scope)}`}
        actions={<>
          <Button variant="outline" onClick={exportXlsx}><Download className="h-4 w-4" /> Excel</Button>
          {canWrite && <Button variant="outline" onClick={() => setForm('money')}><ArrowDownLeft className="h-4 w-4" /> Money in / adjust</Button>}
          {canWrite && <Button variant="gold" onClick={() => setForm('expense')}><Plus className="h-4 w-4" /> Record expense</Button>}
        </>} />
      <Card className="mb-4 flex flex-wrap items-center gap-2 p-3">
        <Button variant="ghost" size="sm" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">‹</Button>
        <span className="min-w-32 text-center text-sm font-medium">{monthLabel(month)}</span>
        <Button variant="ghost" size="sm" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">›</Button>
        <Select className="!w-auto" value={account} onChange={(e) => setAccount(e.target.value)} aria-label="Account filter">
          <option value="">All accounts</option>
          {accounts.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
        </Select>
        {canWrite && <Button size="sm" variant="ghost" onClick={() => setForm('opening')}><Scale className="h-4 w-4" /> Set an opening balance</Button>}
      </Card>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Brought forward" value={money(tot.bf)} icon={<Wallet className="h-4 w-4" />} />
        <Stat label="Money in" value={money(tot.in)} />
        <Stat label={`Expenses + ${remit.label || '30%'}`} value={money(tot.out + tot.remit)} icon={<Receipt className="h-4 w-4" />} sub={`${money(tot.remit)} ${remit.label || '30%'}`} />
        <Stat label="Balance (all accounts)" value={money(tot.bal)} sub={tot.adjust ? `incl. ${money(tot.adjust)} adjustments` : undefined} />
      </div>
      <div className="mb-4 flex flex-wrap gap-1 rounded-2xl border border-stone-200 bg-white p-1">
        {tabs.map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={cx('rounded-xl px-4 py-2 text-sm font-medium', tab === k ? 'bg-royal-800 text-white' : 'text-stone-600 hover:bg-stone-100')}>{l}</button>)}
      </div>
      {loading ? <Spinner /> : tab === 'balances' ? (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-stone-100 text-left text-xs uppercase tracking-wide text-stone-500">
                {['Account', 'Brought forward', 'Money in', remit.label || '30%', 'Expenses', 'Adjustments', 'Balance'].map((h, i) => <th key={h} className={cx('px-4 py-3 font-medium', i > 0 && 'text-right')}>{h}</th>)}
              </tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={7} className="px-4 py-8 text-center text-stone-500">No money recorded yet. Record service collections, cell offerings, or use “Money in / adjust”.</td></tr>}
                {rows.map(({ a, b }) => (
                  <tr key={a.key} className="cursor-pointer border-b border-stone-50 hover:bg-stone-50/70" onClick={() => { setAccount(a.key); setTab('statement'); }}>
                    <td className="px-4 py-2.5"><div className="font-medium text-stone-900">{a.label}</div><div className="text-[11px] text-stone-400">{a.group}{b!.openedOn && ` · opening balance from ${prettyDate(b!.openedOn)}`}</div></td>
                    {[b!.broughtForward, b!.in, b!.remit, b!.out, b!.adjust].map((v, i) => <td key={i} className={cx('px-4 py-2.5 text-right tabular-nums', (i === 2 || i === 3) && v !== 0 && 'text-red-600')}>{v ? n2(v) : '—'}</td>)}
                    <td className={cx('px-4 py-2.5 text-right font-semibold tabular-nums', b!.balance < 0 ? 'text-red-600' : 'text-emerald-700')}>{n2(b!.balance)}</td>
                  </tr>
                ))}
                <tr className="bg-royal-950 text-white">
                  <td className="px-4 py-2.5 font-semibold">TOTAL</td>
                  {[tot.bf, tot.in, tot.remit, tot.out, tot.adjust, tot.bal].map((v, i) => <td key={i} className="px-4 py-2.5 text-right font-semibold tabular-nums">{n2(v)}</td>)}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="px-4 py-3 text-xs text-stone-500">Tap an account to see its statement. Below zero is allowed — it shows money spent that is not yet recorded as received. Put old balances right with “Set an opening balance”.</p>
        </Card>
      ) : tab === 'expenses' ? (
        <Card>
          {outs.length === 0 ? <Empty icon={<Receipt />} title="No expenses this month">{canWrite && 'Use “Record expense” and choose the account the money came from.'}</Empty> : (
            <ul className="divide-y divide-stone-100">
              {outs.map((m, i) => {
                const own = ownExpenses.find((e) => e.date === m.date && e.item === m.what && Number(e.amount) === m.amount && e.account === m.account);
                return (
                  <li key={i} className="flex flex-wrap items-start gap-3 px-5 py-3 text-sm">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-stone-900">{m.what}{own?.category && <Badge color="gray">{own.category}</Badge>}</div>
                      <div className="text-xs text-stone-500">{prettyDate(m.date)} · from <b className="text-stone-700">{label(m.account)}</b>{own?.paidTo && ` · paid to ${own.paidTo}`}{own?.approvedBy && ` · approved by ${own.approvedBy}`}{m.link && <> · <Link className="underline" to={m.link}>service</Link></>}</div>
                      {own?.details && <div className="mt-0.5 text-xs text-stone-600">{own.details}</div>}
                    </div>
                    <span className="font-semibold text-red-600">{money(m.amount)}</span>
                    {own && canWrite && <button onClick={() => remove('expenses', own.id)} className="text-stone-300 hover:text-red-600" aria-label="Delete expense"><Trash2 className="h-4 w-4" /></button>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      ) : tab === 'money' ? (
        <Card>
          {ins.length === 0 ? <Empty icon={<ArrowDownLeft />} title="Nothing recorded by hand this month">Service collections, cell offerings and Giving records are counted automatically. Use “Money in / adjust” for anything else, opening balances, corrections and transfers.</Empty> : (
            <ul className="divide-y divide-stone-100">
              {ins.map((e) => (
                <li key={e.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-stone-900">{e.kind === 'opening' ? 'Opening balance' : e.kind === 'income' ? `Received${e.from ? ` from ${e.from}` : ''}` : e.transferId ? 'Transfer' : 'Adjustment'} · {label(e.account)}</div>
                    <div className="text-xs text-stone-500">{prettyDate(e.date)}{e.note && ` · ${e.note}`}{e.byName && ` · by ${e.byName}`}</div>
                  </div>
                  <span className={cx('font-semibold', e.amount < 0 ? 'text-red-600' : 'text-emerald-700')}>{e.kind === 'opening' ? '= ' : e.amount > 0 ? '+' : ''}{money(e.amount)}</span>
                  {canWrite && <button onClick={() => remove('ledger', e.id)} className="text-stone-300 hover:text-red-600" aria-label="Delete entry"><Trash2 className="h-4 w-4" /></button>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : tab === 'budgets' ? (
        <Card>
          <div className="flex items-center justify-between border-b border-stone-100 px-5 py-3"><h2 className="font-semibold text-stone-900">Budgets · {monthLabel(month)}</h2>{canWrite && <Button size="sm" onClick={() => setForm('budget')}><Plus className="h-4 w-4" /> Budget</Button>}</div>
          {monthBudgets.length === 0 ? <p className="px-5 py-6 text-sm text-stone-500">No budgets for this month.</p> : (
            <ul className="divide-y divide-stone-100">
              {monthBudgets.map((b) => {
                const spent = moves.filter((m) => m.account === b.account && m.kind === 'out' && m.date >= start && m.date <= end).reduce((t, m) => t + m.amount, 0);
                const pct = b.amount ? Math.min(100, Math.round((spent / b.amount) * 100)) : 0;
                return (
                  <li key={b.id} className="cursor-pointer px-5 py-3 text-sm hover:bg-stone-50/70" onClick={() => canWrite && setEditBudget(b)}>
                    <div className="flex justify-between"><b>{label(b.account)}</b><span>{money(spent)} of {money(b.amount)}</span></div>
                    <div className="mt-1.5 h-2 rounded-full bg-stone-100"><div className={cx('h-2 rounded-full', spent > b.amount ? 'bg-red-500' : 'bg-emerald-500')} style={{ width: `${pct}%` }} /></div>
                    <div className="mt-1 text-xs text-stone-500">{b.items.map((x) => `${x.item} ${money(x.amount)}`).join(' · ')}</div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      ) : (
        <Statement moves={period} label={label} account={account} />
      )}
      {form === 'expense' && <ExpenseForm accounts={accounts} moves={moves} onClose={() => setForm(null)} />}
      {(form === 'money' || form === 'opening') && <MoneyForm accounts={accounts} moves={moves} mode={form === 'opening' ? 'opening' : 'income'} onClose={() => setForm(null)} />}
      {(form === 'budget' || editBudget) && <BudgetForm accounts={accounts} budget={editBudget} month={month} onClose={() => { setForm(null); setEditBudget(null); }} />}
    </div>
  );
}

function Statement({ moves, label, account }: { moves: Movement[]; label: (k: string) => string; account: string }) {
  return (
    <Card>
      <div className="border-b border-stone-100 px-5 py-3"><h2 className="font-semibold text-stone-900">{account ? `Statement · ${label(account)}` : 'All movements'}</h2></div>
      {moves.length === 0 ? <p className="px-5 py-6 text-sm text-stone-500">Nothing this month.</p> : (
        <ul className="divide-y divide-stone-100">
          {moves.map((m, i) => (
            <li key={i} className="flex items-center gap-3 px-5 py-2.5 text-sm">
              <div className="min-w-0 flex-1"><div className="text-stone-900">{m.what}</div><div className="text-xs text-stone-500">{prettyDate(m.date)}{!account && ` · ${label(m.account)}`}{m.link && <> · <Link className="underline" to={m.link}>open</Link></>}</div></div>
              <span className={cx('font-semibold tabular-nums', m.kind === 'in' || (m.kind === 'adjust' && m.amount > 0) ? 'text-emerald-700' : m.kind === 'opening' ? 'text-royal-700' : 'text-red-600')}>
                {m.kind === 'in' ? '+' : m.kind === 'opening' ? '= ' : m.kind === 'adjust' ? (m.amount > 0 ? '+' : '') : '−'}{money(m.kind === 'adjust' ? m.amount : m.amount)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
