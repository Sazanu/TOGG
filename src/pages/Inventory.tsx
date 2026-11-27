import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { addDoc, collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import { Boxes, Download, Plus, Printer, Search } from 'lucide-react';
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Select, Spinner, Stat, Textarea, cx, errorText, useToast } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { ALL, useData } from '../context/DataContext';
import { downloadExcel } from '../lib/csv';
import { CONDITIONS, INVENTORY_CATEGORIES, deptForm, type Condition, type InventoryItem } from '../lib/deptForms';
import { db } from '../lib/firebase';
import { money, today } from '../lib/format';

/** Church property in one branch (kept by the Organising department). */
export function useInventory(branchId: string | undefined | null): InventoryItem[] | null {
  const [items, setItems] = useState<InventoryItem[] | null>(null);
  useEffect(() => {
    if (!branchId || branchId === ALL) { setItems([]); return; }
    return onSnapshot(query(collection(db, 'inventory'), where('branchId', '==', branchId)), (s) => setItems(s.docs.map((d) => ({ id: d.id, ...d.data() }) as InventoryItem)), () => setItems([]));
  }, [branchId]);
  return items;
}

const COND_COLOR: Record<Condition, 'green' | 'gold' | 'red' | 'gray'> = { Good: 'green', Fair: 'gold', 'Needs repair': 'red', Broken: 'red', Missing: 'gray' };

