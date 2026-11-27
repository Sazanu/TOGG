import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, serverTimestamp, writeBatch } from 'firebase/firestore';
import { Plus, Printer, Save, Trash2 } from 'lucide-react';
import { Button, Card, Input, Select, cx, errorText, useToast } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { db } from '../lib/firebase';
import { money, monthKey, monthLabel, shiftMonth, today } from '../lib/format';
import type { Cell, CellLog, CellLogRow, CellPersonStatus } from '../lib/types';
import { emptyMember } from './Members';

const MAX = 8;
const blank = () => Array.from({ length: MAX }, () => false);
type Group = 'cell' | 'sunday' | 'weekday';
const GROUPS: { k: Group; label: string }[] = [{ k: 'cell', label: 'CELL MEETINGS' }, { k: 'sunday', label: 'SUNDAY SERVICES' }, { k: 'weekday', label: 'WEEKDAY SERVICES' }];
/** Sundays in a month (YYYY-MM). */
export const sundaysIn = (month: string) => { const [y, m] = month.split('-').map(Number); let n = 0; for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) if (new Date(y, m - 1, d).getDay() === 0) n++; return n; };
/** How many of each were held this month (older books: what was ticked or filled in). */
export function heldOf(log: Pick<CellLog, 'held' | 'meetings' | 'month' | 'rows'>): Record<Group, number> {
  if (log.held) return log.held;
  const used = (k: Group) => Math.max(0, ...log.rows.map((r) => r[k].lastIndexOf(true) + 1));
  return { cell: Math.max(log.meetings.filter((w) => w.date || w.attendance || w.offering).length, used('cell'), 1), sunday: Math.max(sundaysIn(log.month), used('sunday')), weekday: Math.max(used('weekday'), 4) };
}
export const STATUS_HELP: Record<CellPersonStatus, string> = { CM: 'Church member', UCV: 'Unestablished convert', ECV: 'Established convert' };
export const logId = (cellId: string, month: string) => `${cellId}_${month}`;
/** Week of the month (1–5) for a date. */
export const weekOfMonth = (iso: string) => Math.min(5, Math.ceil(Number(iso.slice(8, 10)) / 7));

export function logTotals(log: Pick<CellLog, 'meetings' | 'rows' | 'held' | 'month'>) {
  const h = heldOf(log);
  const meetings = log.meetings.slice(0, h.cell);
  const attendance = meetings.reduce((t, w) => t + (Number(w.attendance) || 0), 0);
  const present = (k: Group) => log.rows.reduce((t, r) => t + r[k].slice(0, h[k]).filter(Boolean).length, 0);
  return {
    meetings: h.cell, sundays: h.sunday, weekdays: h.weekday, attendanceTotal: attendance,
    sundayAttendance: present('sunday'), weekdayAttendance: present('weekday'),
    offering: meetings.reduce((t, w) => t + (Number(w.offering) || 0), 0),
    CM: log.rows.filter((r) => r.status === 'CM').length, UCV: log.rows.filter((r) => r.status === 'UCV').length, ECV: log.rows.filter((r) => r.status === 'ECV').length,
  };
}

