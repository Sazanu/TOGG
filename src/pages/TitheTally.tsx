import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Download, Scale, XCircle } from 'lucide-react';
import { Button, Card, Empty, PageHeader, Spinner, Stat, cx } from '../components/ui';
import { normLines } from '../lib/collections';
import { downloadExcel } from '../lib/csv';
import { monthKey, monthLabel, money, prettyDate, shiftMonth } from '../lib/format';
import { useCollections, useGifts } from '../lib/ledger';

/** Do the tithes counted at each service agree with the tithes recorded against members' names? */
export default function TitheTally() {
  const [month, setMonth] = useState(monthKey());
  const [open, setOpen] = useState('');
  const collections = useCollections();
  const gifts = useGifts();
  const rows = useMemo(() => {
    if (!collections || !gifts) return null;
    const dates = new Map<string, { services: { id: string; title: string; tithe: number }[]; members: { name: string; amount: number; method: string; memberId: string | null }[] }>();
    const at = (d: string) => { if (!dates.has(d)) dates.set(d, { services: [], members: [] }); return dates.get(d)!; };
    collections.filter((c) => c.date.startsWith(month)).forEach((c) => { const t = normLines(c.lines).tithe ?? 0; at(c.date).services.push({ id: c.id, title: c.title || c.serviceType, tithe: t }); });
    gifts.filter((g) => g.type === 'tithe' && g.date.startsWith(month)).forEach((g) => at(g.date).members.push({ name: g.memberName || 'No name', amount: Number(g.amount) || 0, method: g.method, memberId: g.memberId }));
    return [...dates.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([date, v]) => {
      const counted = v.services.reduce((t, s) => t + s.tithe, 0);
      const named = v.members.reduce((t, m) => t + m.amount, 0);
      return { date, ...v, counted, named, diff: Math.round((counted - named) * 100) / 100 };
    });
  }, [collections, gifts, month]);
  const withService = (rows ?? []).filter((r) => r.services.length);
  const outside = (rows ?? []).filter((r) => !r.services.length);
  const t = withService.reduce((a, r) => ({ counted: a.counted + r.counted, named: a.named + r.named }), { counted: 0, named: 0 });
  const outsideTotal = outside.reduce((a, r) => a + r.named, 0);
  const off = withService.filter((r) => Math.abs(r.diff) >= 0.01).length;

  function exportXlsx() {
    downloadExcel(`togg-tithe-tally-${month}.xlsx`, [
      { name: 'Tally', rows: (rows ?? []).map((r) => ({ Date: r.date, Services: r.services.map((s) => s.title).join(', ') || '(no service)', 'Counted at service': r.counted, 'Recorded per member': r.named, Members: r.members.length, Difference: r.services.length ? r.diff : '' })) },
      { name: 'Member tithes', rows: (rows ?? []).flatMap((r) => r.members.map((m) => ({ Date: r.date, Member: m.name, Amount: m.amount, Method: m.method }))) },
    ]);
  }
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Tithe tally" subtitle={`Service collections vs. members' tithe records · ${monthLabel(month)}`} actions={<>
        <Link to="/tithes"><Button variant="outline">Tithe cards</Button></Link>
        <Button variant="outline" onClick={exportXlsx}><Download className="h-4 w-4" /> Excel</Button>
      </>} />
      <Card className="mb-4 flex items-center gap-2 p-3">
        <Button size="sm" variant="ghost" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">‹</Button>
        <span className="text-sm font-medium">{monthLabel(month)}</span>
        <Button size="sm" variant="ghost" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">›</Button>
      </Card>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Counted at services" value={money(t.counted)} icon={<Scale className="h-4 w-4" />} />
        <Stat label="Recorded per member" value={money(t.named)} sub="on service days" />
        <Stat label="Difference" value={money(t.counted - t.named)} sub={off ? `${off} day(s) do not tally` : 'all tally'} />
        <Stat label="Paid outside a service" value={money(outsideTotal)} sub="MoMo, online, office" />
      </div>
      <Card>
        {!rows ? <Spinner /> : rows.length === 0 ? <Empty icon={<Scale />} title="No tithes this month">Record the service collection (Service finance) and members' tithes (Tithes).</Empty> : (
          <ul className="divide-y divide-stone-100">
            {rows.map((r) => {
              const ok = r.services.length && Math.abs(r.diff) < 0.01;
              return (
                <li key={r.date}>
                  <button className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm hover:bg-stone-50/70" onClick={() => setOpen(open === r.date ? '' : r.date)}>
                    {r.services.length ? (ok ? <CheckCircle2 className="h-5 w-5 text-emerald-500" /> : <XCircle className="h-5 w-5 text-red-500" />) : <span className="h-5 w-5" />}
                    <div className="min-w-0 flex-1"><div className="font-medium text-stone-900">{prettyDate(r.date)}</div><div className="text-xs text-stone-500">{r.services.map((s) => s.title).join(', ') || 'No service collection — paid outside a service'} · {r.members.length} member record(s)</div></div>
                    <div className="text-right text-xs"><div>Counted {money(r.counted)}</div><div>Recorded {money(r.named)}</div></div>
                    {r.services.length > 0 && <span className={cx('w-28 text-right font-semibold', ok ? 'text-emerald-700' : 'text-red-600')}>{ok ? 'Tallies' : `${r.diff > 0 ? '+' : ''}${money(r.diff)}`}</span>}
                  </button>
                  {open === r.date && (
                    <div className="bg-stone-50 px-5 py-3 text-sm">
                      {r.services.map((s) => <div key={s.id}><Link className="text-royal-800 underline" to={`/service-finance/${s.id}`}>{s.title}</Link>: tithe counted {money(s.tithe)}</div>)}
                      {r.members.length === 0 ? <p className="mt-1 text-stone-500">No member tithe records on this day. Record them under Tithes so each member's card is right.</p> : (
                        <ul className="mt-2 grid gap-1 sm:grid-cols-2">{r.members.map((m, i) => <li key={i} className="flex justify-between rounded-lg bg-white px-3 py-1.5">{m.memberId ? <Link className="underline" to={`/members/${m.memberId}`}>{m.name}</Link> : m.name}<b>{money(m.amount)}</b></li>)}</ul>
                      )}
                      {r.services.length > 0 && !ok && <p className="mt-2 text-xs text-red-700">{r.diff > 0 ? `${money(r.diff)} counted at the service is not yet recorded against members' names.` : `${money(-r.diff)} more is recorded against members than was counted at the service.`}</p>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
