import { useEffect, useMemo, useState } from 'react';
import type React from 'react';
import { Link } from 'react-router-dom';
import { doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { ArrowRight, BellRing, Building2, CalendarCheck, CheckCircle2, Circle, ClipboardList, Hammer, Home, Landmark, Lock, MessageCircleHeart, MessageSquare, Network, Receipt, UserPlus, Users, Wallet } from 'lucide-react';
import { NAV } from '../components/Layout';
import { Badge, Button, Card } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { ALL, useData } from '../context/DataContext';
import { DEFAULT_REMIT, type RemitSettings } from '../lib/collections';
import { db } from '../lib/firebase';
import { MONTHS, isoDate, money, monthKey, monthLabel, monthRange, prettyDate, shortDate } from '../lib/format';
import { balances, movements, useAccounts, useCellLogsAll, useCollections, useExpenses, useGifts as useLedgerGifts, useLedger } from '../lib/ledger';
import { attentionItems, useOpenPastorNotes, ASSESS_LABEL } from '../lib/pastoral';
import { ROLE_LABELS, can, isGlobal } from '../lib/roles';
import { useSettingsDoc } from '../lib/settings';
import type { CellLog, Project, Service } from '../lib/types';
import { useServices } from './Attendance';
import { logId, logTotals } from './CellLogBook';
import { useCanCharity } from './Charity';
import { useMyCells } from './Cells';
import { ReminderForm } from './MemberProfile';
import { usePrayerRequests } from './Prayer';
import { useProjects } from './Projects';
import { useMonthReports } from './Reports';


function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** A tile that opens its page. */
function Tile({ to, label, value, sub, icon, tone = 'royal' }: { to: string; label: string; value: React.ReactNode; sub?: React.ReactNode; icon: React.ReactNode; tone?: 'royal' | 'gold' | 'emerald' | 'rose' }) {
  const tones = { royal: 'bg-royal-50 text-royal-600', gold: 'bg-gold-50 text-gold-700', emerald: 'bg-emerald-50 text-emerald-700', rose: 'bg-rose-50 text-rose-600' };
  return (
    <Link to={to} className="group block rounded-2xl border border-stone-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-royal-300 hover:shadow-md">
      <div className="flex items-start justify-between gap-2">
        <span className="text-sm text-stone-500">{label}</span>
        <span className={`rounded-xl p-2 ${tones[tone]}`}>{icon}</span>
      </div>
      <div className="mt-1 break-words font-display text-2xl font-bold text-royal-950">{value}</div>
      <div className="mt-1 flex items-center justify-between gap-2 text-xs text-stone-500"><span className="line-clamp-1">{sub}</span><ArrowRight className="h-3.5 w-3.5 shrink-0 text-stone-300 transition group-hover:translate-x-0.5 group-hover:text-royal-600" /></div>
    </Link>
  );
}

export default function Dashboard() {
  const { profile } = useAuth();
  const { members, branches, departments, scope, branchName, cells } = useData();
  const role = profile?.role;
  const TITLES = /^(rev|revd|pastor|ps|apostle|bishop|prophet|evangelist|elder|deacon|deaconess|dr|mr|mrs|ms|miss|bro|sis|brother|sister)\.?$/i;
  const first = (profile?.displayName ?? '').split(/\s+/).find((w) => w && !TITLES.test(w)) ?? profile?.displayName ?? '';
  const now = new Date();
  const { start, end } = monthRange(now.getFullYear(), now.getMonth());
  const canCharity = useCanCharity();
  const showAttendance = can(role, 'attendance.write');
  const showMoney = can(role, 'giving.read');
  const { services } = useServices(scope, 10, showAttendance);
  const last = services.find((s) => s.date <= isoDate(now));
  const { requests } = usePrayerRequests();
  const newPrayers = requests.filter((r) => r.status === 'new').length;
  const projects = useProjects(showMoney);
  const active = members.filter((m) => m.status === 'active');
  const modules = NAV.filter((n) => n.to !== '/' && (n.charity ? canCharity : !n.cap || can(role, n.cap)));
  const quick = [
    showAttendance && { to: '/attendance', label: 'Start check-in', icon: <CalendarCheck className="h-4 w-4" /> },
    showMoney && { to: '/service-finance', label: 'Record collection', icon: <Landmark className="h-4 w-4" /> },
    showMoney && { to: '/expenses', label: 'Record expense', icon: <Receipt className="h-4 w-4" /> },
    can(role, 'members.add') && { to: '/members', label: 'Add member', icon: <UserPlus className="h-4 w-4" /> },
    can(role, 'sms.send') && { to: '/messages', label: 'Send SMS', icon: <MessageSquare className="h-4 w-4" /> },
    (profile?.cellIds?.length ?? 0) > 0 && { to: `/cells/${profile!.cellIds![0]}`, label: 'My cell', icon: <Home className="h-4 w-4" /> },
  ].filter(Boolean) as { to: string; label: string; icon: React.ReactNode }[];

  return (
    <div>
      <div className="mb-6 overflow-hidden rounded-3xl bg-gradient-to-br from-royal-950 via-royal-900 to-royal-800 p-6 text-white shadow-lg sm:p-8">
        <div className="text-xs uppercase tracking-widest text-gold-300">{now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
        <h1 className="mt-1 font-display text-2xl font-extrabold sm:text-3xl">{greeting()}, {first}</h1>
        <p className="mt-1 text-sm text-royal-200">{profile ? ROLE_LABELS[profile.role] : ''} · {scope === ALL ? 'All branches' : branchName(scope)}</p>
        {quick.length > 0 && (
          <div className="mt-5 flex flex-wrap gap-2">
            {quick.map((q) => <Link key={q.to + q.label} to={q.to} className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-sm font-medium backdrop-blur transition hover:bg-gold-400 hover:text-royal-950">{q.icon}{q.label}</Link>)}
          </div>
        )}
      </div>

      {role === 'head_pastor' && <AttentionPanel />}
      {isGlobal(role) && (branches.length === 0 || departments.length === 0) && <SetupChecklist branches={branches.length} departments={departments.length} members={members.length} />}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {can(role, 'members.list') && <Tile to="/members" label="Active members" value={active.length} icon={<Users className="h-4 w-4" />} sub={`${active.filter((m) => m.category === 'adult').length} adults · ${active.filter((m) => m.category === 'teen').length} teens · ${active.filter((m) => m.category === 'child').length} children`} />}
        {can(role, 'members.list') && <Tile to="/members" label="New this month" value={members.filter((m) => m.joinedAt >= start && m.joinedAt <= end).length} icon={<UserPlus className="h-4 w-4" />} tone="emerald" sub={`${members.filter((m) => m.status === 'visitor').length} visitors to follow up`} />}
        {showAttendance && <Tile to={last ? `/attendance/${last.id}` : '/attendance'} label={last ? `Attendance · ${shortDate(last.date)}` : 'Attendance'} value={last ? (last.count || 0) + (last.visitors || 0) : '—'} icon={<CalendarCheck className="h-4 w-4" />} tone="gold" sub={last ? `${last.title || last.type} · ${last.count || 0} members + ${last.visitors || 0} guests` : 'No service yet'} />}
        {showMoney && <MoneyTile />}
        {can(role, 'cells.view') && <Tile to="/cells" label="Cells" value={cells.length} icon={<Home className="h-4 w-4" />} tone="gold" sub={`${members.filter((m) => m.cellId).length} members in cells`} />}
        {showMoney && projects && <Tile to="/projects" label="Projects going on" value={projects.filter((p) => p.status === 'active').length} icon={<Hammer className="h-4 w-4" />} sub={`${money(projects.reduce((t, p) => t + (p.raised || 0), 0))} raised so far`} />}
        {can(role, 'prayer.view') && <Tile to="/prayer-requests" label="Prayer requests" value={newPrayers} icon={<MessageCircleHeart className="h-4 w-4" />} tone="rose" sub="new, waiting for prayer" />}
        {isGlobal(role) && <Tile to="/branches" label="Branches" value={branches.length} icon={<Building2 className="h-4 w-4" />} sub={`${departments.length} departments`} />}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {showAttendance && <AttendanceTrend />}
        {showMoney && <MoneyWidget />}
        {can(role, 'cells.view') && <CellsWidget />}
        {showMoney && projects && projects.some((p) => p.status === 'active') && <ProjectsWidget projects={projects} />}
        {can(role, 'reports.view') && <ReportsWidget />}
        {scope === ALL && isGlobal(role) && branches.length > 0 && (
          <Card className="p-5">
            <div className="mb-4 flex items-center justify-between"><h2 className="font-semibold text-stone-900">Branches</h2><Link to="/branches" className="text-xs text-royal-700 hover:underline">Manage</Link></div>
            <ul className="space-y-3">
              {branches.map((b) => {
                const n = members.filter((m) => m.branchId === b.id && m.status === 'active').length;
                const max = Math.max(1, ...branches.map((x) => members.filter((m) => m.branchId === x.id && m.status === 'active').length));
                return (
                  <li key={b.id}><Link to="/branches" className="block hover:opacity-80">
                    <div className="mb-1 flex justify-between text-sm"><span className="text-stone-700">{b.name}</span><span className="font-medium text-royal-950">{n}</span></div>
                    <div className="h-2 rounded-full bg-stone-100"><div className="h-2 rounded-full bg-gold-400" style={{ width: `${(n / max) * 100}%` }} /></div>
                  </Link></li>
                );
              })}
            </ul>
          </Card>
        )}
        {can(role, 'members.list') && <Birthdays />}
      </div>

      <h2 className="mb-3 mt-8 font-display text-lg font-bold text-royal-950">Everything in TOGG</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {modules.map((n) => (
          <Link key={n.to} to={n.to} className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-3 text-sm font-medium text-stone-700 transition hover:border-royal-300 hover:text-royal-800">
            <span className="rounded-xl bg-royal-50 p-2 text-royal-600">{n.icon}</span>{n.label}
          </Link>
        ))}
      </div>
    </div>
  );
}

/** Money this month across all accounts → Accounts & expenses. */
function MoneyTile() {
  const m = useMonthMoney();
  return <Tile to="/expenses" label={`Money · ${MONTHS[new Date().getMonth()]}`} value={m ? money(m.balance) : '…'} icon={<Wallet className="h-4 w-4" />} tone="emerald" sub={m ? `in ${money(m.in)} · out ${money(m.out)}` : 'loading'} />;
}
function useMonthMoney() {
  const remit = useSettingsDoc<RemitSettings>('remittance', DEFAULT_REMIT);
  const collections = useCollections(); const gifts = useLedgerGifts(); const cellLogs = useCellLogsAll(); const ledger = useLedger(); const expenses = useExpenses();
  return useMemo(() => {
    if (!collections || !gifts || !cellLogs || !ledger || !expenses) return null;
    const mk = monthKey();
    const b = balances(movements({ collections, gifts, cellLogs, ledger, expenses, remit }), `${mk}-01`, `${mk}-31`);
    const rows = [...b.values()];
    return { rows, in: rows.reduce((t, x) => t + x.in, 0), out: rows.reduce((t, x) => t + x.out + x.remit, 0), balance: rows.reduce((t, x) => t + x.balance, 0) };
  }, [collections, gifts, cellLogs, ledger, expenses, remit]);
}
function MoneyWidget() {
  const m = useMonthMoney();
  const { label } = useAccounts();
  const top = (m?.rows ?? []).filter((r) => r.in || r.out).sort((a, b) => b.in - a.in).slice(0, 6);
  const max = Math.max(1, ...top.map((r) => r.in));
  return (
    <Card className="p-5">
      <div className="mb-4 flex items-center justify-between"><h2 className="font-semibold text-stone-900">Money this month</h2><Link to="/expenses" className="text-xs text-royal-700 hover:underline">Accounts</Link></div>
      {!m ? <p className="text-sm text-stone-400">Loading…</p> : top.length === 0 ? <p className="text-sm text-stone-400">Nothing recorded yet this month. <Link className="underline" to="/service-finance">Record a service collection</Link>.</p> : (
        <ul className="space-y-3">
          {top.map((r) => (
            <li key={r.account}><Link to="/expenses" className="block hover:opacity-80">
              <div className="mb-1 flex justify-between text-sm"><span className="text-stone-700">{label(r.account)}</span><span className="font-medium">{money(r.in)}{r.out ? <span className="text-xs text-red-600"> −{money(r.out)}</span> : null}</span></div>
              <div className="h-2 rounded-full bg-stone-100"><div className="h-2 rounded-full bg-emerald-500" style={{ width: `${(r.in / max) * 100}%` }} /></div>
            </Link></li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex flex-wrap gap-3 text-xs"><Link className="text-royal-700 underline" to="/tithe-tally">Tithe tally</Link><Link className="text-royal-700 underline" to="/giving">Giving</Link><Link className="text-royal-700 underline" to="/service-finance">Weekly report</Link></div>
    </Card>
  );
}
function ProjectsWidget({ projects }: { projects: Project[] }) {
  return (
    <Card className="p-5">
      <div className="mb-4 flex items-center justify-between"><h2 className="flex items-center gap-2 font-semibold text-stone-900"><Hammer className="h-4 w-4 text-gold-600" /> Projects</h2><Link to="/projects" className="text-xs text-royal-700 hover:underline">All projects</Link></div>
      <ul className="space-y-3">
        {projects.filter((p) => p.status === 'active').slice(0, 4).map((p) => {
          const pct = p.goal ? Math.min(100, Math.round((p.raised / p.goal) * 100)) : 0;
          return (
            <li key={p.id}><Link to={`/projects/${p.id}`} className="block hover:opacity-80">
              <div className="mb-1 flex justify-between text-sm"><span className="text-stone-700">{p.title}</span><span className="font-medium">{pct}%</span></div>
              <div className="h-2 rounded-full bg-stone-100"><div className="h-2 rounded-full bg-gold-500" style={{ width: `${pct}%` }} /></div>
            </Link></li>
          );
        })}
      </ul>
    </Card>
  );
}

function AttendanceTrend() {
  const { scope } = useData();
  const { services } = useServices(scope, scope === ALL ? 60 : 10);
  const list = useMemo(() => {
    if (scope !== ALL) return [...services].reverse();
    // Combine branches: one bar per date + service type.
    const m = new Map<string, Service>();
    services.forEach((s) => {
      const k = `${s.date}|${s.type}`;
      const cur = m.get(k);
      if (cur) m.set(k, { ...cur, id: '', count: (cur.count || 0) + (s.count || 0), visitors: (cur.visitors || 0) + (s.visitors || 0) });
      else m.set(k, { ...s });
    });
    return [...m.values()].slice(0, 10).reverse();
  }, [services, scope]);
  const max = Math.max(1, ...list.map((s) => (s.count || 0) + (s.visitors || 0)));
  return (
    <Card className="p-5 lg:col-span-2">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="font-semibold text-stone-900">Attendance</h2>
          <p className="text-xs text-stone-500">Last {list.length} services</p>
        </div>
        <Link to="/attendance" className="inline-flex items-center gap-1 text-xs text-royal-700 hover:underline">Take attendance <ArrowRight className="h-3 w-3" /></Link>
      </div>
      {list.length === 0 ? (
        <div className="flex h-44 flex-col items-center justify-center text-sm text-stone-400"><CalendarCheck className="mb-2 h-6 w-6" /> No services recorded yet.</div>
      ) : (
        <div className="flex h-48 items-end gap-2">
          {list.map((s) => {
            const total = (s.count || 0) + (s.visitors || 0);
            return (
              <Link to={s.id ? `/attendance/${s.id}` : '/attendance'} key={`${s.date}-${s.type}-${s.id}`} className="group flex flex-1 flex-col items-center gap-1" title={`${s.title || s.type}: ${total}`}>
                <span className="text-[11px] font-medium text-stone-500 group-hover:text-royal-700">{total}</span>
                <div className="w-full max-w-[44px] rounded-t-lg bg-royal-600 transition group-hover:bg-gold-400" style={{ height: `${Math.max(4, (total / max) * 140)}px` }} />
                <span className="text-[10px] text-stone-400">{shortDate(s.date)}</span>
              </Link>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function Birthdays() {
  const { members } = useData();
  const list = useMemo(() => {
    const now = new Date();
    const out: { name: string; day: number; id: string }[] = [];
    members.forEach((m) => {
      if (!m.dob) return;
      const [, mm, dd] = m.dob.split('-').map(Number);
      if (mm - 1 === now.getMonth()) out.push({ id: m.id, name: `${m.firstName} ${m.lastName}`, day: dd });
    });
    return out.sort((a, b) => a.day - b.day);
  }, [members]);
  const todayN = new Date().getDate();
  return (
    <Card className="p-5">
      <h2 className="mb-4 font-semibold text-stone-900">🎂 Birthdays in {MONTHS[new Date().getMonth()]}</h2>
      {list.length === 0 ? <p className="text-sm text-stone-400">No birthdays recorded this month.</p> : (
        <ul className="max-h-60 space-y-2 overflow-y-auto">
          {list.map((b) => (
            <li key={b.id} className={`flex items-center justify-between rounded-lg px-2 py-1 text-sm ${b.day === todayN ? 'bg-gold-50 font-medium text-gold-800' : 'text-stone-700'}`}>
              <Link to={`/members/${b.id}`} className="hover:underline">{b.name}</Link><span className="text-xs text-stone-500">{b.day === todayN ? 'Today!' : `${b.day} ${MONTHS[new Date().getMonth()].slice(0, 3)}`}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function SetupChecklist({ branches, departments, members }: { branches: number; departments: number; members: number }) {
  const steps = [
    { done: branches > 0, label: 'Add your headquarters and branches', to: '/branches', icon: <Building2 className="h-4 w-4" /> },
    { done: departments > 0, label: 'Set up departments (Choir, Ushering, Media…)', to: '/departments', icon: <Network className="h-4 w-4" /> },
    { done: members > 0, label: 'Add members or share the registration link', to: '/members', icon: <Users className="h-4 w-4" /> },
    { done: false, label: 'Invite the associate pastor, branch pastors and staff to sign up, then give them roles', to: '/users', icon: <UserPlus className="h-4 w-4" /> },
  ];
  return (
    <Card className="mb-6 overflow-hidden">
      <div className="bg-royal-950 px-5 py-4 text-white">
        <h2 className="font-display text-lg font-bold">Let's set up TOGG</h2>
        <p className="text-sm text-royal-300">A few steps and every branch is ready to go.</p>
      </div>
      <ul className="divide-y divide-stone-100">
        {steps.map((s) => (
          <li key={s.label}>
            <Link to={s.to} className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-stone-50">
              {s.done ? <CheckCircle2 className="h-5 w-5 text-emerald-500" /> : <Circle className="h-5 w-5 text-stone-300" />}
              <span className={s.done ? 'text-stone-400 line-through' : 'text-stone-800'}>{s.label}</span>
              <ArrowRight className="ml-auto h-4 w-4 text-stone-300" />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ReportsWidget() {
  const { profile } = useAuth();
  const { scope, departments } = useData();
  const month = monthKey();
  const isHead = !can(profile?.role, 'reports.review') && (profile?.departmentIds?.length ?? 0) > 0;
  const branch = profile?.branchId ?? scope;
  const reports = useMonthReports(month, branch, isHead ? profile?.departmentIds ?? [] : null) ?? [];
  const by = (st: string) => reports.filter((r) => r.status === st).length;
  const expected = (isHead ? profile?.departmentIds.length ?? 0 : departments.length) * 3;
  return (
    <Card className="p-5">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="flex items-center gap-2 font-semibold text-stone-900"><ClipboardList className="h-4 w-4 text-royal-600" /> Dept. reports · {monthLabel(month)}</h2>
        <Link to="/reports" className="text-xs text-royal-700 hover:underline">Open</Link>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-gold-50 py-3"><div className="font-display text-xl font-bold text-gold-700">{by('submitted')}</div><div className="text-[11px] text-stone-500">{isHead ? 'Submitted' : 'To review'}</div></div>
        <div className="rounded-xl bg-emerald-50 py-3"><div className="font-display text-xl font-bold text-emerald-700">{by('approved')}</div><div className="text-[11px] text-stone-500">Approved</div></div>
        <div className="rounded-xl bg-red-50 py-3"><div className="font-display text-xl font-bold text-red-700">{by('returned')}</div><div className="text-[11px] text-stone-500">Returned</div></div>
      </div>
      {branch !== ALL && <p className="mt-3 text-xs text-stone-500">{reports.filter((r) => r.status !== 'draft').length} of {expected} reports, budgets and plans in.</p>}
    </Card>
  );
}

function CellsWidget() {
  const { cells } = useMyCells();
  const month = monthKey();
  const [logs, setLogs] = useState<Record<string, CellLog | null>>({});
  useEffect(() => {
    const un = cells.slice(0, 40).map((c) => onSnapshot(doc(db, 'cellLogs', logId(c.id, month)), (d) => setLogs((x) => ({ ...x, [c.id]: d.exists() ? (d.data() as CellLog) : null })), () => {}));
    return () => un.forEach((u) => u());
  }, [cells, month]);
  const rows = cells.map((c) => ({ c, t: logs[c.id] ? logTotals(logs[c.id]!) : null }));
  const sum = rows.reduce((a, { t }) => ({ meetings: a.meetings + (t?.meetings ?? 0), att: a.att + (t?.attendanceTotal ?? 0), ucv: a.ucv + (t?.UCV ?? 0), offering: a.offering + (t?.offering ?? 0) }), { meetings: 0, att: 0, ucv: 0, offering: 0 });
  return (
    <Card className="p-5">
      <div className="mb-4 flex items-center justify-between"><h2 className="flex items-center gap-2 font-semibold text-stone-900"><Home className="h-4 w-4 text-gold-600" /> Cells · {monthLabel(month)}</h2><Link to="/cells" className="text-xs text-royal-700 hover:underline">Open</Link></div>
      <div className="mb-3 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-royal-50 py-2"><div className="font-display text-lg font-bold text-royal-800">{sum.meetings}</div><div className="text-[11px] text-stone-500">meetings</div></div>
        <div className="rounded-xl bg-gold-50 py-2"><div className="font-display text-lg font-bold text-gold-700">{sum.att}</div><div className="text-[11px] text-stone-500">total attendance</div></div>
        <div className="rounded-xl bg-emerald-50 py-2"><div className="font-display text-lg font-bold text-emerald-700">{sum.ucv}</div><div className="text-[11px] text-stone-500">new converts</div></div>
      </div>
      <ul className="max-h-48 space-y-1 overflow-y-auto text-sm">
        {rows.map(({ c, t }) => (
          <li key={c.id}><Link to={`/cells/${c.id}`} className="flex justify-between rounded-lg px-2 py-1 hover:bg-stone-50"><span className="text-stone-700">{c.name}</span>{t ? <span className="text-xs text-stone-500">{t.meetings} mtg · {t.attendanceTotal} att.</span> : <span className="text-xs text-amber-600">log book not filled</span>}</Link></li>
        ))}
      </ul>
    </Card>
  );
}

function AttentionPanel() {
  const notes = useOpenPastorNotes(true);
  const items = attentionItems(notes);
  const { requests } = usePrayerRequests();
  const forMe = requests.filter((r) => r.toLevel === 'head_pastor' && r.status === 'new');
  const prayers = forMe.filter((r) => r.kind === 'prayer').length;
  const testimonies = forMe.length - prayers;
  const [adding, setAdding] = useState(false);
  return (
    <Card className="mb-6 overflow-hidden border-gold-200">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-gold-50 to-white px-5 py-3">
        <h2 className="flex items-center gap-2 font-semibold text-stone-900"><Lock className="h-4 w-4 text-gold-600" /> For your attention</h2>
        <Button size="sm" variant="outline" onClick={() => setAdding(true)}><BellRing className="h-4 w-4" /> Add reminder</Button>
      </div>
      {items.length === 0 && forMe.length === 0 ? (
        <p className="px-5 py-4 text-sm text-stone-500">Nothing needs your attention. Mark members on their page (Fair / Needs improvement) or set reminders, and they will show here.</p>
      ) : (
        <ul className="divide-y divide-stone-100">
          {forMe.length > 0 && (
            <li className="flex items-center gap-3 px-5 py-3 text-sm">
              <Badge color="royal">Prayer</Badge>
              <span className="flex-1">Sent privately to you: {[prayers && `${prayers} new prayer request${prayers > 1 ? 's' : ''}`, testimonies && `${testimonies} testimon${testimonies > 1 ? 'ies' : 'y'}`].filter(Boolean).join(' and ')}</span>
              <Link to="/prayer-requests" className="text-royal-700 hover:underline">Open</Link>
            </li>
          )}
          {items.map((n) => (
            <li key={n.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
              {n.rating ? <Badge color="red">{ASSESS_LABEL[n.rating]}</Badge> : <Badge color="gold">Reminder</Badge>}
              <span className="min-w-0 flex-1">
                {n.memberId ? <Link to={`/members/${n.memberId}`} className="font-medium text-royal-800 hover:underline">{n.memberName}</Link> : null}
                {n.memberId ? ' · ' : ''}{n.area}{n.note && <span className="text-stone-500"> — {n.note}</span>}
                {n.remindOn && <span className="ml-1 text-xs text-stone-400">({prettyDate(n.remindOn)})</span>}
              </span>
              <button className="text-xs text-royal-700 hover:underline" onClick={() => updateDoc(doc(db, 'pastorNotes', n.id), { done: true })}>Done</button>
            </li>
          ))}
        </ul>
      )}
      {adding && <ReminderForm memberId="" memberName="" onClose={() => setAdding(false)} />}
    </Card>
  );
}