export default function CellLogBook({ cell, canEdit }: { cell: Cell; canEdit: boolean }) {
  const { profile } = useAuth();
  const { members, branchName } = useData();
  const toast = useToast();
  const [month, setMonth] = useState(monthKey());
  const [log, setLog] = useState<Omit<CellLog, 'id'> | null>(null);
  const [saved, setSaved] = useState(true);
  const [busy, setBusy] = useState(false);
  const thisWeek = month === monthKey() ? weekOfMonth(today()) - 1 : -1; // highlight only
  const cellMembers = useMemo(() => members.filter((m) => m.cellId === cell.id && m.status !== 'inactive'), [members, cell.id]);

  useEffect(() => {
    setLog(null);
    return onSnapshot(doc(db, 'cellLogs', logId(cell.id, month)), (s) => {
      if (s.exists()) { setLog({ ...(s.data() as CellLog) }); setSaved(true); return; }
      // New month: start from the cell's members.
      setLog({
        cellId: cell.id, branchId: cell.branchId, month, leaderName: cell.leaderName,
        rows: cellMembers.map((m) => ({ memberId: m.id, name: `${m.firstName} ${m.lastName}`.trim(), phone: m.phone, status: m.status === 'visitor' ? 'UCV' : 'CM', cell: blank(), sunday: blank(), weekday: blank() })),
        meetings: Array.from({ length: 4 }, () => ({ date: '', attendance: 0, offering: 0, startTime: '', endTime: '' })),
        held: { cell: 4, sunday: sundaysIn(month), weekday: 4 },
      });
      setSaved(true);
    }, (e) => toast('err', errorText(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cell.id, month]);

  if (!log) return <Card className="p-6 text-sm text-stone-500">Loading log book…</Card>;
  const t = logTotals(log);
  const h = heldOf(log);
  const cols = (k: Group) => Array.from({ length: h[k] }, (_, i) => i);
  const setHeld = (k: Group, n: number) => {
    const held = { ...h, [k]: Math.max(0, Math.min(MAX, n)) };
    const meetings = k === 'cell' ? Array.from({ length: held.cell }, (_, i) => log.meetings[i] ?? { date: '', attendance: 0, offering: 0, startTime: '', endTime: '' }) : log.meetings;
    change({ ...log, held, meetings, rows: log.rows.map((r) => ({ ...r, cell: [...r.cell, ...blank()].slice(0, MAX), sunday: [...r.sunday, ...blank()].slice(0, MAX), weekday: [...r.weekday, ...blank()].slice(0, MAX) })) });
  };
  const setMeeting = (w: number, m: Partial<CellLog['meetings'][number]>) => change({ ...log, meetings: log.meetings.map((x, j) => (j === w ? { ...x, ...m } : x)) });
  const change = (next: Omit<CellLog, 'id'>) => { setLog(next); setSaved(false); };
  const setRow = (i: number, r: Partial<CellLogRow>) => change({ ...log, rows: log.rows.map((x, j) => (j === i ? { ...x, ...r } : x)) });
  const tick = (i: number, k: Group, w: number) => {
    const rows = log.rows.map((x, j) => (j === i ? { ...x, [k]: [...x[k], ...blank()].slice(0, MAX).map((v, n) => (n === w ? !v : v)) } : x));
    // Cell-meeting attendance for the week follows the ticks.
    const meetings = k === 'cell' ? log.meetings.map((m, n) => (n === w ? { ...m, attendance: rows.filter((r) => r.cell[w]).length } : m)) : log.meetings;
    change({ ...log, rows, meetings });
  };
  const missing = cellMembers.filter((m) => !log.rows.some((r) => r.memberId === m.id));

  async function save() {
    if (!log) return;
    setBusy(true);
    try {
      const batch = writeBatch(db);
      // New names typed into the book become visitors in this cell, so they can be followed up.
      const rows = log.rows.map((r) => {
        if (r.memberId || !r.name.trim()) return r;
        const ref = doc(collection(db, 'members'));
        const parts = r.name.trim().split(/\s+/);
        batch.set(ref, { ...emptyMember(cell.branchId), firstName: parts[0], lastName: parts.slice(1).join(' '), phone: r.phone.trim(), status: 'visitor', cellId: cell.id, source: 'cell', joinedAt: today(), notes: `Added from ${cell.name} cell log book (${monthLabel(month)}) as ${STATUS_HELP[r.status]}.`, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        return { ...r, memberId: ref.id };
      }).filter((r) => r.name.trim());
      batch.set(doc(db, 'cellLogs', logId(cell.id, month)), { ...log, held: h, rows, cellId: cell.id, branchId: cell.branchId, month, updatedByName: profile?.displayName ?? '', updatedAt: serverTimestamp() });
      await batch.commit();
      toast('ok', 'Log book saved.'); setSaved(true);
    } catch (e) { toast('err', errorText(e)); } finally { setBusy(false); }
  }

  const head = 'border border-stone-300 px-1 py-1 text-center text-[11px] font-semibold';
  const cellCls = 'border border-stone-300';
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-stone-100 px-5 py-3 print:hidden">
        <h2 className="font-semibold text-stone-900">Cell leaders log book</h2>
        <Select value={month} onChange={(e) => setMonth(e.target.value)} className="!w-44 !py-1.5">
          {Array.from({ length: 12 }, (_, i) => shiftMonth(monthKey(), -i)).map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </Select>
        {thisWeek >= 0 && <span className="rounded-full bg-gold-100 px-2 py-0.5 text-xs text-gold-800">This is week {thisWeek + 1}</span>}
        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="outline" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print</Button>
          {canEdit && <Button size="sm" loading={busy} disabled={saved} onClick={save}><Save className="h-4 w-4" /> {saved ? 'Saved' : 'Save'}</Button>}
        </div>
      </div>
      <div className="p-4 sm:p-5">
        <div className="mb-3 grid gap-1 text-sm font-semibold text-stone-800 sm:grid-cols-2">
          <div>TOGG: {branchName(cell.branchId).replace(/^TOGG\s*/i, '').toUpperCase()}</div><div className="sm:text-right">DATE: {new Date().toLocaleDateString('en-GB')}</div>
          <div>CELL LEADERS LOG BOOK — MONTHLY &amp; WEEKLY CELL ACTIVITIES REPORT</div><div className="sm:text-right">MONTH: {monthLabel(month).toUpperCase()}</div>
          <div>CELL LEADER: {log.leaderName || cell.leaderName || '—'}</div><div className="sm:text-right">CELL NAME/LOCATION: {cell.name}{cell.location ? ` — ${cell.location}` : ''}</div>
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl bg-stone-50 px-3 py-2 text-sm print:hidden">
          <span className="font-medium text-stone-700">Held this month:</span>
          {GROUPS.map((g) => (
            <label key={g.k} className="flex items-center gap-1.5 text-stone-600">
              {g.label.toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}
              <input type="number" min={0} max={MAX} disabled={!canEdit} value={h[g.k]} onChange={(e) => setHeld(g.k, Number(e.target.value) || 0)} aria-label={`Number of ${g.label.toLowerCase()} held`} className="w-14 rounded-lg border border-stone-300 px-2 py-1 text-center" />
            </label>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[56rem] border-collapse text-sm">
            <thead>
              <tr><th rowSpan={2} className={head}>NO.</th><th rowSpan={2} className={cx(head, 'text-left')}>NAME</th><th rowSpan={2} className={cx(head, 'text-left')}>TELEPHONE NO.</th>
                {GROUPS.map((g) => <th key={g.k} colSpan={h[g.k] + 1} className={head}>{g.label} ({h[g.k]})</th>)}<th rowSpan={2} className={head}>STATUS</th>{canEdit && <th rowSpan={2} className={cx(head, 'print:hidden')} />}</tr>
              <tr>{GROUPS.flatMap((g) => [...cols(g.k).map((w) => <th key={`${g.k}${w}`} className={cx(head, 'w-8 font-normal', g.k === 'cell' && w === thisWeek && 'bg-gold-100')}>{w + 1}</th>), <th key={`${g.k}t`} className={cx(head, 'w-10 bg-stone-100')}>TOT</th>])}</tr>
            </thead>
            <tbody>
              {log.rows.map((r, i) => (
                <tr key={i}>
                  <td className={cx(cellCls, 'px-1 text-center text-xs')}>{i + 1}</td>
                  <td className={cellCls}>{canEdit && !r.memberId ? <input className="w-full px-1 py-1 outline-none" value={r.name} onChange={(e) => setRow(i, { name: e.target.value })} placeholder="New person's name" /> : <span className="px-1">{r.name}</span>}</td>
                  <td className={cellCls}>{canEdit && !r.memberId ? <input className="w-full px-1 py-1 outline-none" value={r.phone} onChange={(e) => setRow(i, { phone: e.target.value })} placeholder="Phone" /> : <span className="px-1 text-xs">{r.phone}</span>}</td>
                  {GROUPS.flatMap(({ k }) => [...cols(k).map((w) => (
                    <td key={`${k}${w}`} className={cx(cellCls, 'text-center', k === 'cell' && w === thisWeek && 'bg-gold-50')}>
                      <input type="checkbox" aria-label={`${r.name} ${k} ${w + 1}`} disabled={!canEdit} checked={!!r[k][w]} onChange={() => tick(i, k, w)} className="h-4 w-4 rounded border-stone-300 accent-royal-700" />
                    </td>
                  )), <td key={`${k}t`} className={cx(cellCls, 'bg-stone-50 text-center text-xs font-semibold')}>{r[k].slice(0, h[k]).filter(Boolean).length}/{h[k]}</td>])}
                  <td className={cellCls}>
                    <select disabled={!canEdit} value={r.status} onChange={(e) => setRow(i, { status: e.target.value as CellPersonStatus })} className="w-full bg-transparent px-1 py-1 text-xs" title={STATUS_HELP[r.status]}>
                      <option value="CM">CM</option><option value="UCV">UCV</option><option value="ECV">ECV</option>
                    </select>
                  </td>
                  {canEdit && <td className={cx(cellCls, 'text-center print:hidden')}><button onClick={() => change({ ...log, rows: log.rows.filter((_, j) => j !== i) })} className="text-stone-300 hover:text-red-600" aria-label="Remove row"><Trash2 className="mx-auto h-3.5 w-3.5" /></button></td>}
                </tr>
              ))}
              <tr className="bg-stone-100 font-semibold">
                <td className={cellCls} /><td className={cx(cellCls, 'px-1 text-xs')} colSpan={2}>PRESENT (each meeting / service)</td>
                {GROUPS.flatMap(({ k }) => [...cols(k).map((w) => <td key={`${k}${w}`} className={cx(cellCls, 'text-center text-xs')}>{log.rows.filter((r) => r[k][w]).length}</td>), <td key={`${k}t`} className={cx(cellCls, 'text-center text-xs')}>{log.rows.reduce((n, r) => n + r[k].slice(0, h[k]).filter(Boolean).length, 0)}</td>])}
                <td className={cellCls} />{canEdit && <td className={cx(cellCls, 'print:hidden')} />}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-1 text-[11px] font-semibold text-stone-500">NB: INDICATE UNDER STATUS: 1. CM (CHURCH MEMBER) 2. UCV (UNESTABLISHED CONVERT) 3. ECV (ESTABLISHED CONVERT)</p>
        {canEdit && (
          <div className="mt-3 flex flex-wrap gap-2 print:hidden">
            <Button size="sm" variant="outline" onClick={() => change({ ...log, rows: [...log.rows, { memberId: '', name: '', phone: '', status: 'UCV', cell: blank(), sunday: blank(), weekday: blank() }] })}><Plus className="h-4 w-4" /> Add new person</Button>
            {missing.length > 0 && <Button size="sm" variant="ghost" onClick={() => change({ ...log, rows: [...log.rows, ...missing.map((m) => ({ memberId: m.id, name: `${m.firstName} ${m.lastName}`.trim(), phone: m.phone, status: (m.status === 'visitor' ? 'UCV' : 'CM') as CellPersonStatus, cell: blank(), sunday: blank(), weekday: blank() }))] })}>Add {missing.length} cell member(s) not in the book</Button>}
          </div>
        )}

        <table className="mt-6 w-full max-w-4xl border-collapse text-sm">
          <thead>
            <tr><th colSpan={6} className={cx(head, 'bg-stone-100 text-left')}>CELL MEETING</th></tr>
            <tr><th className={cx(head, 'text-left')}>MEETING</th><th className={head}>DATE</th><th className={head}>STARTED</th><th className={head}>ENDED</th><th className={head}>ATTENDANCE</th><th className={head}>OFFERING (GH₵)</th></tr>
          </thead>
          <tbody>
            {log.meetings.slice(0, h.cell).map((m, w) => (
              <tr key={w}>
                <td className={cx(cellCls, 'px-2 py-1 font-semibold')}>{w + 1}</td>
                <td className={cellCls}><Input type="date" disabled={!canEdit} value={m.date} onChange={(e) => setMeeting(w, { date: e.target.value })} className="!rounded-none !border-0 !py-1" aria-label={`Meeting ${w + 1} date`} /></td>
                <td className={cellCls}><Input type="time" disabled={!canEdit} value={m.startTime ?? ''} onChange={(e) => setMeeting(w, { startTime: e.target.value })} className="!rounded-none !border-0 !py-1" aria-label={`Meeting ${w + 1} start time`} /></td>
                <td className={cellCls}><Input type="time" disabled={!canEdit} value={m.endTime ?? ''} onChange={(e) => setMeeting(w, { endTime: e.target.value })} className="!rounded-none !border-0 !py-1" aria-label={`Meeting ${w + 1} end time`} /></td>
                <td className={cellCls}><Input type="number" min={0} disabled={!canEdit} value={m.attendance || ''} onChange={(e) => setMeeting(w, { attendance: Number(e.target.value) || 0 })} className="!rounded-none !border-0 !py-1 text-center" aria-label={`Meeting ${w + 1} attendance`} /></td>
                <td className={cellCls}><Input type="number" min={0} step="0.01" disabled={!canEdit} value={m.offering || ''} onChange={(e) => setMeeting(w, { offering: Number(e.target.value) || 0 })} className="!rounded-none !border-0 !py-1 text-center" aria-label={`Meeting ${w + 1} offering`} /></td>
              </tr>
            ))}
            <tr className="bg-stone-100 font-semibold">
              <td className={cx(cellCls, 'px-2 py-1')}>TOTAL</td>
              <td className={cx(cellCls, 'px-2 text-center text-xs')} colSpan={3}>{t.meetings} meeting(s) held</td>
              <td className={cx(cellCls, 'px-2 text-center')}>{t.attendanceTotal}</td>
              <td className={cx(cellCls, 'px-2 text-center')}>{money(t.offering)}</td>
            </tr>
          </tbody>
        </table>
        <div className="mt-3 grid max-w-4xl gap-2 text-sm sm:grid-cols-3">
          <div className="rounded-xl border border-stone-200 p-3"><div className="text-xs text-stone-500">Cell meetings</div><b>{t.meetings} held · {t.attendanceTotal} attendance</b></div>
          <div className="rounded-xl border border-stone-200 p-3"><div className="text-xs text-stone-500">Sunday services</div><b>{t.sundays} held · {t.sundayAttendance} attendance</b></div>
          <div className="rounded-xl border border-stone-200 p-3"><div className="text-xs text-stone-500">Weekday services</div><b>{t.weekdays} held · {t.weekdayAttendance} attendance</b></div>
        </div>
        <p className="mt-3 text-xs text-stone-500 print:hidden">
          Set how many cell meetings, Sundays and weekday services were held, tick who came, then Save. Cell meeting attendance fills in from the ticks (you can change it).
          New people you add are saved as visitors in this cell so they can be followed up. This month: {t.CM} CM · {t.UCV} UCV · {t.ECV} ECV.
        </p>
      </div>
    </Card>
  );
}

