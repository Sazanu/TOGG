import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { addDoc, collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
import { Bus, MapPin, MessageSquare, Plus, Route as RouteIcon, Search, Trash2, Users } from 'lucide-react';
import { AccountSelect } from '../components/AccountForms';
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Select, Spinner, Stat, Textarea, cx, errorText, useToast } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { ALL, useData } from '../context/DataContext';
import { db } from '../lib/firebase';
import { money, monthKey, monthLabel, prettyDate, shiftMonth, today } from '../lib/format';
import { useAccounts } from '../lib/ledger';
import { queueSms } from '../lib/sms';

export interface BusInfo { id: string; branchId: string; name: string; plate: string; capacity: number; driverName: string; driverPhone: string }
export interface BusRoute { id: string; branchId: string; name: string; busId: string; pickupTime: string; stops: string[]; cellIds: string[]; riders: { memberId: string; stop: string }[] }
export interface BusTrip { id: string; branchId: string; date: string; routeId: string; busId: string; riderIds: string[]; extraRiders: number; fuel: number; account: string; driverName: string; notes: string }

function useList<T>(name: string, branch: string): T[] | null {
  const [rows, setRows] = useState<T[] | null>(null);
  useEffect(() => {
    if (!branch) { setRows([]); return; }
    return onSnapshot(query(collection(db, name), where('branchId', '==', branch)), (s) => setRows(s.docs.map((d) => ({ id: d.id, ...d.data() }) as T)), () => setRows([]));
  }, [name, branch]);
  return rows;
}

type Tab = 'routes' | 'trips' | 'buses';

