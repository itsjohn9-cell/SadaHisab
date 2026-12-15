import { db } from '../db/db';
import {
  CoordinatorGroup,
  CoordinatorSubItem,
  CoordinatorSubItemMonthStatus,
  RosterItem,
  Transaction
} from '../types';

export const CONNECT_DEC_2026_SUBMISSIONS_V1_KEY = 'connect_dec_2026_submissions_v2';

export interface GroupMonthSummary {
  totalCommitted: number;
  paidTotal: number;
  pendingTotal: number;
  passedTotal: number;
  paidCount: number;
  pendingCount: number;
  passedCount: number;
  linkedTxIds: string[];
}

export function getSubItemMonthState(
  sub: CoordinatorSubItem,
  monthYM: string
): CoordinatorSubItemMonthStatus {
  const override = sub.monthlyStatus?.[monthYM];
  if (override) {
    return {
      status: override.status || 'PENDING',
      amount: override.amount !== undefined ? Number(override.amount) : Number(sub.defaultAmount || 0),
      linkedTxId: override.linkedTxId,
      periodLabel: override.periodLabel,
      note: override.note,
      updatedAt: override.updatedAt
    };
  }
  return {
    status: 'PENDING',
    amount: Number(sub.defaultAmount || 0)
  };
}

export function getGroupMonthSummary(group: CoordinatorGroup, monthYM: string): GroupMonthSummary {
  let totalCommitted = 0;
  let paidTotal = 0;
  let pendingTotal = 0;
  let passedTotal = 0;
  let paidCount = 0;
  let pendingCount = 0;
  let passedCount = 0;
  const txSet = new Set<string>();

  for (const sub of group.subItems || []) {
    const state = getSubItemMonthState(sub, monthYM);
    const amt = Number(state.amount ?? sub.defaultAmount ?? 0);
    if (state.status !== 'PASSED') {
      totalCommitted += amt;
    }
    if (state.status === 'PAID') {
      paidTotal += amt;
      paidCount += 1;
    } else if (state.status === 'PASSED') {
      passedTotal += amt;
      passedCount += 1;
    } else {
      pendingTotal += amt;
      pendingCount += 1;
    }
    if (state.linkedTxId) {
      txSet.add(state.linkedTxId);
    }
  }

  return {
    totalCommitted,
    paidTotal,
    pendingTotal,
    passedTotal,
    paidCount,
    pendingCount,
    passedCount,
    linkedTxIds: Array.from(txSet)
  };
}

export async function upsertCoordinatorGroup(group: CoordinatorGroup): Promise<CoordinatorGroup> {
  const totalMonthlyCommitment = (group.subItems || []).reduce(
    (sum, s) => sum + Number(s.defaultAmount || 0),
    0
  );
  const normalized: CoordinatorGroup = {
    ...group,
    totalMonthlyCommitment
  };
  await db.coordinator_groups.put(normalized);

  // Sync matching roster item defaultAmount if linked
  const linkedRoster =
    (group.rosterItemId && (await db.roster_items.get(group.rosterItemId))) ||
    (await db.roster_items.where('coordinatorGroupId').equals(group.id).first());
  if (linkedRoster) {
    await db.roster_items.update(linkedRoster.id, {
      defaultAmount: totalMonthlyCommitment,
      beneficiaryPhone: group.phone || linkedRoster.beneficiaryPhone,
      whatsappNumber: group.whatsappNumber || linkedRoster.whatsappNumber
    });
  }

  return normalized;
}

export async function deleteCoordinatorGroup(groupId: string): Promise<void> {
  await db.coordinator_groups.delete(groupId);
}

export async function addOrUpdateSubItem(
  groupId: string,
  subItem: CoordinatorSubItem
): Promise<CoordinatorGroup | null> {
  const group = await db.coordinator_groups.get(groupId);
  if (!group) return null;

  const existingIdx = (group.subItems || []).findIndex(s => s.id === subItem.id);
  const nextSubItems = [...(group.subItems || [])];
  if (existingIdx >= 0) {
    nextSubItems[existingIdx] = subItem;
  } else {
    nextSubItems.push(subItem);
  }

  return upsertCoordinatorGroup({
    ...group,
    subItems: nextSubItems
  });
}

export async function deleteSubItem(
  groupId: string,
  subItemId: string
): Promise<CoordinatorGroup | null> {
  const group = await db.coordinator_groups.get(groupId);
  if (!group) return null;

  const nextSubItems = (group.subItems || []).filter(s => s.id !== subItemId);
  return upsertCoordinatorGroup({
    ...group,
    subItems: nextSubItems
  });
}

