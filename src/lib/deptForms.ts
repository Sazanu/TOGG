import type { Department } from './types';

/** Each department reports on different things. */
export type DeptForm = 'general' | 'finance' | 'organising' | 'media' | 'children' | 'protocol' | 'evangelism' | 'music';
export const DEPT_FORM_LABELS: Record<DeptForm, string> = {
  general: 'General', finance: 'Finance', organising: 'Organising (inventory)', media: 'Media', children: "Children's ministry",
  protocol: 'Protocol / ushering', evangelism: 'Evangelism & follow-up', music: 'Music & drama',
};

/** The form a department uses: set on the department, or recognised from its name. */
export function deptForm(d: Pick<Department, 'name'> & { reportForm?: DeptForm | null } | undefined): DeptForm {
  if (!d) return 'general';
  if (d.reportForm) return d.reportForm;
  const n = d.name.toLowerCase();
  if (/financ|account|treasur/.test(n)) return 'finance';
  if (/organi[sz]/.test(n)) return 'organising';
  if (/media|technical|sound/.test(n)) return 'media';
  if (/child|kids|sunday school/.test(n)) return 'children';
  if (/protocol|usher/.test(n)) return 'protocol';
  if (/evangel|follow|outreach/.test(n)) return 'evangelism';
  if (/music|choir|drama|praise|worship/.test(n)) return 'music';
  return 'general';
}

export interface ExtraField { key: string; label: string; type: 'number' | 'text' | 'money' }
/** Department-specific lines of the monthly report (stored in report.extra). */
export const EXTRA_FIELDS: Record<DeptForm, ExtraField[]> = {
  general: [],
  finance: [
    { key: 'servicesCounted', label: 'Service collections counted', type: 'number' },
    { key: 'bankDeposits', label: 'Money deposited in the bank (GH₵)', type: 'money' },
    { key: 'remittancePaid', label: 'Remittance (30%) paid to HQ (GH₵)', type: 'money' },
    { key: 'cashAtHand', label: 'Cash at hand at month end (GH₵)', type: 'money' },
    { key: 'outstanding', label: 'Bills / payments still outstanding', type: 'text' },
    { key: 'discrepancies', label: 'Differences found when counting or tallying', type: 'text' },
  ],
  organising: [
    { key: 'eventsOrganised', label: 'Programmes / events organised', type: 'text' },
    { key: 'itemsPurchased', label: 'Items bought or received this month', type: 'text' },
    { key: 'itemsRepaired', label: 'Items repaired', type: 'text' },
    { key: 'venueIssues', label: 'Venue, chairs, canopies, cleaning issues', type: 'text' },
  ],
  media: [
    { key: 'servicesCovered', label: 'Services covered (sound / projection)', type: 'number' },
    { key: 'livestreams', label: 'Live streams', type: 'number' },
    { key: 'socialPosts', label: 'Social media posts', type: 'number' },
    { key: 'reach', label: 'Reach / views / new followers', type: 'text' },
    { key: 'recordings', label: 'Messages recorded and archived', type: 'number' },
    { key: 'equipmentStatus', label: 'Equipment status (faults, needs)', type: 'text' },
  ],
  children: [
    { key: 'childrenTotal', label: "Children's attendance this month (total)", type: 'number' },
    { key: 'newChildren', label: 'New children', type: 'number' },
    { key: 'teachers', label: 'Teachers who served', type: 'number' },
    { key: 'lessons', label: 'Lessons / topics taught', type: 'text' },
    { key: 'parentsContacted', label: 'Parents contacted / visits', type: 'text' },
  ],
  protocol: [
    { key: 'servicesServed', label: 'Services served', type: 'number' },
    { key: 'onDuty', label: 'Ushers / protocol on duty (total)', type: 'number' },
    { key: 'visitorsReceived', label: 'Visitors received and seated', type: 'number' },
    { key: 'incidents', label: 'Incidents / special guests', type: 'text' },
  ],
  evangelism: [
    { key: 'outreaches', label: 'Outreaches held', type: 'number' },
    { key: 'peopleReached', label: 'People reached', type: 'number' },
    { key: 'souls', label: 'Souls won (decisions for Christ)', type: 'number' },
    { key: 'followUps', label: 'Follow-ups done', type: 'number' },
    { key: 'joined', label: 'New people who joined the church', type: 'number' },
    { key: 'areas', label: 'Areas / communities covered', type: 'text' },
  ],
  music: [
    { key: 'rehearsals', label: 'Rehearsals held', type: 'number' },
    { key: 'ministrations', label: 'Ministrations', type: 'number' },
    { key: 'newSongs', label: 'New songs learnt', type: 'text' },
    { key: 'instruments', label: 'Instruments and robes status', type: 'text' },
  ],
};

export const CONDITIONS = ['Good', 'Fair', 'Needs repair', 'Broken', 'Missing'] as const;
export type Condition = (typeof CONDITIONS)[number];
export interface InventoryItem {
  id: string; branchId: string; departmentId: string; name: string; category: string; quantity: number;
  location: string; condition: Condition; acquired: string; value: number; notes: string;
}
export const INVENTORY_CATEGORIES = ['Furniture (chairs, tables)', 'Canopies & tents', 'Sound & media', 'Musical instruments', 'Electrical & lighting', 'Decoration', 'Kitchen & hospitality', 'Office', 'Vehicles', 'Building & fittings', 'Other'];
