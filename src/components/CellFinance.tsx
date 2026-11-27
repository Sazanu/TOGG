import { useEffect, useMemo, useState } from 'react';
import { collection, deleteDoc, doc, onSnapshot, query, where } from 'firebase/firestore';
import { Bus, Plus, Trash2, Wallet } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DEFAULT_REMIT } from '../lib/collections';
import { db } from '../lib/firebase';
import { money, monthKey, monthLabel, prettyDate, shiftMonth } from '../lib/format';
import { balances, movements, useAccounts, type Budget, type ExpenseEntry, type LedgerEntry } from '../lib/ledger';
import { isGlobal } from '../lib/roles';
import type { Cell, CellLog } from '../lib/types';
import { BudgetForm, ExpenseForm, MoneyForm } from './AccountForms';
import { Button, Card, Stat, cx, errorText, useToast } from './ui';

/** Who sees a cell's money: Head / Associate Pastor, the branch pastor, and the cell pastor — not the cell leader. */
export function useCanSeeCellMoney(cell: Cell | undefined): boolean {
  const { profile } = useAuth();
  if (!cell || !profile) return false;
  return isGlobal(profile.role) || (profile.role === 'branch_pastor' && profile.branchId === cell.branchId) || (profile.pastorCellIds ?? []).includes(cell.id);
}

function useCellList<T>(name: string, cell: Cell, field: 'account' | 'cellId'): T[] | null {
  const [rows, setRows] = useState<T[] | null>(null);
  useEffect(() => onSnapshot(query(collection(db, name), where('branchId', '==', cell.branchId), where(field, '==', field === 'account' ? `cell:${cell.id}` : cell.id)),
    (s) => setRows(s.docs.map((d) => ({ id: d.id, ...d.data() }) as T)), () => setRows([])), [name, cell.id, cell.branchId, field]);
  return rows;
}

/** A cell's money: its meeting offerings, its expenses (e.g. transport), its budget and its balance. */
export default function CellFinance({ cell }: { cell: Cell }) {
  const toast = useToast();
  const { accounts } = useAccounts();
  const account = `cell:${cell.id}`;
  const [month, setMonth] = useState(monthKey());
  const [form, setForm] = useState<null | 'expense' | 'transport' | 'money' | 'budget'>(null);
  const logs = useCellList<CellLog>('cellLogs', cell, 'cellId');
  const expenses = useCellList<ExpenseEntry>('expenses', cell, 'account');
  const ledger = useCellList<LedgerEntry>('ledger', cell, 'account');
  const budgets = useCellList<Budget>('budgets', cell, 'account');
  const moves = useMemo(() => movements({ cellLogs: logs, expenses, ledger, remit: DEFAULT_REMIT }), [logs, expenses, ledger]);
  const start = `${month}-01`, end = `${month}-31`;
  const b = balances(moves, start, end).get(account);
  const budget = (budgets ?? []).find((x) => x.month === month);
  const spent = (expenses ?? []).filter((e) => e.date >= start && e.date <= end).sort((a, c) => c.date.localeCompare(a.date));
  async function remove(id: string) {
    if (!confirm('Delete this expense?')) return;
    try { await deleteDoc(doc(db, 'expenses', id)); } catch (e) { toast('err', errorText(e)); }
  }
  return (
    <Card className="mb-6">
      <div className="flex flex-wrap items-center gap-2 border-b border-stone-100 px-5 py-3">
        <h2 className="font-semibold text-stone-900">Cell money &amp; budget</h2>
        <span className="text-xs text-stone-500">Pastors only — the cell leader does not see this</span>
        <div className="ml-auto flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">‹</Button>
          <span className="text-sm font-medium">{monthLabel(month)}</span>
          <Button size="sm" variant="ghost" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">›</Button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 p-4 lg:grid-cols-4">
        <Stat label="Brought forward" value={money(b?.broughtForward ?? 0)} icon={<Wallet className="h-4 w-4" />} />
        <Stat label="Cell offerings" value={money(b?.in ?? 0)} sub="from the log book" />
        <Stat label="Expenses" value={money(b?.out ?? 0)} sub={budget ? `budget ${money(budget.amount)}` : 'no budget'} />
        <Stat label="Balance" value={money(b?.balance ?? 0)} sub={b?.adjust ? `incl. ${money(b.adjust)} adjustments` : undefined} />
      </div>
      <div className="flex flex-wrap gap-2 px-4 pb-3">
        <Button size="sm" variant="gold" onClick={() => setForm('transport')}><Bus className="h-4 w-4" /> Transport expense</Button>
        <Button size="sm" variant="outline" onClick={() => setForm('expense')}><Plus className="h-4 w-4" /> Other expense</Button>
        <Button size="sm" variant="outline" onClick={() => setForm('budget')}>{budget ? 'Edit budget' : 'Set budget'}</Button>
        <Button size="sm" variant="ghost" onClick={() => setForm('money')}>Money in / opening balance</Button>
      </div>
      {budget && (
        <div className="mx-4 mb-3 rounded-xl bg-stone-50 p-3 text-xs text-stone-600">
          <b>Budget:</b> {budget.items.map((x) => `${x.item} ${money(x.amount)}`).join(' · ')}
          <div className="mt-1.5 h-2 rounded-full bg-stone-200"><div className={cx('h-2 rounded-full', (b?.out ?? 0) > budget.amount ? 'bg-red-500' : 'bg-emerald-500')} style={{ width: `${budget.amount ? Math.min(100, ((b?.out ?? 0) / budget.amount) * 100) : 0}%` }} /></div>
        </div>
      )}
      {spent.length > 0 && (
        <ul className="divide-y divide-stone-100 border-t border-stone-100">
          {spent.map((e) => (
            <li key={e.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
              <div className="min-w-0 flex-1"><div className="font-medium text-stone-900">{e.item}</div><div className="text-xs text-stone-500">{prettyDate(e.date)}{e.category && ` · ${e.category}`}{e.paidTo && ` · paid to ${e.paidTo}`}</div></div>
              <span className="font-semibold text-red-600">{money(e.amount)}</span>
              <button onClick={() => remove(e.id)} className="text-stone-300 hover:text-red-600" aria-label="Delete expense"><Trash2 className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      )}
      {(form === 'expense' || form === 'transport') && <ExpenseForm accounts={accounts} moves={moves} fixedAccount={account} defaults={form === 'transport' ? { category: 'Transport', item: `Transport — ${cell.name}` } : undefined} onClose={() => setForm(null)} />}
      {form === 'money' && <MoneyForm accounts={accounts} moves={moves} fixedAccount={account} mode="opening" onClose={() => setForm(null)} />}
      {form === 'budget' && <BudgetForm accounts={accounts} fixedAccount={account} budget={budget} month={month} onClose={() => setForm(null)} />}
    </Card>
  );
}