export async function setSubItemMonthStatus(
  groupId: string,
  subItemId: string,
  monthYM: string,
  patch: Partial<CoordinatorSubItemMonthStatus>
): Promise<CoordinatorGroup | null> {
  const group = await db.coordinator_groups.get(groupId);
  if (!group) return null;

  const nowIso = new Date().toISOString();
  const nextSubItems = (group.subItems || []).map(sub => {
    if (sub.id !== subItemId) return sub;
    const prev = getSubItemMonthState(sub, monthYM);
    const nextState: CoordinatorSubItemMonthStatus = {
      ...prev,
      ...patch,
      updatedAt: nowIso
    };
    return {
      ...sub,
      monthlyStatus: {
        ...(sub.monthlyStatus || {}),
        [monthYM]: nextState
      }
    };
  });

  const updated = await upsertCoordinatorGroup({ ...group, subItems: nextSubItems });
  await syncGroupStatusToRoster(groupId, monthYM);
  return updated;
}

/**
 * Connects an already-paid Transaction (zero duplicate creation!) to one or more
 * breakdown sub-items of a CoordinatorGroup for `monthYM`, and syncs the RosterItem.
 */
export async function connectTransactionToBreakdown(params: {
  groupId: string;
  monthYM: string;
  txId: string;
  subItemIds?: string[];
}): Promise<{ group: CoordinatorGroup | null; summary: GroupMonthSummary | null }> {
  const { groupId, monthYM, txId, subItemIds } = params;
  const group = await db.coordinator_groups.get(groupId);
  if (!group) return { group: null, summary: null };

  const targetIds =
    subItemIds && subItemIds.length > 0
      ? new Set(subItemIds)
      : new Set((group.subItems || []).map(s => s.id));

  const nowIso = new Date().toISOString();
  const nextSubItems = (group.subItems || []).map(sub => {
    if (!targetIds.has(sub.id)) return sub;
    const prev = getSubItemMonthState(sub, monthYM);
    return {
      ...sub,
      monthlyStatus: {
        ...(sub.monthlyStatus || {}),
        [monthYM]: {
          ...prev,
          status: 'PAID' as const,
          linkedTxId: txId,
          updatedAt: nowIso
        }
      }
    };
  });

  const updated = await upsertCoordinatorGroup({ ...group, subItems: nextSubItems });
  await syncGroupStatusToRoster(groupId, monthYM, txId);
  const summary = updated ? getGroupMonthSummary(updated, monthYM) : null;
  return { group: updated, summary };
}

/**
 * Syncs a CoordinatorGroup's monthly paid/pending totals and linkedTxIds
 * back onto its linked RosterItem without creating any duplicate transactions.
 */
export async function syncGroupStatusToRoster(
  groupId: string,
  monthYM: string,
  extraTxId?: string
): Promise<void> {
  const group = await db.coordinator_groups.get(groupId);
  if (!group) return;

  const rosterItem =
    (group.rosterItemId && (await db.roster_items.get(group.rosterItemId))) ||
    (await db.roster_items.where('coordinatorGroupId').equals(groupId).first());
  if (!rosterItem) return;

  const summary = getGroupMonthSummary(group, monthYM);
  const existingOverride = rosterItem.monthlyOverrides?.[monthYM];
  const mergedTxIds = Array.from(
    new Set([
      ...(existingOverride?.linkedTxIds || []),
      ...summary.linkedTxIds,
      ...(extraTxId ? [extraTxId] : [])
    ])
  );

  let nextStatus: 'PENDING' | 'COMPLETED' | 'PASSED' = 'PENDING';
  if (summary.paidCount > 0 && summary.pendingCount === 0) {
    nextStatus = 'COMPLETED';
  } else if (summary.passedCount > 0 && summary.paidCount === 0 && summary.pendingCount === 0) {
    nextStatus = 'PASSED';
  }

  await db.roster_items.update(rosterItem.id, {
    monthlyOverrides: {
      ...(rosterItem.monthlyOverrides || {}),
      [monthYM]: {
        status: nextStatus,
        amount: summary.paidTotal > 0 ? summary.paidTotal : summary.totalCommitted,
        linkedTxIds: mergedTxIds,
        note:
          summary.pendingCount > 0 && summary.paidCount > 0
            ? `Paid PKR ${summary.paidTotal.toLocaleString()} (${summary.paidCount} items) • Pending PKR ${summary.pendingTotal.toLocaleString()} (${summary.pendingCount} items)`
            : existingOverride?.note,
        updatedAt: new Date().toISOString()
      }
    }
  });
}

function txSearchText(tx: Transaction): string {
  return `${tx.merchantOrRecipient || ''} ${tx.description || ''} ${tx.rawSms || ''} ${tx.beneficiaryPhone || ''}`.toLowerCase();
}

function findMatchingDecTx(
  decTxs: Transaction[],
  amount: number,
  keywords: string[],
  tolerance = 0.01
): Transaction | undefined {
  const amountMatches = decTxs.filter(
    t => Math.abs(Number(t.amount || 0) - amount) <= tolerance
  );
  if (amountMatches.length === 0) return undefined;
  if (keywords.length > 0) {
    const kwMatch = amountMatches.find(t => {
      const text = txSearchText(t);
      return keywords.some(k => text.includes(k.toLowerCase()));
    });
    if (kwMatch) return kwMatch;
  }
  return amountMatches.length === 1 ? amountMatches[0] : undefined;
}