/** The inventory register: every item the church owns, how many, where, and in what state. Printable. */
export default function Inventory() {
  const { profile } = useAuth();
  const { scope, branchName, departments } = useData();
  const [params] = useSearchParams();
  const branch = profile?.branchId ?? (scope !== ALL ? scope : '');
  const organising = departments.find((d) => d.id === params.get('dept')) ?? departments.find((d) => deptForm(d) === 'organising');
  const items = useInventory(branch);
  const [q, setQ] = useState('');
  const [cond, setCond] = useState('');
  const [editing, setEditing] = useState<InventoryItem | 'new' | null>(null);
  const list = useMemo(() => (items ?? []).filter((i) => (!cond || i.condition === cond) && (!q || `${i.name} ${i.category} ${i.location}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)), [items, q, cond]);
  const groups = [...new Set(list.map((i) => i.category))];
  const qty = (c?: string) => (items ?? []).filter((i) => !c || i.condition === c).reduce((t, i) => t + (Number(i.quantity) || 0), 0);
  const value = (items ?? []).reduce((t, i) => t + (Number(i.value) || 0) * (Number(i.quantity) || 0), 0);

  if (!branch) return <Empty icon={<Boxes />} title="Choose a branch">The inventory is kept per branch. Choose a branch in the sidebar.</Empty>;
  return (
    <div>
      <PageHeader title="Inventory register" subtitle={`Church property and its state · ${branchName(branch)}${organising ? ` · kept by ${organising.name}` : ''}`}
        actions={<>
          <Button variant="outline" onClick={() => downloadExcel(`togg-inventory-${today()}.xlsx`, [{ name: 'Inventory', rows: list.map((i) => ({ Category: i.category, Item: i.name, Quantity: i.quantity, Location: i.location, Condition: i.condition, Acquired: i.acquired, 'Unit value': i.value, Notes: i.notes })) }])}><Download className="h-4 w-4" /> Excel</Button>
          <Button variant="outline" onClick={() => window.print()} className="print:hidden"><Printer className="h-4 w-4" /> Print</Button>
          <Button variant="gold" onClick={() => setEditing('new')} className="print:hidden"><Plus className="h-4 w-4" /> Add item</Button>
        </>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4 print:hidden">
        <Stat label="Items (total quantity)" value={qty()} icon={<Boxes className="h-4 w-4" />} sub={`${(items ?? []).length} lines`} />
        <Stat label="Good" value={qty('Good')} />
        <Stat label="Need attention" value={qty('Needs repair') + qty('Broken') + qty('Missing')} sub="repair, broken, missing" />
        <Stat label="Estimated value" value={money(value)} />
      </div>
      <Card className="mb-4 flex flex-wrap items-center gap-2 p-3 print:hidden">
        <div className="relative min-w-48 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" /><Input className="pl-9" placeholder="Search items, places…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Select className="!w-auto" value={cond} onChange={(e) => setCond(e.target.value)} aria-label="Condition"><option value="">Every condition</option>{CONDITIONS.map((c) => <option key={c}>{c}</option>)}</Select>
      </Card>
      <Card className="overflow-hidden">
        <div className="hidden px-5 pt-5 text-center print:block">
          <div className="text-lg font-bold">THRONE OF GOD'S GRACE MINISTRIES — {branchName(branch).toUpperCase()}</div>
          <div className="font-semibold">INVENTORY REGISTER (CHURCH PROPERTY) · {new Date().toLocaleDateString('en-GB')}</div>
        </div>
        {!items ? <Spinner /> : list.length === 0 ? <Empty icon={<Boxes />} title="No items yet">Add the chairs, canopies, instruments, sound equipment and everything else the church owns.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">{['No.', 'Item', 'Qty', 'Location', 'Condition', 'Notes'].map((h) => <th key={h} className="px-4 py-2 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {groups.map((g) => [
                  <tr key={g} className="bg-stone-50"><td colSpan={6} className="px-4 py-1.5 text-xs font-semibold uppercase text-stone-600">{g}</td></tr>,
                  ...list.filter((i) => i.category === g).map((i, n) => (
                    <tr key={i.id} className="cursor-pointer border-b border-stone-100 hover:bg-stone-50/70 print:cursor-auto" onClick={() => setEditing(i)}>
                      <td className="px-4 py-2 text-xs text-stone-400">{n + 1}</td>
                      <td className="px-4 py-2 font-medium text-stone-900">{i.name}</td>
                      <td className="px-4 py-2 tabular-nums">{i.quantity}</td>
                      <td className="px-4 py-2">{i.location}</td>
                      <td className="px-4 py-2"><Badge color={COND_COLOR[i.condition]}>{i.condition}</Badge></td>
                      <td className="px-4 py-2 text-xs text-stone-600">{i.notes}</td>
                    </tr>
                  )),
                ])}
              </tbody>
            </table>
          </div>
        )}
        <div className="hidden grid-cols-2 gap-16 px-5 py-10 text-sm print:grid">
          <div className="border-t border-stone-400 pt-1">Head of Organising (name &amp; signature)</div>
          <div className="border-t border-stone-400 pt-1">Pastor (name &amp; signature)</div>
        </div>
      </Card>
      {editing && <ItemForm item={editing === 'new' ? null : editing} branchId={branch} departmentId={organising?.id ?? ''} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ItemForm({ item, branchId, departmentId, onClose }: { item: InventoryItem | null; branchId: string; departmentId: string; onClose: () => void }) {
  const toast = useToast();
  const [d, setD] = useState<Omit<InventoryItem, 'id'>>(() => item ?? { branchId, departmentId, name: '', category: INVENTORY_CATEGORIES[0], quantity: 1, location: '', condition: 'Good', acquired: '', value: 0, notes: '' });
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault(); setBusy(true);
    try {
      const data = { ...d, name: d.name.trim(), quantity: Number(d.quantity) || 0, value: Number(d.value) || 0, updatedAt: serverTimestamp() };
      if (item) await updateDoc(doc(db, 'inventory', item.id), data); else await addDoc(collection(db, 'inventory'), { ...data, createdAt: serverTimestamp() });
      toast('ok', 'Saved.'); onClose();
    } catch (err) { toast('err', errorText(err)); setBusy(false); }
  }
  async function remove() {
    if (!item || !confirm(`Remove ${item.name} from the register?`)) return;
    try { await deleteDoc(doc(db, 'inventory', item.id)); onClose(); } catch (err) { toast('err', errorText(err)); }
  }
  return (
    <Modal open onClose={onClose} title={item ? item.name : 'Add item'}>
      <form onSubmit={save} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Item" className="sm:col-span-2"><Input required value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="e.g. Plastic chairs (white)" /></Field>
          <Field label="Category"><Select value={d.category} onChange={(e) => setD({ ...d, category: e.target.value })}>{INVENTORY_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Quantity"><Input type="number" min={0} value={d.quantity} onChange={(e) => setD({ ...d, quantity: Number(e.target.value) })} /></Field>
          <Field label="Where it is kept"><Input value={d.location} onChange={(e) => setD({ ...d, location: e.target.value })} placeholder="e.g. Store room, main hall" /></Field>
          <Field label="Condition">
            <div className="flex flex-wrap gap-1.5">{CONDITIONS.map((c) => <button type="button" key={c} onClick={() => setD({ ...d, condition: c })} className={cx('rounded-full border px-3 py-1 text-xs', d.condition === c ? 'border-royal-700 bg-royal-700 text-white' : 'border-stone-300 text-stone-600')}>{c}</button>)}</div>
          </Field>
          <Field label="Date acquired"><Input type="date" value={d.acquired} onChange={(e) => setD({ ...d, acquired: e.target.value })} /></Field>
          <Field label="Value each (GH₵, optional)"><Input type="number" min={0} step="0.01" value={d.value || ''} onChange={(e) => setD({ ...d, value: Number(e.target.value) })} /></Field>
          <Field label="Notes" className="sm:col-span-2"><Textarea rows={2} value={d.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} placeholder="e.g. 5 have broken legs; lent to Kumasi branch" /></Field>
        </div>
        <div className="flex items-center justify-between">
          {item ? <Button type="button" variant="ghost" className="text-red-600" onClick={remove}>Remove</Button> : <span />}
          <div className="flex gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Save</Button></div>
        </div>
      </form>
    </Modal>
  );
}
