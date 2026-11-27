import { useMemo, useState, type FormEvent } from 'react';
import { addDoc, collection, doc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ALL, useData } from '../context/DataContext';
import { db } from '../lib/firebase';
import { money, monthKey, today } from '../lib/format';
import { EXPENSE_CATEGORIES, OFFICE, type Account, type Budget, type Movement, balanceOf } from '../lib/ledger';
import { Button, Field, Input, Modal, Select, Textarea, cx, errorText, useToast } from './ui';

/** Where an entry is filed: the Pastor's office is outside the branches; everything else in a branch. */
export function useEntryBranch() {
  const { profile } = useAuth();
  const { scope, branches } = useData();
  return (account: string, chosen?: string) => (account === 'pastorsOffice' ? OFFICE : profile?.branchId ?? chosen ?? (scope !== ALL ? scope : branches[0]?.id ?? ''));
}

/** Account picker grouped like the books, with "add a new account" for anything not listed. */
export function AccountSelect({ value, onChange, accounts, allowNew = true, label = 'Account', exclude }: { value: string; onChange: (key: string) => void; accounts: Account[]; allowNew?: boolean; label?: string; exclude?: string }) {
  const { profile } = useAuth();
  const toast = useToast();
  const groups = useMemo(() => [...new Set(accounts.map((a) => a.group))], [accounts]);
  async function addNew() {
    const name = prompt('Name of the new account (e.g. Building fund, Media account, Youth ministry):')?.trim();
    if (!name) return;
    const key = `acct_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 30)}`;
    try {
      const custom = [...accounts.filter((a) => a.group === 'Your accounts').map((a) => ({ key: a.key, label: a.label })).filter((a) => a.key !== key), { key, label: name }];
      await setDoc(doc(db, 'settings', 'accounts'), { custom, by: profile?.displayName ?? '', at: serverTimestamp() }, { merge: true });
      onChange(key);
    } catch (e) { toast('err', errorText(e)); }
  }
  return (
    <Field label={label}>
      <div className="flex gap-2">
        <Select required value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
          <option value="">Choose…</option>
          {groups.map((g) => (
            <optgroup key={g} label={g}>
              {accounts.filter((a) => a.group === g && a.key !== exclude).map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
            </optgroup>
          ))}
        </Select>
        {allowNew && <Button type="button" variant="outline" onClick={addNew} title="Add a new account"><Plus className="h-4 w-4" /></Button>}
      </div>
    </Field>
  );
}

function BalanceHint({ moves, account, change }: { moves: Movement[]; account: string; change: number }) {
  if (!account) return null;
  const now = balanceOf(moves, account, '9999-12-31');
  const after = Math.round((now + change) * 100) / 100;
  return (
    <p className={cx('rounded-xl px-3 py-2 text-xs', after < 0 ? 'bg-amber-50 text-amber-800' : 'bg-stone-50 text-stone-600')}>
      Balance now {money(now)} → after this {money(after)}.{after < 0 && ' It will go below zero — that is allowed (e.g. money not yet recorded); put it right later with an adjustment or opening balance.'}
    </p>
  );
}

/** Record an expense from any account. It may take the account below zero. */
export function ExpenseForm({ accounts, moves, onClose, fixedAccount, defaults }: { accounts: Account[]; moves: Movement[]; onClose: () => void; fixedAccount?: string; defaults?: Partial<{ item: string; category: string; amount: number; ref: string }> }) {
  const { profile } = useAuth();
  const { branches, scope } = useData();
  const toast = useToast();
  const branchOf = useEntryBranch();
  const [d, setD] = useState({ date: today(), account: fixedAccount ?? '', category: defaults?.category ?? '', item: defaults?.item ?? '', amount: defaults?.amount ?? 0, details: '', paidTo: '', approvedBy: '', branchId: '' });
  const [busy, setBusy] = useState(false);
  const needBranch = !profile?.branchId && scope === ALL && d.account !== 'pastorsOffice';
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!(Number(d.amount) > 0)) { toast('err', 'Enter the amount.'); return; }
    setBusy(true);
    try {
      const { branchId: chosen, ...rest } = d;
      await addDoc(collection(db, 'expenses'), { ...rest, amount: Number(d.amount), item: d.item.trim(), branchId: branchOf(d.account, chosen || undefined), byName: profile?.displayName ?? '', by: profile?.uid ?? '', ...(defaults?.ref ? { ref: defaults.ref } : {}), createdAt: serverTimestamp() });
      toast('ok', 'Expense recorded.'); onClose();
    } catch (err) { toast('err', errorText(err)); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title="Record expense">
      <form onSubmit={save} className="space-y-4">
        {!fixedAccount && <AccountSelect value={d.account} onChange={(account) => setD({ ...d, account })} accounts={accounts} label="Taken from (account)" />}
        {needBranch && <Field label="Branch"><Select required value={d.branchId} onChange={(e) => setD({ ...d, branchId: e.target.value })}><option value="">Choose…</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date"><Input type="date" required value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} /></Field>
          <Field label="Category"><Select value={d.category} onChange={(e) => setD({ ...d, category: e.target.value })}><option value="">—</option>{EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="What for" className="sm:col-span-2"><Input required value={d.item} onChange={(e) => setD({ ...d, item: e.target.value })} placeholder="e.g. Transport for cell leaders" /></Field>
          <Field label="Amount (GH₵)"><Input required type="number" min={0.01} step="0.01" value={d.amount || ''} onChange={(e) => setD({ ...d, amount: Number(e.target.value) })} /></Field>
          <Field label="Paid to"><Input value={d.paidTo} onChange={(e) => setD({ ...d, paidTo: e.target.value })} /></Field>
          <Field label="Approved by"><Input value={d.approvedBy} onChange={(e) => setD({ ...d, approvedBy: e.target.value })} /></Field>
          <Field label="Details"><Input value={d.details} onChange={(e) => setD({ ...d, details: e.target.value })} placeholder="Receipt no., what exactly" /></Field>
        </div>
        <BalanceHint moves={moves} account={d.account} change={-(Number(d.amount) || 0)} />
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Save expense</Button></div>
      </form>
    </Modal>
  );
}

/** Money received, an opening balance, an adjustment, or a transfer between two accounts. */
export function MoneyForm({ accounts, moves, onClose, mode: startMode = 'income', fixedAccount }: { accounts: Account[]; moves: Movement[]; onClose: () => void; mode?: 'income' | 'opening' | 'adjustment' | 'transfer'; fixedAccount?: string }) {
  const { profile } = useAuth();
  const { branches, scope } = useData();
  const toast = useToast();
  const branchOf = useEntryBranch();
  const [mode, setMode] = useState(startMode);
  const [d, setD] = useState({ date: today(), account: fixedAccount ?? '', to: '', amount: 0, from: '', note: '', branchId: '' });
  const [busy, setBusy] = useState(false);
  const needBranch = !profile?.branchId && scope === ALL && d.account !== 'pastorsOffice';
  const help = {
    income: 'Money that came in and is not recorded elsewhere (e.g. office receipts, a donation, money brought from last month).',
    opening: 'Sets the account to this balance on this date. Everything recorded before the date is ignored — use it when the old books are not reliable.',
    adjustment: 'Corrects the balance up (+) or down (−) without an expense, e.g. a counting mistake.',
    transfer: 'Moves money from one account to another (e.g. from Kingdom offering to the Building fund).',
  }[mode];
  async function save(e: FormEvent) {
    e.preventDefault();
    const amount = Number(d.amount);
    if (!amount || (mode !== 'adjustment' && mode !== 'opening' && amount < 0)) { toast('err', 'Enter the amount.'); return; }
    setBusy(true);
    try {
      const base = { date: d.date, note: d.note.trim(), byName: profile?.displayName ?? '', by: profile?.uid ?? '', createdAt: serverTimestamp() };
      if (mode === 'transfer') {
        if (!d.to || d.to === d.account) { toast('err', 'Choose a different account to move the money to.'); setBusy(false); return; }
        const b = writeBatch(db); const tid = doc(collection(db, 'ledger')).id;
        b.set(doc(collection(db, 'ledger')), { ...base, kind: 'adjustment', account: d.account, amount: -amount, branchId: branchOf(d.account, d.branchId || undefined), transferId: tid, note: d.note.trim() || 'Transfer out' });
        b.set(doc(collection(db, 'ledger')), { ...base, kind: 'adjustment', account: d.to, amount, branchId: branchOf(d.to, d.branchId || undefined), transferId: tid, note: d.note.trim() || 'Transfer in' });
        await b.commit();
      } else {
        await addDoc(collection(db, 'ledger'), { ...base, kind: mode, account: d.account, amount, from: d.from.trim(), branchId: branchOf(d.account, d.branchId || undefined) });
      }
      toast('ok', 'Saved.'); onClose();
    } catch (err) { toast('err', errorText(err)); setBusy(false); }
  }
  const change = mode === 'opening' ? Number(d.amount) - balanceOf(moves, d.account, '9999-12-31') : mode === 'transfer' ? -Number(d.amount) : Number(d.amount);
  return (
    <Modal open onClose={onClose} title="Money in, balances & transfers">
      <form onSubmit={save} className="space-y-4">
        <div className="flex flex-wrap gap-1 rounded-xl border border-stone-200 p-1">
          {([['income', 'Money received'], ['opening', 'Opening balance'], ['adjustment', 'Adjustment'], ['transfer', 'Transfer']] as const).map(([k, l]) => (
            <button type="button" key={k} onClick={() => setMode(k)} className={cx('flex-1 rounded-lg px-3 py-1.5 text-sm', mode === k ? 'bg-royal-800 text-white' : 'text-stone-600')}>{l}</button>
          ))}
        </div>
        <p className="text-xs text-stone-500">{help}</p>
        {!fixedAccount && <AccountSelect value={d.account} onChange={(account) => setD({ ...d, account })} accounts={accounts} label={mode === 'transfer' ? 'From account' : 'Account'} />}
        {mode === 'transfer' && <AccountSelect value={d.to} onChange={(to) => setD({ ...d, to })} accounts={accounts} label="To account" exclude={d.account} />}
        {needBranch && <Field label="Branch"><Select required value={d.branchId} onChange={(e) => setD({ ...d, branchId: e.target.value })}><option value="">Choose…</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date"><Input type="date" required value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} /></Field>
          <Field label={mode === 'opening' ? 'Balance on that date (GH₵)' : mode === 'adjustment' ? 'Amount (+ or −)' : 'Amount (GH₵)'}><Input required type="number" step="0.01" value={d.amount || ''} onChange={(e) => setD({ ...d, amount: Number(e.target.value) })} /></Field>
          {mode === 'income' && <Field label="Received from"><Input value={d.from} onChange={(e) => setD({ ...d, from: e.target.value })} placeholder="Name or source" /></Field>}
          <Field label="Note" className={mode === 'income' ? '' : 'sm:col-span-2'}><Input value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} placeholder={mode === 'opening' ? 'e.g. Balance brought from the old book' : ''} /></Field>
        </div>
        <BalanceHint moves={moves} account={d.account} change={change} />
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Save</Button></div>
      </form>
    </Modal>
  );
}

/** A month's budget for one account, item by item. */
export function BudgetForm({ accounts, onClose, budget, fixedAccount, month: m0 }: { accounts: Account[]; onClose: () => void; budget?: Budget | null; fixedAccount?: string; month?: string }) {
  const { profile } = useAuth();
  const toast = useToast();
  const branchOf = useEntryBranch();
  const [d, setD] = useState({ account: budget?.account ?? fixedAccount ?? '', month: budget?.month ?? m0 ?? monthKey(), items: budget?.items?.length ? budget.items : [{ item: '', amount: 0 }], note: budget?.note ?? '' });
  const [busy, setBusy] = useState(false);
  const total = d.items.reduce((t, x) => t + (Number(x.amount) || 0), 0);
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const branchId = budget?.branchId ?? branchOf(d.account);
      const items = d.items.filter((x) => x.item.trim() || x.amount).map((x) => ({ item: x.item.trim(), amount: Number(x.amount) || 0 }));
      await setDoc(doc(db, 'budgets', budget?.id ?? `${branchId}_${d.account}_${d.month}`), { branchId, account: d.account, month: d.month, items, amount: total, note: d.note.trim(), byName: profile?.displayName ?? '', updatedAt: serverTimestamp() });
      toast('ok', 'Budget saved.'); onClose();
    } catch (err) { toast('err', errorText(err)); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title="Budget">
      <form onSubmit={save} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {!fixedAccount && <div className="sm:col-span-2"><AccountSelect value={d.account} onChange={(account) => setD({ ...d, account })} accounts={accounts} /></div>}
          <Field label="Month"><Input type="month" required value={d.month} onChange={(e) => setD({ ...d, month: e.target.value })} /></Field>
        </div>
        <div className="space-y-2">
          {d.items.map((x, i) => (
            <div key={i} className="grid grid-cols-[1fr_8rem_2rem] gap-2">
              <Input value={x.item} onChange={(e) => setD({ ...d, items: d.items.map((y, j) => (j === i ? { ...y, item: e.target.value } : y)) })} placeholder="Budget item, e.g. Transport" aria-label="Budget item" />
              <Input type="number" min={0} step="0.01" value={x.amount || ''} onChange={(e) => setD({ ...d, items: d.items.map((y, j) => (j === i ? { ...y, amount: Number(e.target.value) } : y)) })} aria-label="Budget amount" />
              <button type="button" onClick={() => setD({ ...d, items: d.items.filter((_, j) => j !== i) })} className="text-stone-400 hover:text-red-600" aria-label="Remove"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
          <Button type="button" size="sm" variant="outline" onClick={() => setD({ ...d, items: [...d.items, { item: '', amount: 0 }] })}><Plus className="h-4 w-4" /> Add item</Button>
        </div>
        <Field label="Note"><Textarea rows={2} value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} /></Field>
        <div className="flex items-center justify-between"><b>Total {money(total)}</b><div className="flex gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Save budget</Button></div></div>
      </form>
    </Modal>
  );
}