/**
 * Idempotent reconciliation for December 2026 (`2026-12`):
 * - Seeds/updates recipient account groups & student/school metadata from Dec 2026 submissions & challans.
 * - Matches ALREADY-PAID transactions in `db.transactions` (never creating duplicate transactions).
 * - Marks paid vs pending breakdowns (e.g. Qalab Ali 37,550 Paid + Raees Hassan 2,100 Pending).
 */
export async function reconcileDec2026Submissions(force = false): Promise<{
  linkedTransactionsCount: number;
  groupsUpdated: number;
  rosterUpdated: number;
}> {
  if (!force) {
    const done = await db.app_settings.get(CONNECT_DEC_2026_SUBMISSIONS_V1_KEY);
    if (done) {
      return { linkedTransactionsCount: 0, groupsUpdated: 0, rosterUpdated: 0 };
    }
  }

  const monthYM = '2026-12';
  const nowIso = new Date().toISOString();
  const allTxs = await db.transactions.toArray();
  const decTxs = allTxs.filter(t => (t.date || '').startsWith(monthYM));

  let linkedTransactionsCount = 0;
  let groupsUpdated = 0;
  let rosterUpdated = 0;

  // Match existing Dec 2026 transactions (never creates new txs)
  const txShaukat = findMatchingDecTx(decTxs, 3500, ['shaukat', 'shokat', '03118816993', 'bahl2612070207174033859348633']);
  const txAlHakeem = findMatchingDecTx(decTxs, 16900, ['hakeem', 'hmbl', 'bahl2612070149089751523003538']);
  const txAgaAli = findMatchingDecTx(decTxs, 12000, ['0601', 'aga ali', 'hasnain', 'noorain', 'noorani']);
  const txQalab = findMatchingDecTx(decTxs, 37550, ['qalab', 'qalbe', '03165777490', 'bahl2612070203010099186056109']);
  const txMuhSaeed = findMatchingDecTx(decTxs, 7300, ['saeed', '03105599042', 'erum', 'shahnawar']);
  const txLutf = findMatchingDecTx(decTxs, 9000, ['6501', 'lutf', 'latif']);
  const txAsadSaima = findMatchingDecTx(decTxs, 9000, ['asad naeem', 'saima', 'naim', 'bahl2612061806390181071257273']);
  const txMsMobiles = findMatchingDecTx(decTxs, 7500, ['m.s mobile', 'ms mobile', 'bafl', 'bahl2612070145432167234876467']);
  const txMadressa = findMatchingDecTx(decTxs, 30000, ['0013', 'madressa', 'qaim', 'muhammadi']);
  const txQuran = findMatchingDecTx(decTxs, 7000, ['7801', 'quran', 'mehreen']);
  const txWife = findMatchingDecTx(decTxs, 500, ['wife', '500']);

  const matchedIds = [
    txShaukat,
    txAlHakeem,
    txAgaAli,
    txQalab,
    txMuhSaeed,
    txLutf,
    txAsadSaima,
    txMsMobiles,
    txMadressa,
    txQuran,
    txWife
  ].filter((t): t is Transaction => Boolean(t));
  linkedTransactionsCount = new Set(matchedIds.map(t => t.id)).size;

  const paidStatus = (amount: number, tx?: Transaction, periodLabel?: string, note?: string): Record<string, CoordinatorSubItemMonthStatus> => ({
    [monthYM]: {
      status: tx ? 'PAID' : 'PAID', // Explicitly paid in Dec 2026 per user's bank receipts
      amount,
      linkedTxId: tx?.id,
      periodLabel,
      note,
      updatedAt: nowIso
    }
  });

  const pendingStatus = (amount: number, periodLabel?: string, note?: string): Record<string, CoordinatorSubItemMonthStatus> => ({
    [monthYM]: {
      status: 'PENDING',
      amount,
      periodLabel,
      note,
      updatedAt: nowIso
    }
  });

  // 1. Shaukat Hussain / Shokat Ali (PKR 3,500 Paid)
  const existingShokat = await db.coordinator_groups.get('coord-shokat-ali');
  await upsertCoordinatorGroup({
    id: 'coord-shokat-ali',
    coordinatorName: 'Shaukat Hussain (Shokat Ali)',
    phone: '03118816993',
    defaultAccountId: 'al-habib-pkr',
    paymentChannel: 'EasyPaisa via Al Habib Raast',
    bankOrWalletName: 'EasyPaisa',
    accountNumberOrIban: '03118816993',
    rosterItemId: 'roster-coord-shokat-ali',
    totalMonthlyCommitment: 3500,
    notes: 'Lubna & Aiza Shokat Ali school education (Account Transfer via Al Habib Raast 03118816993)',
    subItems: [
      {
        id: 'sa-aiza',
        studentName: 'Aiza Shokat Ali',
        fatherName: 'Shokat Ali / Shaukat Hussain',
        className: 'ECE',
        defaultAmount: 1500,
        subCategory: 'School Fees',
        monthlyStatus: {
          ...(existingShokat?.subItems.find(s => s.id === 'sa-aiza')?.monthlyStatus || {}),
          ...paidStatus(1500, txShaukat, 'Dec 2026', 'Class: ECE')
        }
      },
      {
        id: 'sa-lubna',
        studentName: 'Lubna Shokat Hussain',
        fatherName: 'Shokat Ali / Shaukat Hussain',
        className: '1st',
        defaultAmount: 2000,
        subCategory: 'School Fees',
        monthlyStatus: {
          ...(existingShokat?.subItems.find(s => s.id === 'sa-lubna')?.monthlyStatus || {}),
          ...paidStatus(2000, txShaukat, 'Dec 2026', 'Class: 1st')
        }
      }
    ]
  });
  await syncGroupStatusToRoster('coord-shokat-ali', monthYM, txShaukat?.id);
  groupsUpdated++;

  // 2. Al Hakeem Traders HMBL (PKR 16,900 Paid)
  const existingAlHakeem = await db.coordinator_groups.get('coord-al-hakeem-traders');
  await upsertCoordinatorGroup({
    id: 'coord-al-hakeem-traders',
    coordinatorName: 'Al Hakeem Traders (Maulana Rajab Bhai)',
    phone: '',
    defaultAccountId: 'al-habib-pkr',
    paymentChannel: 'HMBL via BAHL Raast',
    bankOrWalletName: 'HMBL',
    accountNumberOrIban: 'AL HAKEEM TRADERS HMBL',
    rosterItemId: 'roster-coord-al-hakeem',
    totalMonthlyCommitment: 16900,
    notes: 'Maulana Rajab Bhai monthly stipend + Mehdi Hassan tuition fees',
    subItems: [
      {
        id: 'ah-mehdi-hassan',
        studentName: 'Mehdi Hassan',
        fatherName: 'Ghulam Hassan',
        defaultAmount: 6900,
        subCategory: 'School Fees',
        notes: 'Sep - Nov fees covered in Dec 2026 transfer',
        monthlyStatus: {
          ...(existingAlHakeem?.subItems.find(s => s.id === 'ah-mehdi-hassan')?.monthlyStatus || {}),
          ...paidStatus(6900, txAlHakeem, 'Sep - Nov', '3 months combined')
        }
      },
      {
        id: 'ah-maulana',
        studentName: 'Maulana (Rajab Bhai)',
        defaultAmount: 10000,
        subCategory: "Maulana's",
        notes: 'Monthly Clergy Stipend',
        monthlyStatus: {
          ...(existingAlHakeem?.subItems.find(s => s.id === 'ah-maulana')?.monthlyStatus || {}),
          ...paidStatus(10000, txAlHakeem, 'Dec 2026')
        }
      }
    ]
  });
  if (!(await db.roster_items.get('roster-coord-al-hakeem'))) {
    await db.roster_items.put({
      id: 'roster-coord-al-hakeem',
      name: 'Al Hakeem Traders HMBL (Maulana + Mehdi Hassan)',
      category: 'Donation & Welfare',
      subCategory: 'Student Sponsorship Roster',
      defaultAmount: 16900,
      currency: 'PKR',
      sourceAccountId: 'al-habib-pkr',
      defaultDay: 7,
      isActive: true,
      reminderType: 'SADAQAH_ROSTER',
      coordinatorGroupId: 'coord-al-hakeem-traders',
      isVariableAmount: true,
      merchantKeywords: ['al hakeem', 'hakeem traders', 'hmbl'],
      notes: 'Maulana (10,000) + Mehdi Hassan s/o Ghulam Hassan'
    });
    rosterUpdated++;
  }
  await syncGroupStatusToRoster('coord-al-hakeem-traders', monthYM, txAlHakeem?.id);
  groupsUpdated++;

  // 3. Sharafar Hussain EasyPaisa (PKR 3,750 Pending)
  const existingSharafar = await db.coordinator_groups.get('coord-sharafar-hussain');
  await upsertCoordinatorGroup({
    id: 'coord-sharafar-hussain',
    coordinatorName: 'Sharafar Hussain',
    phone: '03165576542',
    defaultAccountId: 'easypaisa-pkr',
    paymentChannel: 'EasyPaisa',
    bankOrWalletName: 'EasyPaisa',
    accountNumberOrIban: '03165576542',
    rosterItemId: 'roster-sharafar-hussain',
    totalMonthlyCommitment: 3750,
    notes: 'Maulana Sharafat Hussain / Sanawar Abbas s/o Sharafar Hussain',
    subItems: [
      {
        id: 'sh-sanawar',
        studentName: 'Sanawar Abbas',
        fatherName: 'Sharafar Hussain',
        defaultAmount: 3750,
        subCategory: 'School Fees',
        phone: '03165576542',
        monthlyStatus: {
          ...(existingSharafar?.subItems.find(s => s.id === 'sh-sanawar')?.monthlyStatus || {}),
          ...pendingStatus(3750, 'Dec 2026', 'Pending submission to EasyPaisa 03165576542')
        }
      }
    ]
  });
  await db.roster_items.update('roster-sharafar-hussain', {
    coordinatorGroupId: 'coord-sharafar-hussain',
    beneficiaryPhone: '03165576542',
    merchantKeywords: ['sharafar', 'sanawar', '03165576542']
  });
  await syncGroupStatusToRoster('coord-sharafar-hussain', monthYM);
  groupsUpdated++;

  // 5. Maulana Qalbe Ali (PKR 37,550 Paid + Raees Hassan 2,100 Pending)
  const existingQalab = await db.coordinator_groups.get('coord-qalbe-ali');
  const uswaNote = 'Uswa Public School & College Nagar Khas • Online Pay: Nayapay/Sadapay 0315-1200027';
  await upsertCoordinatorGroup({
    id: 'coord-qalbe-ali',
    coordinatorName: 'Qalab Ali (Maulana Qalbe Ali)',
    phone: '03165777490',
    defaultAccountId: 'al-habib-pkr',
    paymentChannel: 'EasyPaisa via BAHL Raast',
    bankOrWalletName: 'EasyPaisa',
    accountNumberOrIban: '03165777490',
    rosterItemId: 'roster-coord-qalbe-ali',
    totalMonthlyCommitment: 39650,
    notes: 'Dec 2026: PKR 37,550 paid (10 items); Raees Hassan PKR 2,100 still pending',
    subItems: [
      {
        id: 'qa-hussain-mehdi',
        studentName: 'Hassan Mehdi',
        defaultAmount: 2700,
        subCategory: 'School Fees',
        monthlyStatus: {
          ...(existingQalab?.subItems.find(s => s.id === 'qa-hussain-mehdi')?.monthlyStatus || {}),
          ...paidStatus(2700, txQalab, 'Dec 2026')
        }
      },
      {
        id: 'qa-shaneela',
        studentName: 'Shahnila (Shaneela)',
        fatherName: 'Gulzar Hussain',
        schoolName: 'Uswa Public School & College Nagar Khas',
        className: '11TH (Pre-Medical)',
        rollOrGrNo: '12',
        onlinePayAccount: 'Nayapay & Sadapay 0315-1200027',
        dueDate: '2nd of month (Rs. 200 late fee after due date)',
        defaultAmount: 4500,
        subCategory: 'School Fees',
        notes: uswaNote,
        monthlyStatus: {
          ...(existingQalab?.subItems.find(s => s.id === 'qa-shaneela')?.monthlyStatus || {}),
          ...paidStatus(4500, txQalab, 'Dec 2026', 'Roll No 12 • Class 11TH Pre-Medical')
        }
      },
      {
        id: 'qa-bais-ali',
        studentName: 'Bais Ali',
        defaultAmount: 2700,
        subCategory: 'School Fees',
        monthlyStatus: {
          ...(existingQalab?.subItems.find(s => s.id === 'qa-bais-ali')?.monthlyStatus || {}),
          ...paidStatus(2700, txQalab, 'Dec 2026')
        }
      },
      {
        id: 'qa-saiqa',
        studentName: 'Sanaullah Jahangir / Saiqa (Saddiqa Jahangir)',
        fatherName: 'Jahangir',
        defaultAmount: 4500,
        subCategory: 'School Fees',
        monthlyStatus: {
          ...(existingQalab?.subItems.find(s => s.id === 'qa-saiqa')?.monthlyStatus || {}),
          ...paidStatus(4500, txQalab, 'Dec 2026')
        }
      },
      {
        id: 'qa-sakina',
        studentName: 'Sakina',
        fatherName: 'Mr Taqi',
        defaultAmount: 1700,
        subCategory: 'School Fees',
        monthlyStatus: {
          ...(existingQalab?.subItems.find(s => s.id === 'qa-sakina')?.monthlyStatus || {}),
          ...paidStatus(1700, txQalab, 'Dec 2026')
        }
      },
      {
        id: 'qa-shoaib',
        studentName: 'Muhammad Shoaib',
        fatherName: 'Ali Madad',
        defaultAmount: 2800,
        subCategory: 'School Fees',
        monthlyStatus: {
          ...(existingQalab?.subItems.find(s => s.id === 'qa-shoaib')?.monthlyStatus || {}),
          ...paidStatus(2800, txQalab, 'Dec 2026')
        }
      },
      {
        id: 'qa-kumail',
        studentName: 'Kumail Abbas',
        fatherName: 'Rustam Ali',
        schoolName: 'Uswa Public School & College Nagar Khas',
        className: '5TH',
        rollOrGrNo: '5',
        onlinePayAccount: 'Nayapay & Sadapay 0315-1200027',
        dueDate: '2nd of month (Rs. 200 late fee after due date)',
        defaultAmount: 2850,
        subCategory: 'School Fees',
        notes: uswaNote,
        monthlyStatus: {
          ...(existingQalab?.subItems.find(s => s.id === 'qa-kumail')?.monthlyStatus || {}),
          ...paidStatus(2850, txQalab, 'Dec 2026', 'Roll No 5 • Class 5TH')
        }
      },
      {
        id: 'qa-amir-hussain',
        studentName: 'Amir Hussain',
        fatherName: 'Nasir Hussain',
        schoolName: 'Uswa Public School & College Nagar Khas',
        className: '7TH',
        rollOrGrNo: '12',
        onlinePayAccount: 'Nayapay & Sadapay 0315-1200027',
        dueDate: '2nd of month (Rs. 200 late fee after due date)',
        defaultAmount: 2950,
        subCategory: 'School Fees',
        notes: uswaNote,
        monthlyStatus: {
          ...(existingQalab?.subItems.find(s => s.id === 'qa-amir-hussain')?.monthlyStatus || {}),
          ...paidStatus(2950, txQalab, 'Dec 2026', 'Roll No 12 • Class 7TH')
        }
      },
      {
        id: 'qa-sanullah',
        studentName: 'Sanaullah',
        fatherName: 'Asghar Ali',
        schoolName: 'Uswa Public School & College Nagar Khas',
        className: '4TH',
        rollOrGrNo: '3',
        onlinePayAccount: 'Nayapay & Sadapay 0315-1200027',
        dueDate: '2nd of month (Rs. 200 late fee after due date)',
        defaultAmount: 2850,
        subCategory: 'School Fees',
        notes: uswaNote,
        monthlyStatus: {
          ...(existingQalab?.subItems.find(s => s.id === 'qa-sanullah')?.monthlyStatus || {}),
          ...paidStatus(2850, txQalab, 'Dec 2026', 'Roll No 3 • Class 4TH')
        }
      },
      {
        id: 'qa-maulana',
        studentName: "Maulana's",
        defaultAmount: 10000,
        subCategory: "Maulana's",
        notes: 'Clergy Monthly Stipend',
        monthlyStatus: {
          ...(existingQalab?.subItems.find(s => s.id === 'qa-maulana')?.monthlyStatus || {}),
          ...paidStatus(10000, txQalab, 'Dec 2026')
        }
      },
      {
        id: 'qa-raees',
        studentName: 'Raees Hassan',
        fatherName: 'Sarfaraz Ali',
        defaultAmount: 2100,
        subCategory: 'School Fees',
        notes: 'Still pending for Dec 2026',
        monthlyStatus: {
          ...(existingQalab?.subItems.find(s => s.id === 'qa-raees')?.monthlyStatus || {}),
          ...pendingStatus(2100, 'Dec 2026', 'Still pending for Dec 2026')
        }
      }
    ]
  });
  await syncGroupStatusToRoster('coord-qalbe-ali', monthYM, txQalab?.id);
  groupsUpdated++;

  // 6. Muhammad Saeed / Muhammad Syed (PKR 7,300 Paid in Dec 2026)
  const existingMuhSaeed = await db.coordinator_groups.get('coord-muhammad-syed');
  const saeedStatusFn = (amt: number) =>
    paidStatus(amt, txMuhSaeed, 'Dec 2026', 'Submitted via EasyPaisa 03105599042');
  await upsertCoordinatorGroup({
    id: 'coord-muhammad-syed',
    coordinatorName: 'Muhammad Saeed (Muhammad Syed)',
    phone: '03105599042',
    whatsappNumber: existingMuhSaeed?.whatsappNumber,
    defaultAccountId: 'easypaisa-pkr',
    paymentChannel: 'EasyPaisa / JazzCash',
    bankOrWalletName: 'EasyPaisa',
    accountNumberOrIban: '03105599042',
    rosterItemId: 'roster-coord-muhammad-syed',
    totalMonthlyCommitment: 7300,
    notes: 'Muhammad Ali family tuition fees (Dec 2026 total 7,300)',
    subItems: [
      {
        id: 'ms-erum',
        studentName: 'Erum Zehra',
        fatherName: 'Mohammad Ali',
        defaultAmount: 4500,
        subCategory: 'School Fees',
        monthlyStatus: {
          ...(existingMuhSaeed?.subItems.find(s => s.id === 'ms-erum')?.monthlyStatus || {}),
          ...saeedStatusFn(4500)
        }
      },
      {
        id: 'ms-ali-shinawar',
        studentName: 'Ali Shahnawar (Ali Shinawar)',
        fatherName: 'Muhammad Ali',
        defaultAmount: 2800,
        subCategory: 'School Fees',
        monthlyStatus: {
          ...(existingMuhSaeed?.subItems.find(s => s.id === 'ms-ali-shinawar')?.monthlyStatus || {}),
          ...saeedStatusFn(2800)
        }
      }
    ]
  });
  await syncGroupStatusToRoster('coord-muhammad-syed', monthYM, txMuhSaeed?.id);
  groupsUpdated++;

  // 9. Muhammad Javaid - Al Habib (Syed Baharuddin children, PENDING)
  const existingJavaid = await db.coordinator_groups.get('coord-taha-uddin');
  await upsertCoordinatorGroup({
    id: 'coord-taha-uddin',
    coordinatorName: 'Muhammad Javaid - Al Habib (Syed Baharuddin)',
    phone: '03180802871',
    defaultAccountId: 'al-habib-pkr',
    paymentChannel: 'Al Habib',
    bankOrWalletName: 'Al Habib',
    accountNumberOrIban: 'Muhammad Javaid - Al Habib',
    rosterItemId: 'roster-coord-taha-uddin',
    totalMonthlyCommitment: 10250,
    notes: 'Syed Baharuddin children (Pending submission)',
    subItems: [
      {
        id: 'tu-ali-waris',
        studentName: 'Ali Waris',
        fatherName: 'Syed Baharuddin',
        schoolName: 'Uswa Public School & College Nagar Khas',
        className: '9th (Computer Science)',
        rollOrGrNo: '18',
        onlinePayAccount: 'Nayapay & Sadapay 0315-1200027',
        dueDate: '2nd of month (3,950 after due date w/ Rs. 200 late fee)',
        defaultAmount: 3750,
        subCategory: 'School Fees',
        notes: 'Challan shows 3,750 base / 3,950 after due date',
        monthlyStatus: {
          ...(existingJavaid?.subItems.find(s => s.id === 'tu-ali-waris')?.monthlyStatus || {}),
          ...pendingStatus(3750, 'Dec 2026', 'Pending • Roll No 18, Class 9th CS')
        }
      },
      {
        id: 'tu-zain',
        studentName: 'Syed Zain',
        fatherName: 'Syed Baharuddin',
        schoolName: 'Fatimiyah Education Network / Fatimiyah College',
        className: 'XI Computer Science CS-5',
        rollOrGrNo: 'GR 0009496',
        challanNo: '0000684665',
        invoiceId: '10033304850000949630',
        onlinePayAccount: 'Blinq / 1Bill Invoice ID: 10033304850000949630',
        dueDate: '17-Dec-26',
        defaultAmount: 6500,
        subCategory: 'School Fees',
        notes: 'Tuition 10,500 - Advance Paid 4,000 = 6,500 (6,550 after due date)',
        monthlyStatus: {
          ...(existingJavaid?.subItems.find(s => s.id === 'tu-zain')?.monthlyStatus || {}),
          ...pendingStatus(6500, 'Dec 2026', 'Pending • Challan 0000684665 • Due 17-Dec-26')
        }
      }
    ]
  });
  await syncGroupStatusToRoster('coord-taha-uddin', monthYM);
  groupsUpdated++;

  // 10. M.S Mobiles BAFL / Hidayat Ali daughters (PKR 7,500 Paid)
  const existingZaibun = await db.coordinator_groups.get('coord-zaibun-nisa');
  await upsertCoordinatorGroup({
    id: 'coord-zaibun-nisa',
    coordinatorName: 'M.S Mobiles BAFL (Hidayat Ali)',
    phone: '03185262577',
    defaultAccountId: 'al-habib-pkr',
    paymentChannel: 'BAFL via BAHL Raast (M.S. Mobile)',
    bankOrWalletName: 'BAFL',
    accountNumberOrIban: 'M.S MOBILES BAFL (03541009129839)',
    rosterItemId: 'roster-coord-zaibun-nisa',
    totalMonthlyCommitment: 7450,
    notes: 'Hidayat Ali daughters December 2026 fees (7,500 PKR transferred)',
    subItems: [
      {
        id: 'zn-azra',
        studentName: 'Azra Batool',
        fatherName: 'Hidayat Ali',
        defaultAmount: 2850,
        subCategory: 'School Fees',
        monthlyStatus: {
          ...(existingZaibun?.subItems.find(s => s.id === 'zn-azra')?.monthlyStatus || {}),
          ...paidStatus(2850, txMsMobiles, 'Dec 2026')
        }
      },
      {
        id: 'zn-seema',
        studentName: 'Seema Batool',
        fatherName: 'Hidayat Ali',
        defaultAmount: 3600,
        subCategory: 'School Fees',
        monthlyStatus: {
          ...(existingZaibun?.subItems.find(s => s.id === 'zn-seema')?.monthlyStatus || {}),
          ...paidStatus(3600, txMsMobiles, 'Dec 2026')
        }
      },
      {
        id: 'zn-zehra',
        studentName: 'Zehra Batool',
        fatherName: 'Hidayat Ali',
        defaultAmount: 1000,
        subCategory: 'School Fees',
        monthlyStatus: {
          ...(existingZaibun?.subItems.find(s => s.id === 'zn-zehra')?.monthlyStatus || {}),
          ...paidStatus(1000, txMsMobiles, 'Dec 2026')
        }
      }
    ]
  });
  await syncGroupStatusToRoster('coord-zaibun-nisa', monthYM, txMsMobiles?.id);
  groupsUpdated++;

  // Direct single-transfer RosterItems for Dec 2026 (4, 7, 8, 10b, 11, 12)
  const linkDirectRosterMonth = async (
    rosterId: string,
    amount: number,
    tx: Transaction | undefined,
    status: 'COMPLETED' | 'PENDING',
    note: string
  ) => {
    const item = await db.roster_items.get(rosterId);
    if (!item) return;
    const prev = item.monthlyOverrides?.[monthYM];
    const linkedTxIds = Array.from(
      new Set([...(prev?.linkedTxIds || []), ...(tx ? [tx.id] : [])])
    );
    await db.roster_items.update(rosterId, {
      monthlyOverrides: {
        ...(item.monthlyOverrides || {}),
        [monthYM]: {
          status,
          amount,
          linkedTxIds,
          note,
          updatedAt: nowIso
        }
      }
    });
    rosterUpdated++;
  };

  await linkDirectRosterMonth(
    'roster-aga-ali-hasanain',
    12000,
    txAgaAli,
    'COMPLETED',
    'EFT from BAHL *3013 to *0601 (Dec 7, 2026)'
  );
  await linkDirectRosterMonth(
    'roster-maulana-lutf',
    9000,
    txLutf,
    'COMPLETED',
    'EFT from BAHL *3013 to *6501 • Account Name: Latif (Dec 7, 2026)'
  );
  await linkDirectRosterMonth(
    'roster-saima-naim',
    9000,
    txAsadSaima,
    'COMPLETED',
    'Raast to ASAD NAEEM & OR SAIMA BATOOL HMBL (Dec 6, 2026)'
  );
  await linkDirectRosterMonth(
    'roster-muhammadi-welfare',
    30000,
    txMadressa,
    'COMPLETED',
    'Madressa Qaim • EFT from BAHL *3013 to *0013 (Dec 7, 2026)'
  );
  await linkDirectRosterMonth(
    'roster-mehreen-quran',
    7000,
    txQuran,
    'COMPLETED',
    'Quran Teacher • EFT from BAHL *3013 to *7801 (Dec 7, 2026)'
  );
  await linkDirectRosterMonth(
    'roster-wife-monthly',
    500,
    txWife,
    'COMPLETED',
    'Dec 2026: 500 AED (AED only)'
  );

  await db.app_settings.put({ key: CONNECT_DEC_2026_SUBMISSIONS_V1_KEY, value: nowIso });
  await reorganizeRosterCategoriesV1();
  return { linkedTransactionsCount, groupsUpdated, rosterUpdated };
}

