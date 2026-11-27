/**
 * Church accounts: every place money is kept, and every movement in or out of it.
 *
 * Money comes in automatically from service collections (each offering is an account), cell log
 * books (each cell is an account), and the Giving page (welfare, project, partnership and other
 * individual gifts). Anything else is recorded by hand as "money received".
 * Money goes out as expenses (from ANY account; it may go below zero) and the 30% remittance.
 * Old books can be put right with an opening balance (everything before its date is ignored)
 * or an adjustment (+/−), and money can be moved between accounts with a transfer.
 */
import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, query, where, type Query } from 'firebase/firestore';
import { ALL, useData } from '../context/DataContext';
import { useAuth } from '../context/AuthContext';
import { COLLECTION_LINES, normKey, normLines, remitLines, setAccountLabels, type RemitSettings } from './collections';
import { db } from './firebase';
import { isGlobal } from './roles';
import type { CellLog, Collection, Gift } from './types';

/** Money kept for the Head Pastor's office is stored outside any branch. */
export const OFFICE = 'office';

export type AccountGroup = 'Service offerings' | 'Cells' | 'Funds' | 'Your accounts';
export interface Account { key: string; label: string; group: AccountGroup }

export interface LedgerEntry {
  id: string;
  branchId: string;
  date: string;
  account: string;
  /** income = money received; opening = the balance from this date (older movements ignored); adjustment = +/− correction. */
  kind: 'income' | 'opening' | 'adjustment';
  amount: number;
  note: string;
  from?: string;
  transferId?: string;
  byName?: string;
}
export interface ExpenseEntry {
  id: string;
  branchId: string;
  date: string;
  account: string;
  item: string;
  amount: number;
  category: string;
  details: string;
  paidTo: string;
  approvedBy: string;
  byName?: string;
  /** Set when the expense came from another part of the system (e.g. a bus trip). */
  ref?: string;
}
export interface Budget { id: string; branchId: string; account: string; month: string; amount: number; items: { item: string; amount: number }[]; note: string }

export const EXPENSE_CATEGORIES = ['Transport', 'Fuel', 'Utilities (light, water)', 'Maintenance & repairs', 'Rent', 'Allowances', 'Welfare & support', 'Ministry & programmes', 'Equipment', 'Hospitality', 'Printing & stationery', 'Remittance', 'Other'];

/** Every account: service offerings, each cell, the funds, and the accounts the church added itself. */
export function useAccounts(): { accounts: Account[]; label: (k: string) => string } {
  const { cells } = useData();
  const { profile } = useAuth();
  const [custom, setCustom] = useState<{ key: string; label: string }[]>([]);
  useEffect(() => onSnapshot(doc(db, 'settings', 'accounts'), (d) => setCustom((d.data()?.custom as { key: string; label: string }[]) ?? []), () => setCustom([])), []);
  return useMemo(() => {
    const accounts: Account[] = [
      ...COLLECTION_LINES.map((l) => ({ key: l.key, label: l.label, group: 'Service offerings' as const })),
      ...cells.map((c) => ({ key: `cell:${c.id}`, label: `Cell: ${c.name}`, group: 'Cells' as const })),
      { key: 'welfare', label: 'Welfare', group: 'Funds' },
      { key: 'projects', label: 'Project giving', group: 'Funds' },
      { key: 'gifts', label: 'Individual giving', group: 'Funds' },
      ...(isGlobal(profile?.role) ? [{ key: 'pastorsOffice', label: "Pastor's office", group: 'Funds' as const }] : []),
      ...custom.map((c) => ({ key: c.key, label: c.label, group: 'Your accounts' as const })),
    ];
    const m = new Map(accounts.map((a) => [a.key, a.label]));
    setAccountLabels(m);
    return { accounts, label: (k: string) => m.get(normKey(k)) ?? (k.startsWith('cell:') ? 'Cell (removed)' : k) };
  }, [cells, custom, profile?.role]);
}

