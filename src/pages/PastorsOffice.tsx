import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { addDoc, collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import { QRCodeSVG } from 'qrcode.react';
import { ArrowDownLeft, Copy, HandHeart, MessageSquare, Plus, Receipt, Share2, Trash2, UserPlus, Wallet } from 'lucide-react';
import { BudgetForm, ExpenseForm, MoneyForm } from '../components/AccountForms';
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Select, Spinner, Stat, Textarea, cx, errorText, useToast } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { DEFAULT_REMIT } from '../lib/collections';
import { db } from '../lib/firebase';
import { monthKey, monthLabel, money, prettyDate, shiftMonth, today } from '../lib/format';
import { balances, movements, useAccounts, useOffice, type Budget, type ExpenseEntry, type LedgerEntry } from '../lib/ledger';
import { publicBase, usePayments } from '../lib/settings';
import { queueSms } from '../lib/sms';
import type { Gift } from '../lib/types';

export interface Partner {
  id: string; name: string; phone: string; email: string; amount: number; frequency: string; support: string; message: string;
  status: 'new' | 'active' | 'inactive'; branchId: string; createdAt?: { toDate(): Date };
}
export const FREQUENCIES = ['Monthly', 'Quarterly', 'Yearly', 'One-time'];
const ACCOUNT = 'pastorsOffice';
type Tab = 'received' | 'expenses' | 'budgets' | 'partners' | 'share';