export const REORG_ROSTER_CATEGORIES_V1_KEY = 'reorg_roster_categories_v1';

export function buildWhatsAppBreakdownUrl(group: CoordinatorGroup, monthYM: string): string | null {
  const raw = (group.whatsappNumber || group.phone || '').replace(/[^\d]/g, '');
  if (!raw) return null;
  const intl = raw.startsWith('0') ? `92${raw.slice(1)}` : raw;
  const summary = getGroupMonthSummary(group, monthYM);
  const lines = (group.subItems || []).map((s, idx) => {
    const st = getSubItemMonthState(s, monthYM);
    return `${idx + 1}. ${s.studentName} — PKR ${(st.amount ?? s.defaultAmount).toLocaleString()} [${st.status}]`;
  });
  const msg = [
    `Salam ${group.coordinatorName},`,
    `Monthly Fee Breakdown (${monthYM}):`,
    ...lines,
    `Total: PKR ${summary.totalCommitted.toLocaleString()} (Paid: ${summary.paidTotal.toLocaleString()}, Pending: ${summary.pendingTotal.toLocaleString()})`
  ].join('\n');
  return `https://wa.me/${intl}?text=${encodeURIComponent(msg)}`;
}

export async function reorganizeRosterCategoriesV1(): Promise<number> {
  const done = await db.app_settings.get(REORG_ROSTER_CATEGORIES_V1_KEY);
  if (done) return 0;

  const items = await db.roster_items.toArray();
  let updated = 0;

  for (const item of items) {
    const nameL = (item.name || '').toLowerCase();
    const subL = (item.subCategory || '').toLowerCase();
    const catL = (item.category || '').toLowerCase();

    let nextCategory: string | null = null;
    if (
      item.coordinatorGroupId ||
      subL.includes('school') ||
      subL.includes('student') ||
      subL.includes('education support') ||
      nameL.includes('hussain abbas') ||
      nameL.includes('sharafar') ||
      nameL.includes('muhammad hani')
    ) {
      nextCategory = 'Donation Fees';
    } else if (
      catL === 'wife' ||
      catL === 'rohia' ||
      catL === 'children' ||
      catL === 'jhone' ||
      nameL.includes('wife') ||
      nameL.includes('rohia') ||
      nameL.includes('mehreen') ||
      nameL.includes('kemati')
    ) {
      nextCategory = 'Family';
    }

    if (nextCategory && item.category !== nextCategory) {
      await db.roster_items.update(item.id, { category: nextCategory });
      updated++;
    }
  }

  // Ensure custom_categories_v1 also includes Donation Fees & Family
  const catSetting = await db.app_settings.get('custom_categories_v1');
  if (catSetting?.value && typeof catSetting.value === 'object') {
    const val = catSetting.value as { expenseCategories?: string[] };
    if (Array.isArray(val.expenseCategories)) {
      const merged = Array.from(new Set([...val.expenseCategories, 'Donation Fees', 'Family']));
      await db.app_settings.put({
        key: 'custom_categories_v1',
        value: { ...val, expenseCategories: merged }
      });
    }
  }

  await db.app_settings.put({ key: REORG_ROSTER_CATEGORIES_V1_KEY, value: new Date().toISOString() });
  return updated;
}
