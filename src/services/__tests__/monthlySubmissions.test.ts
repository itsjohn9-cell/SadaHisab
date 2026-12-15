import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../db/db';
import { DEFAULT_COORDINATOR_GROUPS, DEFAULT_ROSTER_ITEMS } from '../../db/defaultData';
import { addNewRosterItem, deleteRosterItem } from '../rosterEngine';
import { buildMonthlyRosterReport, resolveRosterMonthState } from '../rosterMatcher';
import {
  addOrUpdateSubItem,
  connectTransactionToBreakdown,
  deleteCoordinatorGroup,
  deleteSubItem,
  getGroupMonthSummary,
  reconcileDec2026Submissions,
  reorganizeRosterCategoriesV1,
  setSubItemMonthStatus,
  upsertCoordinatorGroup
} from '../monthlySubmissions';

describe('Monthly Submissions & Recipient Account Breakdowns', () => {
  beforeEach(async () => {
    await db.transactions.clear();
    await db.coordinator_groups.clear();
    await db.roster_items.clear();
    await db.app_settings.clear();

    await db.coordinator_groups.bulkPut(DEFAULT_COORDINATOR_GROUPS);
    await db.roster_items.bulkPut(DEFAULT_ROSTER_ITEMS);
  });

  it('links existing Dec 2026 paid transactions without creating duplicates and preserves pending items', async () => {
    const existingPaidTxs = [
      {
        id: 'tx-shaukat-dec',
        date: '2026-12-07',
        type: 'EXPENSE' as const,
        amount: 3500,
        currency: 'PKR' as const,
        convertedAmountPKR: 3500,
        fxRateUsed: 1,
        category: 'Donation & Welfare',
        subCategory: 'School Fees',
        merchantOrRecipient: 'SHAUKAT HUSSAIN EasyPaisa',
        sourceAccountId: 'al-habib-pkr',
        description: 'Raast Tx ID BAHL2612070207174033859348633',
        status: 'CONFIRMED' as const
      },
      {
        id: 'tx-alhakeem-dec',
        date: '2026-12-07',
        type: 'EXPENSE' as const,
        amount: 16900,
        currency: 'PKR' as const,
        convertedAmountPKR: 16900,
        fxRateUsed: 1,
        category: 'Donation & Welfare',
        subCategory: 'School Fees',
        merchantOrRecipient: 'AL HAKEEM TRADERS HMBL',
        sourceAccountId: 'al-habib-pkr',
        description: 'Raast Tx ID BAHL2612070149089751523003538',
        status: 'CONFIRMED' as const
      },
      {
        id: 'tx-qalab-dec',
        date: '2026-12-07',
        type: 'EXPENSE' as const,
        amount: 37550,
        currency: 'PKR' as const,
        convertedAmountPKR: 37550,
        fxRateUsed: 1,
        category: 'Donation & Welfare',
        subCategory: 'School Fees',
        merchantOrRecipient: 'Qalab Ali EasyPaisa',
        sourceAccountId: 'al-habib-pkr',
        description: 'Raast Tx ID BAHL2612070203010099186056109',
        status: 'CONFIRMED' as const
      },
      {
        id: 'tx-msmobiles-dec',
        date: '2026-12-07',
        type: 'EXPENSE' as const,
        amount: 7500,
        currency: 'PKR' as const,
        convertedAmountPKR: 7500,
        fxRateUsed: 1,
        category: 'Donation & Welfare',
        subCategory: 'School Fees',
        merchantOrRecipient: 'M.S MOBILES BAFL',
        sourceAccountId: 'al-habib-pkr',
        description: 'Raast Tx ID BAHL2612070145432167234876467',
        status: 'CONFIRMED' as const
      },
      {
        id: 'tx-aga-ali-dec',
        date: '2026-12-07',
        type: 'EXPENSE' as const,
        amount: 12000,
        currency: 'PKR' as const,
        convertedAmountPKR: 12000,
        fxRateUsed: 1,
        category: 'Donation & Welfare',
        subCategory: 'Donation',
        merchantOrRecipient: 'EFT *0601',
        sourceAccountId: 'al-habib-pkr',
        description: 'Donation to Aga Ali Hasnain Noorain',
        status: 'CONFIRMED' as const
      }
    ];
    await db.transactions.bulkPut(existingPaidTxs);

    const result = await reconcileDec2026Submissions(true);
    expect(result.linkedTransactionsCount).toBe(5);
    // Must NEVER create duplicate transactions
    expect(await db.transactions.count()).toBe(5);

    // Qalab Ali: 37,550 Paid (10 items) + 2,100 Pending (Raees Hassan)
    const qalab = await db.coordinator_groups.get('coord-qalbe-ali');
    expect(qalab).toBeTruthy();
    const qalabSummary = getGroupMonthSummary(qalab!, '2026-12');
    expect(qalabSummary.paidTotal).toBe(37550);
    expect(qalabSummary.paidCount).toBe(10);
    expect(qalabSummary.pendingTotal).toBe(2100);
    expect(qalabSummary.pendingCount).toBe(1);
    expect(qalabSummary.linkedTxIds).toContain('tx-qalab-dec');

    // School challan metadata preserved
    const shahnila = qalab!.subItems.find(s => s.id === 'qa-shaneela');
    expect(shahnila?.schoolName).toBe('Uswa Public School & College Nagar Khas');
    expect(shahnila?.onlinePayAccount).toContain('0315-1200027');

    // Muhammad Javaid (Syed Baharuddin): pending with Fatimiyah + Uswa metadata
    const javaid = await db.coordinator_groups.get('coord-taha-uddin');
    const zain = javaid!.subItems.find(s => s.id === 'tu-zain');
    expect(zain?.schoolName).toBe('Fatimiyah Education Network / Fatimiyah College');
    expect(zain?.invoiceId).toBe('10033304850000949630');
    const javaidSummary = getGroupMonthSummary(javaid!, '2026-12');
    expect(javaidSummary.pendingTotal).toBe(10250);
    expect(javaidSummary.paidTotal).toBe(0);

    // Roster item linkedTxIds synced cleanly
    const qalabRoster = await db.roster_items.get('roster-coord-qalbe-ali');
    expect(qalabRoster?.monthlyOverrides?.['2026-12']?.linkedTxIds).toContain('tx-qalab-dec');
    expect(qalabRoster?.monthlyOverrides?.['2026-12']?.status).toBe('PENDING');
  });

  it('supports full CRUD on recipient accounts and connects an existing paid tx to selected breakdowns', async () => {
    await upsertCoordinatorGroup({
      id: 'coord-custom',
      coordinatorName: 'Custom Coordinator',
      phone: '03001234567',
      defaultAccountId: 'al-habib-pkr',
      paymentChannel: 'EasyPaisa',
      totalMonthlyCommitment: 0,
      subItems: []
    });

    await addOrUpdateSubItem('coord-custom', {
      id: 'sub-1',
      studentName: 'Student One',
      defaultAmount: 3000,
      subCategory: 'School Fees'
    });
    await addOrUpdateSubItem('coord-custom', {
      id: 'sub-2',
      studentName: 'Student Two',
      defaultAmount: 2000,
      subCategory: 'School Fees'
    });

    await db.transactions.put({
      id: 'tx-custom-paid',
      date: '2026-12-10',
      type: 'EXPENSE',
      amount: 3000,
      currency: 'PKR',
      convertedAmountPKR: 3000,
      fxRateUsed: 1,
      category: 'Donation & Welfare',
      subCategory: 'School Fees',
      merchantOrRecipient: 'Custom Coordinator',
      sourceAccountId: 'al-habib-pkr',
      description: 'Paid Student One only',
      status: 'CONFIRMED'
    });

    const { summary } = await connectTransactionToBreakdown({
      groupId: 'coord-custom',
      monthYM: '2026-12',
      txId: 'tx-custom-paid',
      subItemIds: ['sub-1']
    });
    expect(summary?.paidTotal).toBe(3000);
    expect(summary?.pendingTotal).toBe(2000);

    await deleteSubItem('coord-custom', 'sub-2');
    const afterSubDel = await db.coordinator_groups.get('coord-custom');
    expect(afterSubDel?.totalMonthlyCommitment).toBe(3000);

    await deleteCoordinatorGroup('coord-custom');
    expect(await db.coordinator_groups.get('coord-custom')).toBeUndefined();
    // Paid transaction in ledger remains intact after group deletion
    expect(await db.transactions.get('tx-custom-paid')).toBeTruthy();
  });

  it('handles edge cases: idempotent tx linking, partial-to-complete transition, and future roster lifecycle', async () => {
    // 1. Add a future monthly roster item directly (e.g. for Jan 2027+)
    const created = await addNewRosterItem({
      name: 'New Future Scholarship Account',
      category: 'Donation & Welfare',
      defaultAmount: 9500,
      currency: 'PKR',
      sourceAccountId: 'al-habib-pkr',
      defaultDay: 5,
      beneficiaryPhone: '03009876543',
      whatsappNumber: '+92 300 9876543',
      isActive: true,
      isBillReminder: true,
      isVariableAmount: true,
      merchantKeywords: ['future scholarship', '03009876543']
    });
    expect(created.whatsappNumber).toBe('+92 300 9876543');

    // 2. Attach a CoordinatorGroup breakdown with WhatsApp & phone
    await upsertCoordinatorGroup({
      id: 'coord-future',
      coordinatorName: 'New Future Scholarship Account',
      phone: '03009876543',
      whatsappNumber: '+92 300 9876543',
      defaultAccountId: 'al-habib-pkr',
      paymentChannel: 'Al Habib - Rs',
      rosterItemId: created.id,
      totalMonthlyCommitment: 9500,
      subItems: [
        { id: 'f-1', studentName: 'Zainab Ali', defaultAmount: 5000, subCategory: 'School Fees' },
        { id: 'f-2', studentName: 'Hassan Raza', defaultAmount: 4500, subCategory: 'School Fees' }
      ]
    });
    await db.roster_items.update(created.id, { coordinatorGroupId: 'coord-future' });

    // 3. Edit/update phone & WhatsApp via group sync
    await upsertCoordinatorGroup({
      ...(await db.coordinator_groups.get('coord-future'))!,
      whatsappNumber: '+92 300 1112233'
    });
    const syncedRoster = await db.roster_items.get(created.id);
    expect(syncedRoster?.whatsappNumber).toBe('+92 300 1112233');

    // 4. Connect a paid tx to Zainab only (partial), and verify idempotency if connected twice
    await db.transactions.put({
      id: 'tx-future-1',
      date: '2027-01-05',
      type: 'EXPENSE',
      amount: 5000,
      currency: 'PKR',
      convertedAmountPKR: 5000,
      fxRateUsed: 1,
      category: 'Donation & Welfare',
      subCategory: 'School Fees',
      merchantOrRecipient: 'Future Scholarship',
      sourceAccountId: 'al-habib-pkr',
      description: 'Zainab Ali Jan fee',
      status: 'CONFIRMED'
    });

    await connectTransactionToBreakdown({
      groupId: 'coord-future',
      monthYM: '2027-01',
      txId: 'tx-future-1',
      subItemIds: ['f-1']
    });
    // Connect same txId again (should NOT duplicate linkedTxIds or double-count)
    const { summary: afterDup } = await connectTransactionToBreakdown({
      groupId: 'coord-future',
      monthYM: '2027-01',
      txId: 'tx-future-1',
      subItemIds: ['f-1']
    });
    expect(afterDup?.paidTotal).toBe(5000);
    expect(afterDup?.linkedTxIds).toEqual(['tx-future-1']);

    // Roster is still PENDING because Hassan Raza (4,500) is pending
    const rPartial = await db.roster_items.get(created.id);
    expect(rPartial?.monthlyOverrides?.['2027-01']?.status).toBe('PENDING');

    // Mark Hassan Raza as PASSED for Jan 2027 -> Roster transitions to COMPLETED
    await setSubItemMonthStatus('coord-future', 'f-2', '2027-01', { status: 'PASSED' });
    const rDone = await db.roster_items.get(created.id);
    expect(rDone?.monthlyOverrides?.['2027-01']?.status).toBe('COMPLETED');

    const resolved = resolveRosterMonthState(rDone!, '2027-01', await db.transactions.toArray());
    expect(resolved.status).toBe('COMPLETED');
    expect(resolved.matchedTransactions.map(t => t.id)).toContain('tx-future-1');

    // Clean up template does not remove paid ledger tx
    await deleteRosterItem(created.id);
    expect(await db.transactions.get('tx-future-1')).toBeTruthy();
  });

  it('auto-defaults upcoming month to PENDING, ignores SKIP/PASSED in pending summary, and reorganizes categories', async () => {
    await reconcileDec2026Submissions(true);
    await reorganizeRosterCategoriesV1();

    const wife = await db.roster_items.get('roster-wife-monthly');
    expect(wife?.category).toBe('Family');
    const qalabRoster = await db.roster_items.get('roster-coord-qalbe-ali');
    expect(qalabRoster?.category).toBe('Donation Fees');

    // Mark an item PASSED (SKIP) for Dec 2026
    await db.roster_items.update('roster-sharafar-hussain', {
      monthlyOverrides: {
        '2026-12': { status: 'PASSED', linkedTxIds: [], updatedAt: new Date().toISOString() }
      }
    });

    const allRoster = await db.roster_items.toArray();
    const decReport = buildMonthlyRosterReport(allRoster, [], '2026-12');
    const sharafarDec = decReport.rows.find(r => r.item.id === 'roster-sharafar-hussain');
    expect(sharafarDec?.status).toBe('PASSED');
    // PASSED item is not counted as pending in Dec 2026
    expect(decReport.passedCount).toBeGreaterThanOrEqual(1);

    // Upcoming month (2027-01) auto-defaults to PENDING for all items & breakdown rows
    const janReport = buildMonthlyRosterReport(allRoster, [], '2027-01');
    expect(janReport.completedCount).toBe(0);
    expect(janReport.passedCount).toBe(0);
    expect(janReport.pendingCount).toBe(allRoster.length);

    const qalabGroup = await db.coordinator_groups.get('coord-qalbe-ali');
    const janGroupSummary = getGroupMonthSummary(qalabGroup!, '2027-01');
    expect(janGroupSummary.paidCount).toBe(0);
    expect(janGroupSummary.pendingCount).toBe(qalabGroup!.subItems.length);
  });
});