/** Live list of a collection for the branch in view (or all branches for the Head / Associate Pastor). */
function useBranchList<T>(name: string, extra?: (q: Query) => Query, enabled = true): T[] | null {
  const { scope } = useData();
  const { profile } = useAuth();
  const branch = profile?.branchId ?? scope;
  const [rows, setRows] = useState<T[] | null>(null);
  useEffect(() => {
    if (!enabled) { setRows([]); return; }
    const base = collection(db, name);
    let q: Query = branch === ALL ? query(base) : query(base, where('branchId', '==', branch));
    if (extra) q = extra(q);
    return onSnapshot(q, (s) => setRows(s.docs.map((d) => ({ id: d.id, ...d.data() }) as T)), (e) => { console.warn(name, e.code); setRows([]); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, branch, enabled]);
  return rows;
}
export const useLedger = (enabled = true) => useBranchList<LedgerEntry>('ledger', undefined, enabled);
export const useExpenses = (enabled = true) => useBranchList<ExpenseEntry>('expenses', undefined, enabled);
export const useBudgets = (enabled = true) => useBranchList<Budget>('budgets', undefined, enabled);
export const useCollections = (enabled = true) => useBranchList<Collection>('collections', undefined, enabled);
export const useGifts = (enabled = true) => useBranchList<Gift>('giving', undefined, enabled);
export const useCellLogsAll = (enabled = true) => useBranchList<CellLog & { id: string }>('cellLogs', undefined, enabled);

/** Pastor's office: its entries are kept outside the branches (Head / Associate Pastor only). */
export function useOffice<T>(name: 'ledger' | 'expenses' | 'budgets', enabled: boolean): T[] | null {
  const [rows, setRows] = useState<T[] | null>(null);
  useEffect(() => {
    if (!enabled) { setRows([]); return; }
    return onSnapshot(query(collection(db, name), where('branchId', '==', OFFICE)), (s) => setRows(s.docs.map((d) => ({ id: d.id, ...d.data() }) as T)), () => setRows([]));
  }, [name, enabled]);
  return rows;
}

export type MoveKind = 'in' | 'remit' | 'out' | 'adjust' | 'opening';
export interface Movement { date: string; account: string; amount: number; kind: MoveKind; what: string; link?: string; branchId: string }

/** All movements from the records (amount is positive; `kind` says the direction). */
export function movements(o: { collections?: Collection[] | null; gifts?: Gift[] | null; cellLogs?: CellLog[] | null; ledger?: LedgerEntry[] | null; expenses?: ExpenseEntry[] | null; remit: RemitSettings }): Movement[] {
  const out: Movement[] = [];
  (o.collections ?? []).forEach((c) => {
    const lines = normLines(c.lines);
    const what = c.title || c.serviceType;
    Object.entries(lines).forEach(([k, v]) => { if (v) out.push({ date: c.date, account: k, amount: v, kind: 'in', what, link: `/service-finance/${c.id}`, branchId: c.branchId }); });
    remitLines(c, o.remit).forEach((k) => { const v = Math.round((lines[k] ?? 0) * o.remit.rate) / 100; if (v) out.push({ date: c.date, account: k, amount: v, kind: 'remit', what: `${o.remit.label || `${o.remit.rate}%`} · ${what}`, link: `/service-finance/${c.id}`, branchId: c.branchId }); });
    (c.expenses ?? []).forEach((e) => { if (e.amount) out.push({ date: e.date || c.date, account: normKey(e.source) || 'kingdomOffering', amount: Number(e.amount), kind: 'out', what: e.item, link: `/service-finance/${c.id}`, branchId: c.branchId }); });
  });
  (o.gifts ?? []).forEach((g) => {
    if (g.type === 'tithe' || !g.amount) return; // tithes are counted in the service collections (see Tithes → Tally)
    const account = g.type === 'welfare' ? 'welfare' : g.type === 'partnership' ? 'pastorsOffice' : g.type === 'project' ? 'projects' : 'gifts';
    out.push({ date: g.date, account, amount: Number(g.amount), kind: 'in', what: `${g.memberName || 'Gift'} · ${g.type}`, link: '/giving', branchId: g.branchId });
  });
  (o.cellLogs ?? []).forEach((l) => (l.meetings ?? []).forEach((m, i) => {
    if (Number(m.offering)) out.push({ date: m.date || `${l.month}-${String(Math.min(28, i * 7 + 1)).padStart(2, '0')}`, account: `cell:${l.cellId}`, amount: Number(m.offering), kind: 'in', what: `Cell meeting ${i + 1} offering`, link: `/cells/${l.cellId}`, branchId: l.branchId });
  }));
  (o.ledger ?? []).forEach((e) => {
    const kind: MoveKind = e.kind === 'income' ? 'in' : e.kind === 'opening' ? 'opening' : 'adjust';
    out.push({ date: e.date, account: normKey(e.account), amount: Number(e.amount), kind, what: e.note || (e.kind === 'opening' ? 'Opening balance' : e.kind === 'income' ? `Received${e.from ? ` from ${e.from}` : ''}` : 'Adjustment'), branchId: e.branchId });
  });
  (o.expenses ?? []).forEach((e) => { if (e.amount) out.push({ date: e.date, account: normKey(e.account), amount: Number(e.amount), kind: 'out', what: e.item, branchId: e.branchId }); });
  return out;
}

export interface AccountBalance { account: string; broughtForward: number; in: number; remit: number; out: number; adjust: number; balance: number; openedOn?: string }
const r2 = (n: number) => Math.round(n * 100) / 100;
const signed = (m: Movement) => (m.kind === 'in' ? m.amount : m.kind === 'adjust' ? m.amount : m.kind === 'opening' ? 0 : -m.amount);

/**
 * Balance of each account for the period start..end (YYYY-MM-DD).
 * The latest opening balance on or before `end` starts the account afresh: older movements are ignored.
 */
export function balances(moves: Movement[], start: string, end: string): Map<string, AccountBalance> {
  const byAcc = new Map<string, Movement[]>();
  moves.forEach((m) => { if (m.date <= end) byAcc.set(m.account, [...(byAcc.get(m.account) ?? []), m]); });
  const out = new Map<string, AccountBalance>();
  byAcc.forEach((list, account) => {
    const opening = list.filter((m) => m.kind === 'opening').sort((a, b) => a.date.localeCompare(b.date)).pop();
    const live = opening ? list.filter((m) => m.kind !== 'opening' && m.date >= opening.date) : list.filter((m) => m.kind !== 'opening');
    const before = live.filter((m) => m.date < start);
    const during = live.filter((m) => m.date >= start);
    const openedInPeriod = !!opening && opening.date >= start;
    const b: AccountBalance = {
      account,
      broughtForward: r2((opening && !openedInPeriod ? opening.amount : 0) + before.reduce((t, m) => t + signed(m), 0)),
      in: r2(during.filter((m) => m.kind === 'in').reduce((t, m) => t + m.amount, 0)),
      remit: r2(during.filter((m) => m.kind === 'remit').reduce((t, m) => t + m.amount, 0)),
      out: r2(during.filter((m) => m.kind === 'out').reduce((t, m) => t + m.amount, 0)),
      adjust: r2(during.filter((m) => m.kind === 'adjust').reduce((t, m) => t + m.amount, 0) + (openedInPeriod ? opening!.amount : 0)),
      balance: 0,
      openedOn: opening?.date,
    };
    b.balance = r2(b.broughtForward + b.in - b.remit - b.out + b.adjust);
    out.set(account, b);
  });
  return out;
}

/** Balance of one account today (for warnings in forms). */
export function balanceOf(moves: Movement[], account: string, asOf: string): number {
  return balances(moves.filter((m) => m.account === normKey(account)), '0000-01-01', asOf).get(normKey(account))?.balance ?? 0;
}
