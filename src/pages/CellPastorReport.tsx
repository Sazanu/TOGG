import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { collection, doc, onSnapshot, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { CheckCircle2, ClipboardList, Printer, Send } from 'lucide-react';
import { Badge, Button, Card, Empty, Field, PageHeader, Spinner, Textarea, errorText, useToast } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { ALL, useData } from '../context/DataContext';
import { db } from '../lib/firebase';
import { money, monthKey, monthLabel, shiftMonth } from '../lib/format';
import { isGlobal } from '../lib/roles';
import type { CellLog } from '../lib/types';
import { logId, logTotals } from './CellLogBook';

export interface CellPastorReport {
  id: string; uid: string; pastorName: string; branchId: string; month: string; cellIds: string[];
  visits: string; followUps: string; challenges: string; recommendations: string; prayerPoints: string;
  status: 'draft' | 'submitted' | 'reviewed'; reviewNote?: string;
}
const FIELDS: [keyof CellPastorReport, string, string][] = [
  ['visits', 'Visits made', 'Which cells / homes did you visit this month? What did you find?'],
  ['followUps', 'Follow-up of new people and absentees', 'New converts, first-timers and members who stopped coming'],
  ['challenges', 'Challenges', 'Leaders, venues, attendance, transport…'],
  ['recommendations', 'Recommendations', 'What should the church do?'],
  ['prayerPoints', 'Prayer points', ''],
];

/** The monthly report of a cell pastor on the cells they oversee. Figures come from the cell log books. */
export default function CellPastorReportPage() {
  const { profile } = useAuth();
  const { cells, scope, branchName } = useData();
  const toast = useToast();
  const [month, setMonth] = useState(monthKey());
  const reviewer = isGlobal(profile?.role) || profile?.role === 'branch_pastor';
  const mine = cells.filter((c) => (profile?.pastorCellIds ?? []).includes(c.id));
  const [logs, setLogs] = useState<Record<string, CellLog | null>>({});
  const [report, setReport] = useState<CellPastorReport | null>(null);
  const [all, setAll] = useState<CellPastorReport[] | null>(null);
  const [busy, setBusy] = useState(false);
  const id = `${profile?.uid}_${month}`;

  useEffect(() => {
    const un = mine.map((c) => onSnapshot(doc(db, 'cellLogs', logId(c.id, month)), (d) => setLogs((x) => ({ ...x, [c.id]: d.exists() ? (d.data() as CellLog) : null })), () => {}));
    return () => un.forEach((u) => u());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mine.map((c) => c.id).join(), month]);
  useEffect(() => {
    if (!mine.length || !profile) return;
    return onSnapshot(doc(db, 'cellPastorReports', id), (d) => setReport(d.exists() ? ({ id: d.id, ...d.data() } as CellPastorReport) : {
      id, uid: profile.uid, pastorName: profile.displayName, branchId: profile.branchId ?? mine[0].branchId, month, cellIds: mine.map((c) => c.id),
      visits: '', followUps: '', challenges: '', recommendations: '', prayerPoints: '', status: 'draft',
    }), () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, mine.length]);
  useEffect(() => {
    if (!reviewer) return;
    const base = collection(db, 'cellPastorReports');
    const branch = profile?.branchId ?? scope;
    return onSnapshot(branch === ALL ? query(base, where('month', '==', month)) : query(base, where('branchId', '==', branch), where('month', '==', month)),
      (s) => setAll(s.docs.map((d) => ({ id: d.id, ...d.data() }) as CellPastorReport)), () => setAll([]));
  }, [reviewer, month, scope, profile?.branchId]);

  const rows = useMemo(() => mine.map((c) => ({ c, t: logs[c.id] ? logTotals(logs[c.id]!) : null })), [mine, logs]);

  async function save(e: FormEvent | null, status: 'draft' | 'submitted') {
    e?.preventDefault();
    if (!report) return;
    setBusy(true);
    try {
      const { id: _omit, ...data } = report; void _omit;
      await setDoc(doc(db, 'cellPastorReports', id), { ...data, cellIds: mine.map((c) => c.id), status, updatedAt: serverTimestamp() });
      toast('ok', status === 'submitted' ? 'Report submitted to the pastor.' : 'Saved.');
    } catch (err) { toast('err', errorText(err)); } finally { setBusy(false); }
  }

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Cell pastor report" subtitle={monthLabel(month)} actions={<Button variant="outline" onClick={() => window.print()} className="print:hidden"><Printer className="h-4 w-4" /> Print</Button>} />
      <Card className="mb-4 flex items-center gap-2 p-3 print:hidden">
        <Button size="sm" variant="ghost" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">‹</Button>
        <span className="text-sm font-medium">{monthLabel(month)}</span>
        <Button size="sm" variant="ghost" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">›</Button>
      </Card>

      {mine.length > 0 && (
        <Card className="mb-6">
          <div className="border-b border-stone-100 px-5 py-3"><h2 className="font-semibold text-stone-900">My cells — from the log books</h2></div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs uppercase tracking-wide text-stone-500">{['Cell', 'Leader', 'Cell meetings held', 'Cell attendance (total)', 'Sunday attendance', 'Weekday attendance', 'Offering', 'CM / UCV / ECV'].map((h) => <th key={h} className="px-4 py-2 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {rows.map(({ c, t }) => (
                  <tr key={c.id} className="border-t border-stone-100">
                    <td className="px-4 py-2"><Link to={`/cells/${c.id}`} className="font-medium text-royal-800 underline">{c.name}</Link></td>
                    <td className="px-4 py-2">{c.leaderName || '—'}</td>
                    {t ? <>
                      <td className="px-4 py-2">{t.meetings}</td><td className="px-4 py-2">{t.attendanceTotal}</td><td className="px-4 py-2">{t.sundayAttendance} ({t.sundays} Sundays)</td>
                      <td className="px-4 py-2">{t.weekdayAttendance} ({t.weekdays})</td><td className="px-4 py-2">{money(t.offering)}</td><td className="px-4 py-2">{t.CM} / {t.UCV} / {t.ECV}</td>
                    </> : <td colSpan={6} className="px-4 py-2 text-amber-700">Log book not filled for this month</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {mine.length > 0 && (report ? (
        <form onSubmit={(e) => save(e, 'submitted')}>
          <Card className="mb-6 space-y-4 p-5">
            <div className="flex items-center justify-between"><h2 className="font-semibold text-stone-900">My report</h2><Badge color={report.status === 'draft' ? 'gray' : report.status === 'submitted' ? 'gold' : 'green'}>{report.status}</Badge></div>
            {FIELDS.map(([k, l, hint]) => <Field key={k} label={l} hint={hint}><Textarea rows={3} value={String(report[k] ?? '')} onChange={(e) => setReport({ ...report, [k]: e.target.value })} /></Field>)}
            {report.reviewNote && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800"><b>Pastor's note:</b> {report.reviewNote}</p>}
            <div className="flex justify-end gap-2 print:hidden">
              <Button type="button" variant="outline" loading={busy} onClick={() => save(null, 'draft')}>Save draft</Button>
              <Button type="submit" loading={busy}><Send className="h-4 w-4" /> Submit</Button>
            </div>
          </Card>
        </form>
      ) : <Spinner />)}

      {reviewer && (
        <Card>
          <div className="border-b border-stone-100 px-5 py-3"><h2 className="font-semibold text-stone-900">Cell pastors' reports · {monthLabel(month)}</h2></div>
          {!all ? <Spinner /> : all.length === 0 ? <Empty icon={<ClipboardList />} title="No cell pastor reports yet">Make cell pastors under Leadership &amp; roles → Cell leaders → Choose pastor, and give them a login.</Empty> : (
            <ul className="divide-y divide-stone-100">
              {all.map((r) => <ReviewRow key={r.id} r={r} cellName={(id) => cells.find((c) => c.id === id)?.name ?? id} branch={branchName(r.branchId)} />)}
            </ul>
          )}
        </Card>
      )}
      {mine.length === 0 && !reviewer && <Empty icon={<ClipboardList />} title="You are not a cell pastor">Ask the Head Pastor to make you the cell pastor of your cells (Leadership &amp; roles).</Empty>}
    </div>
  );
}

function ReviewRow({ r, cellName, branch }: { r: CellPastorReport; cellName: (id: string) => string; branch: string }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(r.reviewNote ?? '');
  async function review() {
    try { await setDoc(doc(db, 'cellPastorReports', r.id), { status: 'reviewed', reviewNote: note.trim() }, { merge: true }); toast('ok', 'Marked as reviewed.'); setOpen(false); }
    catch (e) { toast('err', errorText(e)); }
  }
  return (
    <li className="px-5 py-3 text-sm">
      <button className="flex w-full items-center gap-3 text-left" onClick={() => setOpen(!open)}>
        <div className="flex-1"><b>{r.pastorName}</b><div className="text-xs text-stone-500">{branch} · {r.cellIds.map(cellName).join(', ')}</div></div>
        <Badge color={r.status === 'reviewed' ? 'green' : r.status === 'submitted' ? 'gold' : 'gray'}>{r.status}</Badge>
      </button>
      {open && (
        <div className="mt-3 space-y-2 rounded-xl bg-stone-50 p-3">
          {FIELDS.map(([k, l]) => r[k] ? <p key={k}><b>{l}:</b> {String(r[k])}</p> : null)}
          <div className="flex gap-2"><input className="flex-1 rounded-lg border border-stone-300 px-2 py-1" placeholder="Note to the cell pastor" value={note} onChange={(e) => setNote(e.target.value)} /><Button size="sm" onClick={review}><CheckCircle2 className="h-4 w-4" /> Reviewed</Button></div>
        </div>
      )}
    </li>
  );
}