/** The Head Pastor's office: money received, expenses, budgets, partners and the partnership form. */
export default function PastorsOffice() {
  const toast = useToast();
  const { accounts } = useAccounts();
  const payments = usePayments();
  const [month, setMonth] = useState(monthKey());
  const [tab, setTab] = useState<Tab>('received');
  const [form, setForm] = useState<null | 'money' | 'expense' | 'budget' | 'partner' | 'sms'>(null);
  const ledger = useOffice<LedgerEntry>('ledger', true);
  const expenses = useOffice<ExpenseEntry>('expenses', true);
  const budgets = useOffice<Budget>('budgets', true);
  const [gifts, setGifts] = useState<Gift[] | null>(null);
  const [partners, setPartners] = useState<Partner[] | null>(null);
  useEffect(() => onSnapshot(query(collection(db, 'giving'), where('type', '==', 'partnership')), (s) => setGifts(s.docs.map((d) => ({ id: d.id, ...d.data() }) as Gift)), () => setGifts([])), []);
  useEffect(() => onSnapshot(query(collection(db, 'partners')), (s) => setPartners(s.docs.map((d) => ({ id: d.id, ...d.data() }) as Partner).sort((a, b) => (b.createdAt?.toDate().getTime() ?? 0) - (a.createdAt?.toDate().getTime() ?? 0))), () => setPartners([])), []);
  const moves = useMemo(() => movements({ ledger, expenses, gifts, remit: DEFAULT_REMIT }).filter((m) => m.account === ACCOUNT), [ledger, expenses, gifts]);
  const start = `${month}-01`, end = `${month}-31`;
  const b = balances(moves, start, end).get(ACCOUNT);
  const received = moves.filter((m) => (m.kind === 'in' || m.kind === 'adjust' || m.kind === 'opening') && m.date >= start && m.date <= end).sort((x, y) => y.date.localeCompare(x.date));
  const spent = (expenses ?? []).filter((e) => e.date >= start && e.date <= end).sort((x, y) => y.date.localeCompare(x.date));
  const budget = (budgets ?? []).find((x) => x.month === month);
  const active = (partners ?? []).filter((p) => p.status !== 'inactive');
  const monthlyPledged = active.reduce((t, p) => t + (p.frequency === 'Monthly' ? Number(p.amount) || 0 : p.frequency === 'Quarterly' ? (Number(p.amount) || 0) / 3 : p.frequency === 'Yearly' ? (Number(p.amount) || 0) / 12 : 0), 0);
  const base = publicBase(payments);
  const partnerLink = `${base}/partner`, payLink = `${base}/pay?for=partnership`;
  const paidBy = (p: Partner) => (gifts ?? []).filter((g) => g.memberName?.toLowerCase() === p.name.toLowerCase() || (p.phone && g.reference?.includes(p.phone))).reduce((t, g) => t + g.amount, 0);

  async function remove(col: 'expenses' | 'ledger' | 'partners', id: string) {
    if (!confirm('Delete this?')) return;
    try { await deleteDoc(doc(db, col, id)); } catch (e) { toast('err', errorText(e)); }
  }
  const tabs: [Tab, string][] = [['received', 'Money received'], ['expenses', 'Expenses'], ['budgets', 'Budget'], ['partners', `Partners (${active.length})`], ['share', 'Partnership form & link']];
  return (
    <div>
      <PageHeader title="Pastor's office" subtitle={`Office finances and partners · ${monthLabel(month)}`} actions={<>
        <Button variant="outline" onClick={() => setForm('money')}><ArrowDownLeft className="h-4 w-4" /> Money received</Button>
        <Button variant="gold" onClick={() => setForm('expense')}><Plus className="h-4 w-4" /> Expense</Button>
      </>} />
      <Card className="mb-4 flex items-center gap-2 p-3">
        <Button size="sm" variant="ghost" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">‹</Button>
        <span className="text-sm font-medium">{monthLabel(month)}</span>
        <Button size="sm" variant="ghost" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">›</Button>
      </Card>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Received this month" value={money(b?.in ?? 0)} icon={<Wallet className="h-4 w-4" />} sub={`brought forward ${money(b?.broughtForward ?? 0)}`} />
        <Stat label="Expenses" value={money(b?.out ?? 0)} icon={<Receipt className="h-4 w-4" />} sub={budget ? `budget ${money(budget.amount)}` : 'no budget set'} />
        <Stat label="Balance" value={money(b?.balance ?? 0)} />
        <Stat label="Partners" value={active.length} icon={<HandHeart className="h-4 w-4" />} sub={`≈ ${money(monthlyPledged)} a month pledged`} />
      </div>
      <div className="mb-4 flex flex-wrap gap-1 rounded-2xl border border-stone-200 bg-white p-1">
        {tabs.map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={cx('rounded-xl px-4 py-2 text-sm font-medium', tab === k ? 'bg-royal-800 text-white' : 'text-stone-600 hover:bg-stone-100')}>{l}</button>)}
      </div>
      {!ledger || !expenses || !gifts || !partners ? <Spinner /> : tab === 'received' ? (
        <Card>
          {received.length === 0 ? <Empty icon={<ArrowDownLeft />} title="Nothing received this month">Partnership payments (online or recorded on the Giving page as “Partnership”) appear here by themselves. Use “Money received” for anything else.</Empty> : (
            <ul className="divide-y divide-stone-100">
              {received.map((m, i) => {
                const own = (ledger ?? []).find((e) => e.date === m.date && Number(e.amount) === m.amount && (e.note === m.what || m.what.includes(e.from ?? '#')));
                return (
                  <li key={i} className="flex items-center gap-3 px-5 py-3 text-sm">
                    <div className="min-w-0 flex-1"><div className="font-medium text-stone-900">{m.what}</div><div className="text-xs text-stone-500">{prettyDate(m.date)}{m.link ? ' · Giving record' : ''}</div></div>
                    <span className={cx('font-semibold', m.kind === 'adjust' && m.amount < 0 ? 'text-red-600' : 'text-emerald-700')}>{m.kind === 'opening' ? '= ' : '+'}{money(m.amount)}</span>
                    {own && <button onClick={() => remove('ledger', own.id)} className="text-stone-300 hover:text-red-600" aria-label="Delete"><Trash2 className="h-4 w-4" /></button>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      ) : tab === 'expenses' ? (
        <Card>
          {spent.length === 0 ? <Empty icon={<Receipt />} title="No office expenses this month" /> : (
            <ul className="divide-y divide-stone-100">
              {spent.map((e) => (
                <li key={e.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                  <div className="min-w-0 flex-1"><div className="font-medium text-stone-900">{e.item}</div><div className="text-xs text-stone-500">{prettyDate(e.date)}{e.category && ` · ${e.category}`}{e.paidTo && ` · paid to ${e.paidTo}`}{e.details && ` · ${e.details}`}</div></div>
                  <span className="font-semibold text-red-600">{money(e.amount)}</span>
                  <button onClick={() => remove('expenses', e.id)} className="text-stone-300 hover:text-red-600" aria-label="Delete"><Trash2 className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : tab === 'budgets' ? (
        <Card className="p-5">
          {budget ? (
            <div className="space-y-2 text-sm">
              {budget.items.map((x, i) => <div key={i} className="flex justify-between border-b border-stone-100 pb-1"><span>{x.item}</span><b>{money(x.amount)}</b></div>)}
              <div className="flex justify-between font-semibold"><span>Total</span><span>{money(budget.amount)} · spent {money(b?.out ?? 0)}</span></div>
              {budget.note && <p className="text-stone-500">{budget.note}</p>}
            </div>
          ) : <p className="text-sm text-stone-500">No budget for {monthLabel(month)}.</p>}
          <Button className="mt-4" variant="outline" onClick={() => setForm('budget')}>{budget ? 'Edit budget' : 'Set budget'}</Button>
        </Card>
      ) : tab === 'partners' ? (
        <Card>
          <div className="flex flex-wrap gap-2 border-b border-stone-100 px-5 py-3">
            <Button size="sm" onClick={() => setForm('partner')}><UserPlus className="h-4 w-4" /> Add partner</Button>
            <Button size="sm" variant="outline" disabled={!active.some((p) => p.phone)} onClick={() => setForm('sms')}><MessageSquare className="h-4 w-4" /> Text partners</Button>
          </div>
          {partners.length === 0 ? <Empty icon={<HandHeart />} title="No partners yet">Share the partnership form (last tab) — people who sign up appear here.</Empty> : (
            <ul className="divide-y divide-stone-100">
              {partners.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-stone-900">{p.name} <Badge color={p.status === 'active' ? 'green' : p.status === 'new' ? 'gold' : 'gray'}>{p.status}</Badge></div>
                    <div className="text-xs text-stone-500">{p.phone}{p.email && ` · ${p.email}`} · {p.amount ? `${money(p.amount)} ${p.frequency.toLowerCase()}` : p.frequency} · {p.support}{paidBy(p) ? ` · paid ${money(paidBy(p))} online` : ''}</div>
                    {p.message && <div className="mt-0.5 text-xs text-stone-600">“{p.message}”</div>}
                  </div>
                  <Select className="!w-auto !py-1.5 text-xs" value={p.status} onChange={(e) => updateDoc(doc(db, 'partners', p.id), { status: e.target.value }).catch((err) => toast('err', errorText(err)))} aria-label="Partner status">
                    <option value="new">New</option><option value="active">Active</option><option value="inactive">Inactive</option>
                  </Select>
                  <button onClick={() => remove('partners', p.id)} className="text-stone-300 hover:text-red-600" aria-label="Delete partner"><Trash2 className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {[['Partnership form', 'People sign up as partners of the office (name, phone, amount, how often).', partnerLink], ['Pay as a partner', 'Paystack MoMo / card. The money is recorded in this office automatically.', payLink]].map(([t, d, link]) => (
            <Card key={t} className="p-5 text-center">
              <h3 className="font-semibold text-stone-900">{t}</h3><p className="mb-3 text-sm text-stone-500">{d}</p>
              <div className="inline-block rounded-2xl border border-stone-200 p-3"><QRCodeSVG value={link} size={170} fgColor="#0a2b40" /></div>
              <p className="mt-2 break-all font-mono text-xs text-stone-600">{link}</p>
              <div className="mt-3 flex justify-center gap-2">
                <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(link).then(() => toast('ok', 'Link copied.'))}><Copy className="h-4 w-4" /> Copy</Button>
                <a href={link} target="_blank" rel="noreferrer"><Button size="sm" variant="outline"><Share2 className="h-4 w-4" /> Open</Button></a>
              </div>
            </Card>
          ))}
        </div>
      )}
      {form === 'money' && <MoneyForm accounts={accounts} moves={moves} fixedAccount={ACCOUNT} onClose={() => setForm(null)} />}
      {form === 'expense' && <ExpenseForm accounts={accounts} moves={moves} fixedAccount={ACCOUNT} onClose={() => setForm(null)} />}
      {form === 'budget' && <BudgetForm accounts={accounts} fixedAccount={ACCOUNT} budget={budget} month={month} onClose={() => setForm(null)} />}
      {form === 'partner' && <PartnerForm onClose={() => setForm(null)} />}
      {form === 'sms' && <TextPartners partners={active.filter((p) => p.phone)} payLink={payLink} onClose={() => setForm(null)} />}
    </div>
  );
}

function PartnerForm({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [d, setD] = useState({ name: '', phone: '', email: '', amount: 0, frequency: 'Monthly', support: 'Finance and prayer', message: '' });
  async function save(e: FormEvent) {
    e.preventDefault();
    try { await addDoc(collection(db, 'partners'), { ...d, amount: Number(d.amount) || 0, status: 'active', branchId: 'office', joinedOn: today(), createdAt: serverTimestamp() }); toast('ok', 'Partner added.'); onClose(); }
    catch (err) { toast('err', errorText(err)); }
  }
  return (
    <Modal open onClose={onClose} title="Add partner">
      <form onSubmit={save} className="space-y-4"><PartnerFields d={d} setD={setD} />
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit">Save</Button></div>
      </form>
    </Modal>
  );
}

export function PartnerFields({ d, setD }: { d: { name: string; phone: string; email: string; amount: number; frequency: string; support: string; message: string }; setD: (x: typeof d) => void }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Full name" className="sm:col-span-2"><Input required maxLength={80} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></Field>
      <Field label="Phone"><Input required maxLength={30} inputMode="tel" value={d.phone} onChange={(e) => setD({ ...d, phone: e.target.value })} /></Field>
      <Field label="Email (optional)"><Input type="email" maxLength={120} value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} /></Field>
      <Field label="I will support with (GH₵)"><Input type="number" min={0} step="0.01" value={d.amount || ''} onChange={(e) => setD({ ...d, amount: Number(e.target.value) })} /></Field>
      <Field label="How often"><Select value={d.frequency} onChange={(e) => setD({ ...d, frequency: e.target.value })}>{FREQUENCIES.map((f) => <option key={f}>{f}</option>)}</Select></Field>
      <Field label="Support" className="sm:col-span-2"><Select value={d.support} onChange={(e) => setD({ ...d, support: e.target.value })}>{['Finance and prayer', 'Finance', 'Prayer', 'Service / skills'].map((f) => <option key={f}>{f}</option>)}</Select></Field>
      <Field label="Message (optional)" className="sm:col-span-2"><Textarea rows={2} maxLength={500} value={d.message} onChange={(e) => setD({ ...d, message: e.target.value })} /></Field>
    </div>
  );
}

function TextPartners({ partners, payLink, onClose }: { partners: Partner[]; payLink: string; onClose: () => void }) {
  const { profile } = useAuth();
  const toast = useToast();
  const [text, setText] = useState(`Dear partner, thank you for standing with the Pastor's office. You can give your partnership seed here: ${payLink} God bless you. - {church}`);
  const [busy, setBusy] = useState(false);
  async function send(e: FormEvent) {
    e.preventDefault(); setBusy(true);
    try {
      const r = await queueSms({ branchId: null, message: text, audience: { type: 'custom', phones: partners.map((p) => p.phone) }, label: 'Partners', createdBy: profile?.uid, createdByName: profile?.displayName, estimate: partners.length });
      toast(r.delivered ? 'ok' : 'err', r.delivered ? `Sent to ${partners.length} partner(s).` : `Not sent: ${r.error ?? ''}`); if (r.delivered) onClose();
    } catch (err) { toast('err', errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title={`Text ${partners.length} partner(s)`}>
      <form onSubmit={send} className="space-y-4"><Textarea rows={5} required value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Send SMS</Button></div>
      </form>
    </Modal>
  );
}