/** Church buses: routes and pickup points, which cell members ride, every trip and its fuel cost. */
export default function Busing() {
  const { profile } = useAuth();
  const { scope, branchName, memberById } = useData();
  const branch = profile?.branchId ?? (scope !== ALL ? scope : '');
  const [tab, setTab] = useState<Tab>('routes');
  const [month, setMonth] = useState(monthKey());
  const [open, setOpen] = useState<null | { kind: 'route'; r: BusRoute | null } | { kind: 'bus'; b: BusInfo | null } | { kind: 'trip'; route?: BusRoute } | { kind: 'sms'; r: BusRoute }>(null);
  const buses = useList<BusInfo>('buses', branch);
  const routes = useList<BusRoute>('busRoutes', branch);
  const trips = useList<BusTrip>('busTrips', branch);
  const monthTrips = (trips ?? []).filter((t) => t.date.startsWith(month)).sort((a, b) => b.date.localeCompare(a.date));
  const riders = monthTrips.reduce((t, x) => t + x.riderIds.length + (x.extraRiders || 0), 0);
  const fuel = monthTrips.reduce((t, x) => t + (Number(x.fuel) || 0), 0);
  const busName = (id: string) => (buses ?? []).find((b) => b.id === id)?.name ?? '—';
  const routeName = (id: string) => (routes ?? []).find((r) => r.id === id)?.name ?? '—';

  if (!branch) return <Empty icon={<Bus />} title="Choose a branch">Buses and routes are kept per branch. Choose a branch in the sidebar.</Empty>;
  return (
    <div>
      <PageHeader title="Busing" subtitle={`Carrying members to church · ${branchName(branch)}`} actions={<>
        <Button variant="outline" onClick={() => setOpen({ kind: 'route', r: null })}><RouteIcon className="h-4 w-4" /> New route</Button>
        <Button variant="gold" onClick={() => setOpen({ kind: 'trip' })}><Plus className="h-4 w-4" /> Record trip</Button>
      </>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Routes" value={(routes ?? []).length} icon={<RouteIcon className="h-4 w-4" />} sub={`${(routes ?? []).reduce((t, r) => t + r.riders.length, 0)} registered riders`} />
        <Stat label={`Trips · ${monthLabel(month)}`} value={monthTrips.length} icon={<Bus className="h-4 w-4" />} />
        <Stat label="People carried" value={riders} icon={<Users className="h-4 w-4" />} />
        <Stat label="Fuel / transport cost" value={money(fuel)} sub={riders ? `${money(fuel / riders)} per person` : undefined} />
      </div>
      <div className="mb-4 flex flex-wrap gap-1 rounded-2xl border border-stone-200 bg-white p-1">
        {([['routes', 'Routes & riders'], ['trips', 'Trips'], ['buses', 'Buses']] as const).map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={cx('rounded-xl px-4 py-2 text-sm font-medium', tab === k ? 'bg-royal-800 text-white' : 'text-stone-600 hover:bg-stone-100')}>{l}</button>)}
      </div>
      {!buses || !routes || !trips ? <Spinner /> : tab === 'routes' ? (
        routes.length === 0 ? <Card><Empty icon={<RouteIcon />} title="No bus routes yet">Create a route, choose the bus and the cells it serves, and add the riders.</Empty></Card> : (
          <div className="grid gap-4 md:grid-cols-2">
            {routes.map((r) => {
              const bus = buses.find((b) => b.id === r.busId);
              return (
                <Card key={r.id} className="p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div><h3 className="font-display text-lg font-bold text-royal-950">{r.name}</h3><div className="text-xs text-stone-500">{bus ? `${bus.name}${bus.plate ? ` (${bus.plate})` : ''} · driver ${bus.driverName || '—'}` : 'No bus chosen'}{r.pickupTime && ` · pickup from ${r.pickupTime}`}</div></div>
                    <Badge color={bus && r.riders.length > bus.capacity ? 'red' : 'green'}>{r.riders.length}{bus ? `/${bus.capacity}` : ''} riders</Badge>
                  </div>
                  {r.stops.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{r.stops.map((s) => <span key={s} className="flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-xs"><MapPin className="h-3 w-3" />{s} ({r.riders.filter((x) => x.stop === s).length})</span>)}</div>}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => setOpen({ kind: 'route', r })}>Riders &amp; stops</Button>
                    <Button size="sm" variant="outline" onClick={() => setOpen({ kind: 'trip', route: r })}><Bus className="h-4 w-4" /> Trip</Button>
                    <Button size="sm" variant="ghost" disabled={!r.riders.length} onClick={() => setOpen({ kind: 'sms', r })}><MessageSquare className="h-4 w-4" /> Text riders</Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : tab === 'trips' ? (
        <Card>
          <div className="flex items-center gap-2 border-b border-stone-100 px-5 py-3">
            <Button size="sm" variant="ghost" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">‹</Button>
            <span className="text-sm font-medium">{monthLabel(month)}</span>
            <Button size="sm" variant="ghost" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">›</Button>
          </div>
          {monthTrips.length === 0 ? <Empty icon={<Bus />} title="No trips this month" /> : (
            <ul className="divide-y divide-stone-100">
              {monthTrips.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                  <div className="min-w-0 flex-1"><div className="font-medium text-stone-900">{routeName(t.routeId)} · {prettyDate(t.date)}</div><div className="text-xs text-stone-500">{busName(t.busId)}{t.driverName && ` · ${t.driverName}`} · {t.riderIds.slice(0, 6).map((id) => memberById.get(id)?.firstName ?? '').filter(Boolean).join(', ')}{t.riderIds.length > 6 ? '…' : ''}{t.notes && ` · ${t.notes}`}</div></div>
                  <span><b>{t.riderIds.length + (t.extraRiders || 0)}</b> carried</span>
                  {t.fuel > 0 && <span className="font-semibold text-red-600">{money(t.fuel)}</span>}
                  <button onClick={() => { if (confirm('Delete this trip? (Its fuel expense stays in the accounts — delete it there too if needed.)')) deleteDoc(doc(db, 'busTrips', t.id)); }} className="text-stone-300 hover:text-red-600" aria-label="Delete trip"><Trash2 className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : (
        <Card>
          <div className="border-b border-stone-100 px-5 py-3"><Button size="sm" onClick={() => setOpen({ kind: 'bus', b: null })}><Plus className="h-4 w-4" /> Add bus</Button></div>
          {buses.length === 0 ? <Empty icon={<Bus />} title="No buses yet">Add the church bus(es) or hired vehicles.</Empty> : (
            <ul className="divide-y divide-stone-100">
              {buses.map((b) => (
                <li key={b.id} className="flex cursor-pointer items-center gap-3 px-5 py-3 text-sm hover:bg-stone-50/70" onClick={() => setOpen({ kind: 'bus', b })}>
                  <Bus className="h-5 w-5 text-royal-600" />
                  <div className="flex-1"><b>{b.name}</b> {b.plate && <span className="text-stone-500">({b.plate})</span>}<div className="text-xs text-stone-500">{b.capacity} seats · driver {b.driverName || '—'} {b.driverPhone}</div></div>
                  <span className="text-xs text-stone-500">{routes.filter((r) => r.busId === b.id).map((r) => r.name).join(', ')}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      {open?.kind === 'bus' && <BusForm bus={open.b} branchId={branch} onClose={() => setOpen(null)} />}
      {open?.kind === 'route' && <RouteForm route={open.r} buses={buses ?? []} branchId={branch} onClose={() => setOpen(null)} />}
      {open?.kind === 'trip' && <TripForm routes={routes ?? []} buses={buses ?? []} route={open.route} branchId={branch} onClose={() => setOpen(null)} />}
      {open?.kind === 'sms' && <TextRiders route={open.r} onClose={() => setOpen(null)} />}
    </div>
  );
}

function BusForm({ bus, branchId, onClose }: { bus: BusInfo | null; branchId: string; onClose: () => void }) {
  const toast = useToast();
  const [d, setD] = useState({ name: bus?.name ?? '', plate: bus?.plate ?? '', capacity: bus?.capacity ?? 30, driverName: bus?.driverName ?? '', driverPhone: bus?.driverPhone ?? '' });
  async function save(e: FormEvent) {
    e.preventDefault();
    try {
      const data = { ...d, capacity: Number(d.capacity) || 0, branchId, updatedAt: serverTimestamp() };
      if (bus) await updateDoc(doc(db, 'buses', bus.id), data); else await addDoc(collection(db, 'buses'), data);
      toast('ok', 'Bus saved.'); onClose();
    } catch (err) { toast('err', errorText(err)); }
  }
  return (
    <Modal open onClose={onClose} title={bus ? bus.name : 'Add bus'}>
      <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        <Field label="Name"><Input required value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="e.g. Church bus 1" /></Field>
        <Field label="Number plate"><Input value={d.plate} onChange={(e) => setD({ ...d, plate: e.target.value })} /></Field>
        <Field label="Seats"><Input type="number" min={1} value={d.capacity} onChange={(e) => setD({ ...d, capacity: Number(e.target.value) })} /></Field>
        <Field label="Driver"><Input value={d.driverName} onChange={(e) => setD({ ...d, driverName: e.target.value })} /></Field>
        <Field label="Driver's phone"><Input value={d.driverPhone} onChange={(e) => setD({ ...d, driverPhone: e.target.value })} /></Field>
        <div className="flex items-end justify-end gap-2 sm:col-span-2">
          {bus && <Button type="button" variant="ghost" className="mr-auto text-red-600" onClick={() => confirm('Remove this bus?') && deleteDoc(doc(db, 'buses', bus.id)).then(onClose)}>Remove</Button>}
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit">Save</Button>
        </div>
      </form>
    </Modal>
  );
}

function RouteForm({ route, buses, branchId, onClose }: { route: BusRoute | null; buses: BusInfo[]; branchId: string; onClose: () => void }) {
  const toast = useToast();
  const { cells, members, memberById } = useData();
  const [d, setD] = useState<Omit<BusRoute, 'id'>>(() => route ?? { branchId, name: '', busId: buses[0]?.id ?? '', pickupTime: '06:30', stops: [], cellIds: [], riders: [] });
  const [stopText, setStopText] = useState((route?.stops ?? []).join(', '));
  const [q, setQ] = useState('');
  const branchCells = cells.filter((c) => c.branchId === branchId);
  const stops = stopText.split(',').map((s) => s.trim()).filter(Boolean);
  const found = useMemo(() => (q.trim().length < 2 ? [] : members.filter((m) => m.branchId === branchId && m.status !== 'inactive' && !d.riders.some((r) => r.memberId === m.id) && `${m.firstName} ${m.lastName} ${m.phone}`.toLowerCase().includes(q.toLowerCase())).slice(0, 8)), [q, members, d.riders, branchId]);
  function addCells() {
    const ids = new Set(d.riders.map((r) => r.memberId));
    const add = members.filter((m) => m.cellId && d.cellIds.includes(m.cellId) && m.status !== 'inactive' && !ids.has(m.id)).map((m) => ({ memberId: m.id, stop: stops[0] ?? '' }));
    setD({ ...d, riders: [...d.riders, ...add] });
    toast('ok', `${add.length} cell member(s) added.`);
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    try {
      const data = { ...d, stops, name: d.name.trim(), branchId, updatedAt: serverTimestamp() };
      if (route) await setDoc(doc(db, 'busRoutes', route.id), data); else await addDoc(collection(db, 'busRoutes'), data);
      toast('ok', 'Route saved.'); onClose();
    } catch (err) { toast('err', errorText(err)); }
  }
  return (
    <Modal open onClose={onClose} title={route ? route.name : 'New bus route'} wide>
      <form onSubmit={save} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Route name"><Input required value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="e.g. Madina – Adenta" /></Field>
          <Field label="Bus"><Select value={d.busId} onChange={(e) => setD({ ...d, busId: e.target.value })}><option value="">—</option>{buses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>
          <Field label="First pickup"><Input type="time" value={d.pickupTime} onChange={(e) => setD({ ...d, pickupTime: e.target.value })} /></Field>
        </div>
        <Field label="Pickup points (in order, separated by commas)"><Input value={stopText} onChange={(e) => setStopText(e.target.value)} placeholder="e.g. Zongo junction, Madina market, Adenta barrier" /></Field>
        <div>
          <span className="mb-1 block text-sm font-medium text-stone-700">Cells this bus serves</span>
          <div className="flex flex-wrap gap-2">
            {branchCells.map((c) => { const on = d.cellIds.includes(c.id); return <button type="button" key={c.id} onClick={() => setD({ ...d, cellIds: on ? d.cellIds.filter((x) => x !== c.id) : [...d.cellIds, c.id] })} className={cx('rounded-full border px-3 py-1 text-sm', on ? 'border-royal-600 bg-royal-600 text-white' : 'border-stone-300 text-stone-600')}>{c.name}</button>; })}
          </div>
          {d.cellIds.length > 0 && <Button type="button" size="sm" variant="outline" className="mt-2" onClick={addCells}><Users className="h-4 w-4" /> Add all members of these cells</Button>}
        </div>
        <div>
          <span className="mb-1 block text-sm font-medium text-stone-700">Riders ({d.riders.length})</span>
          <div className="relative mb-2"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" /><Input className="pl-9" placeholder="Add a rider by name or phone…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          {found.length > 0 && <ul className="mb-2 rounded-xl border border-stone-200">{found.map((m) => <li key={m.id}><button type="button" className="w-full px-3 py-1.5 text-left text-sm hover:bg-stone-50" onClick={() => { setD({ ...d, riders: [...d.riders, { memberId: m.id, stop: stops[0] ?? '' }] }); setQ(''); }}>{m.firstName} {m.lastName} <span className="text-xs text-stone-400">{m.phone}</span></button></li>)}</ul>}
          <ul className="max-h-64 divide-y divide-stone-100 overflow-y-auto rounded-xl border border-stone-200">
            {d.riders.map((r, i) => { const m = memberById.get(r.memberId); return (
              <li key={r.memberId} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                <span className="flex-1">{m ? `${m.firstName} ${m.lastName}` : 'Unknown member'} <span className="text-xs text-stone-400">{m?.phone}</span></span>
                <select value={r.stop} onChange={(e) => setD({ ...d, riders: d.riders.map((x, j) => (j === i ? { ...x, stop: e.target.value } : x)) })} className="rounded-lg border border-stone-200 px-2 py-1 text-xs" aria-label="Pickup point"><option value="">Stop…</option>{stops.map((s) => <option key={s}>{s}</option>)}</select>
                <button type="button" onClick={() => setD({ ...d, riders: d.riders.filter((_, j) => j !== i) })} className="text-stone-300 hover:text-red-600" aria-label="Remove rider"><Trash2 className="h-4 w-4" /></button>
              </li>
            ); })}
          </ul>
        </div>
        <div className="flex justify-end gap-2">
          {route && <Button type="button" variant="ghost" className="mr-auto text-red-600" onClick={() => confirm('Delete this route?') && deleteDoc(doc(db, 'busRoutes', route.id)).then(onClose)}>Delete route</Button>}
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit">Save route</Button>
        </div>
      </form>
    </Modal>
  );
}

function TripForm({ routes, buses, route, branchId, onClose }: { routes: BusRoute[]; buses: BusInfo[]; route?: BusRoute; branchId: string; onClose: () => void }) {
  const { profile } = useAuth();
  const { memberById } = useData();
  const { accounts } = useAccounts();
  const toast = useToast();
  const [routeId, setRouteId] = useState(route?.id ?? routes[0]?.id ?? '');
  const r = routes.find((x) => x.id === routeId);
  const [d, setD] = useState({ date: today(), extraRiders: 0, fuel: 0, account: 'kingdomOffering', driverName: '', notes: '' });
  const [rode, setRode] = useState<string[]>(() => (route ?? routes[0])?.riders.map((x) => x.memberId) ?? []);
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!r) return;
    setBusy(true);
    try {
      const bus = buses.find((b) => b.id === r.busId);
      const trip = await addDoc(collection(db, 'busTrips'), { branchId, date: d.date, routeId: r.id, busId: r.busId, riderIds: rode, extraRiders: Number(d.extraRiders) || 0, fuel: Number(d.fuel) || 0, account: d.account, driverName: d.driverName || bus?.driverName || '', notes: d.notes.trim(), byName: profile?.displayName ?? '', createdAt: serverTimestamp() });
      if (Number(d.fuel) > 0) {
        await addDoc(collection(db, 'expenses'), { branchId, date: d.date, account: d.account, item: `Bus fuel — ${r.name}`, amount: Number(d.fuel), category: 'Transport', details: `${rode.length + (Number(d.extraRiders) || 0)} people carried`, paidTo: d.driverName || bus?.driverName || '', approvedBy: '', byName: profile?.displayName ?? '', by: profile?.uid ?? '', ref: `bus:${trip.id}`, createdAt: serverTimestamp() })
          .catch(() => toast('err', 'Trip saved, but the fuel could not be added to the accounts (finance access needed). Ask finance to record it.'));
      }
      toast('ok', 'Trip recorded.'); onClose();
    } catch (err) { toast('err', errorText(err)); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title="Record a bus trip" wide>
      {routes.length === 0 ? <p className="text-sm text-stone-600">Create a route first.</p> : (
        <form onSubmit={save} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Route"><Select value={routeId} onChange={(e) => { setRouteId(e.target.value); setRode(routes.find((x) => x.id === e.target.value)?.riders.map((x) => x.memberId) ?? []); }}>{routes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
            <Field label="Date"><Input type="date" required value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} /></Field>
            <Field label="Driver"><Input value={d.driverName} onChange={(e) => setD({ ...d, driverName: e.target.value })} placeholder={buses.find((b) => b.id === r?.busId)?.driverName} /></Field>
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between"><span className="text-sm font-medium text-stone-700">Who rode ({rode.length})</span>
              <span className="flex gap-2 text-xs"><button type="button" className="underline" onClick={() => setRode(r?.riders.map((x) => x.memberId) ?? [])}>All</button><button type="button" className="underline" onClick={() => setRode([])}>None</button></span></div>
            <div className="grid max-h-56 gap-1 overflow-y-auto rounded-xl border border-stone-200 p-2 sm:grid-cols-2">
              {(r?.riders ?? []).map((x) => { const m = memberById.get(x.memberId); const on = rode.includes(x.memberId); return (
                <label key={x.memberId} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={on} onChange={() => setRode(on ? rode.filter((y) => y !== x.memberId) : [...rode, x.memberId])} />{m ? `${m.firstName} ${m.lastName}` : 'Member'}<span className="text-xs text-stone-400">{x.stop}</span></label>
              ); })}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Others carried (not on the list)"><Input type="number" min={0} value={d.extraRiders || ''} onChange={(e) => setD({ ...d, extraRiders: Number(e.target.value) })} /></Field>
            <Field label="Fuel / transport cost (GH₵)"><Input type="number" min={0} step="0.01" value={d.fuel || ''} onChange={(e) => setD({ ...d, fuel: Number(e.target.value) })} /></Field>
            {d.fuel > 0 ? <AccountSelect value={d.account} onChange={(account) => setD({ ...d, account })} accounts={accounts} label="Paid from" allowNew={false} /> : <span />}
          </div>
          <Field label="Notes"><Textarea rows={2} value={d.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Save trip</Button></div>
        </form>
      )}
    </Modal>
  );
}

function TextRiders({ route, onClose }: { route: BusRoute; onClose: () => void }) {
  const { profile } = useAuth();
  const toast = useToast();
  const [text, setText] = useState(`Hello {firstName}, the church bus (${route.name}) will pick you up from ${route.pickupTime || 'the usual time'} at your stop. Please be ready. - {church}`);
  const [busy, setBusy] = useState(false);
  async function send(e: FormEvent) {
    e.preventDefault(); setBusy(true);
    try {
      const r = await queueSms({ branchId: route.branchId, message: text, audience: { type: 'members', memberIds: route.riders.map((x) => x.memberId), branchId: route.branchId }, label: `Bus — ${route.name}`, createdBy: profile?.uid, createdByName: profile?.displayName, estimate: route.riders.length });
      toast(r.delivered ? 'ok' : 'err', r.delivered ? 'Riders texted.' : `Not sent: ${r.error ?? ''}`); if (r.delivered) onClose();
    } catch (err) { toast('err', errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title={`Text riders · ${route.name}`}>
      <form onSubmit={send} className="space-y-4"><Textarea rows={4} required value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Send to {route.riders.length}</Button></div>
      </form>
    </Modal>
  );
}
