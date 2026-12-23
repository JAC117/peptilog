import { describe, expect, it } from 'vitest';
import {
  computeAdherenceStreak,
  doseAdjustmentId,
  getDailyChecklist,
  getLogScheduleDateKey,
  getScheduledSlotsForDate,
  getSlotStatus,
  isChecklistItemDue,
} from '../../src/utils/schedule';
import { localIso, makeAdjustment, makeLog, makeProtocol } from '../fixtures/factories';

const TODAY = '2026-12-16';
const TOMORROW = '2026-12-17';
const daily = makeProtocol({ id: 'p1', frequencyType: 'daily', startDate: '2026-11-01' });
const twiceDaily = makeProtocol({ id: 'p2', frequencyType: 'twice_daily', startDate: '2026-11-01' });

describe('doseAdjustmentId', () => {
  it('is deterministic per protocol, date and slot', () => {
    expect(doseAdjustmentId('p1', TODAY, 1)).toBe('p1|2026-12-16|1');
  });
});

describe('getLogScheduleDateKey', () => {
  it('uses the local date taken, unless the log fulfils an earlier scheduled date', () => {
    expect(getLogScheduleDateKey(makeLog('a', { timestamp: localIso(TODAY, 9) }))).toBe(TODAY);
    expect(
      getLogScheduleDateKey(
        makeLog('b', { timestamp: localIso(TOMORROW, 9), scheduledDateKey: TODAY })
      )
    ).toBe(TODAY);
  });
});

describe('slot status', () => {
  it('attaches the adjustment for the matching slot only', () => {
    const skip = makeAdjustment({ protocolId: 'p2', dateKey: TODAY, slotIndex: 1, kind: 'skipped' });
    const slots = getScheduledSlotsForDate([twiceDaily], [], TODAY, [skip]);
    expect(slots.map(getSlotStatus)).toEqual(['pending', 'skipped']);
  });

  it('treats a logged dose as logged even if it had been deferred', () => {
    const defer = makeAdjustment({ dateKey: TODAY, kind: 'deferred', deferredUntil: localIso(TODAY, 15) });
    const log = makeLog('l1', { protocolId: 'p1', timestamp: localIso(TODAY, 15), slotIndex: 0 });
    expect(getSlotStatus(getScheduledSlotsForDate([daily], [log], TODAY, [defer])[0])).toBe('logged');
  });

  it('counts a deferred dose logged the next day toward its original date, not the next day', () => {
    const log = makeLog('l1', {
      protocolId: 'p1',
      slotIndex: 0,
      timestamp: localIso(TOMORROW, 9),
      scheduledDateKey: TODAY,
    });
    expect(getScheduledSlotsForDate([daily], [log], TODAY)[0].logged?.id).toBe('l1');
    expect(getScheduledSlotsForDate([daily], [log], TOMORROW)[0].logged).toBeUndefined();
  });
});

describe('getDailyChecklist', () => {
  it('keeps a dose deferred to later today due on today', () => {
    const defer = makeAdjustment({ dateKey: TODAY, kind: 'deferred', deferredUntil: localIso(TODAY, 15) });
    const [item] = getDailyChecklist([daily], [], [defer], TODAY);
    expect(item).toMatchObject({ status: 'deferred', deferredAway: false, carriedOver: false });
    expect(isChecklistItemDue(item)).toBe(true);
  });

  it('moves a dose deferred to tomorrow onto tomorrow, flagged on both days', () => {
    const defer = makeAdjustment({ dateKey: TODAY, kind: 'deferred', deferredUntil: localIso(TOMORROW, 8) });

    const today = getDailyChecklist([daily], [], [defer], TODAY);
    expect(today).toHaveLength(1);
    expect(today[0]).toMatchObject({ status: 'deferred', deferredAway: true });
    expect(isChecklistItemDue(today[0])).toBe(false);

    const tomorrow = getDailyChecklist([daily], [], [defer], TOMORROW);
    expect(tomorrow).toHaveLength(2);
    expect(tomorrow[0]).toMatchObject({
      carriedOver: true,
      scheduledDateKey: TODAY,
      status: 'deferred',
    });
    expect(tomorrow[1]).toMatchObject({ carriedOver: false, scheduledDateKey: TOMORROW, status: 'pending' });
    expect(tomorrow.filter(isChecklistItemDue)).toHaveLength(2);
  });

  it('shows a carried-over dose as logged once it is taken', () => {
    const defer = makeAdjustment({ dateKey: TODAY, kind: 'deferred', deferredUntil: localIso(TOMORROW, 8) });
    const log = makeLog('l1', {
      protocolId: 'p1',
      slotIndex: 0,
      timestamp: localIso(TOMORROW, 9),
      scheduledDateKey: TODAY,
    });
    const tomorrow = getDailyChecklist([daily], [log], [defer], TOMORROW);
    expect(tomorrow.map((i) => [i.scheduledDateKey, i.status])).toEqual([
      [TODAY, 'logged'],
      [TOMORROW, 'pending'],
    ]);
  });

  it('keeps a deferred dose that was then skipped visible (as skipped) on the day it moved to', () => {
    const skip = makeAdjustment({
      dateKey: TODAY,
      kind: 'skipped',
      deferredUntil: localIso(TOMORROW, 8),
      reason: 'Traveling',
    });
    const tomorrow = getDailyChecklist([daily], [], [skip], TOMORROW);
    expect(tomorrow[0]).toMatchObject({ carriedOver: true, status: 'skipped' });
    expect(isChecklistItemDue(tomorrow[0])).toBe(false);
  });

  it('drops carried-over doses for deleted or paused protocols', () => {
    const defer = makeAdjustment({ dateKey: TODAY, kind: 'deferred', deferredUntil: localIso(TOMORROW, 8) });
    expect(getDailyChecklist([], [], [defer], TOMORROW)).toEqual([]);
    expect(getDailyChecklist([{ ...daily, active: false }], [], [defer], TOMORROW)).toEqual([]);
  });
});

describe('computeAdherenceStreak with skipped and deferred doses', () => {
  const now = new Date(2026, 11, 16, 12, 0, 0);
  const start = makeProtocol({ id: 'p1', frequencyType: 'daily', startDate: '2026-12-13' });
  const logOn = (dateKey: string) =>
    makeLog(`log-${dateKey}`, { protocolId: 'p1', slotIndex: 0, timestamp: localIso(dateKey, 9) });

  it('does not count skipped doses against the 30-day rate or break the streak', () => {
    const logs = [logOn('2026-12-13'), logOn('2026-12-15')];
    const skip = makeAdjustment({ dateKey: '2026-12-14', kind: 'skipped' });

    expect(computeAdherenceStreak([start], logs, now, [skip])).toEqual({
      streakDays: 2,
      adherence30d: 100,
    });
    // Without the skip, the 14th is a missed dose
    expect(computeAdherenceStreak([start], logs, now)).toEqual({ streakDays: 1, adherence30d: 67 });
  });

  it('counts a deferred dose that was never logged as missed', () => {
    const logs = [logOn('2026-12-13'), logOn('2026-12-15')];
    const defer = makeAdjustment({
      dateKey: '2026-12-14',
      kind: 'deferred',
      deferredUntil: localIso('2026-12-15', 8),
    });
    expect(computeAdherenceStreak([start], logs, now, [defer])).toEqual({
      streakDays: 1,
      adherence30d: 67,
    });
  });

  it('does not penalise a deferred dose that is still waiting to be taken', () => {
    const logs = [logOn('2026-12-13'), logOn('2026-12-14')];
    const defer = makeAdjustment({
      dateKey: '2026-12-15',
      kind: 'deferred',
      deferredUntil: localIso('2026-12-16', 18),
    });
    expect(computeAdherenceStreak([start], logs, now, [defer])).toEqual({
      streakDays: 2,
      adherence30d: 100,
    });
  });

  it('credits a deferred dose logged on a later day to its original day', () => {
    const logs = [
      logOn('2026-12-13'),
      makeLog('late', {
        protocolId: 'p1',
        slotIndex: 0,
        timestamp: localIso('2026-12-15', 8),
        scheduledDateKey: '2026-12-14',
      }),
      logOn('2026-12-15'),
    ];
    expect(computeAdherenceStreak([start], logs, now)).toEqual({ streakDays: 3, adherence30d: 100 });
  });
});

describe('matching logs to scheduled slots', () => {
  const twice = makeProtocol({ id: 'p2', frequencyType: 'twice_daily', startDate: '2026-11-01' });
  const at = (hour: number, extra: Partial<Parameters<typeof makeLog>[1]> = {}) =>
    makeLog(`l-${hour}-${extra.slotIndex ?? 'x'}-${extra.unscheduled ? 'u' : ''}`, {
      protocolId: 'p2',
      timestamp: localIso(TODAY, hour),
      ...extra,
    });
  const statuses = (logs: ReturnType<typeof makeLog>[], protocol = twice) =>
    getScheduledSlotsForDate([protocol], logs, TODAY).map(getSlotStatus);

  it('never counts an extra (unscheduled) dose toward a scheduled slot', () => {
    expect(statuses([at(9, { unscheduled: true })])).toEqual(['pending', 'pending']);
    expect(statuses([at(8, { slotIndex: 0 }), at(9, { unscheduled: true })])).toEqual([
      'logged',
      'pending',
    ]);
  });

  it('does not let a PM log also mark the AM dose as taken', () => {
    expect(statuses([at(20, { slotIndex: 1 })])).toEqual(['pending', 'logged']);
  });

  it('does not let a duplicate AM log fill the PM slot', () => {
    expect(statuses([at(8, { slotIndex: 0 }), at(9, { slotIndex: 0 })])).toEqual([
      'logged',
      'pending',
    ]);
  });

  it('fills open slots in time order with logs that have no slot (e.g. from a protocol card)', () => {
    expect(statuses([at(9)])).toEqual(['logged', 'pending']);
    expect(statuses([at(20, { slotIndex: 1 }), at(9)])).toEqual(['logged', 'logged']);
    const [am, pm] = getScheduledSlotsForDate([twice], [at(21), at(7)], TODAY);
    expect(am.logged?.timestamp).toBe(localIso(TODAY, 7));
    expect(pm.logged?.timestamp).toBe(localIso(TODAY, 21));
  });

  it('treats a slot index that no longer exists (schedule changed) as a log without a slot', () => {
    const nowDaily = { ...twice, frequencyType: 'daily' as const };
    expect(statuses([at(20, { slotIndex: 1 })], nowDaily)).toEqual(['logged']);
  });

  it('keeps extra doses out of adherence', () => {
    const now = new Date(2026, 11, 16, 12, 0, 0);
    const p = makeProtocol({ id: 'p1', frequencyType: 'daily', startDate: '2026-12-15' });
    const extraYesterday = makeLog('extra', {
      protocolId: 'p1',
      timestamp: localIso('2026-12-15', 9),
      unscheduled: true,
    });
    expect(computeAdherenceStreak([p], [extraYesterday], now)).toEqual({
      streakDays: 0,
      adherence30d: 0,
    });
  });
});

describe('additional doses on the daily checklist', () => {
  const p1 = makeProtocol({ id: 'p1', frequencyType: 'daily', startDate: '2026-11-01' });
  const takenAt = (hour: number, extra: Partial<Parameters<typeof makeLog>[1]> = {}) =>
    makeLog(`l-${hour}`, { protocolId: 'p1', timestamp: localIso(TODAY, hour), ...extra });
  const rows = (logs: ReturnType<typeof makeLog>[], protocols = [p1]) =>
    getDailyChecklist(protocols, logs, [], TODAY).map((i) => ({
      label: i.slotLabel,
      status: i.status,
      log: i.logged?.id,
      additional: Boolean(i.additionalDose),
    }));

  it('lists an extra dose after the scheduled dose, as logged', () => {
    expect(rows([takenAt(8, { slotIndex: 0 }), takenAt(12, { unscheduled: true })])).toEqual([
      { label: 'Daily Dose', status: 'logged', log: 'l-8', additional: false },
      { label: 'Extra dose', status: 'logged', log: 'l-12', additional: true },
    ]);
  });

  it('lists a dose beyond the schedule (e.g. a second dose from a protocol card)', () => {
    expect(rows([takenAt(8, { slotIndex: 0 }), takenAt(13)])).toEqual([
      { label: 'Daily Dose', status: 'logged', log: 'l-8', additional: false },
      { label: 'Logged dose', status: 'logged', log: 'l-13', additional: true },
    ]);
  });

  it('lists doses on a rest day or for a paused protocol', () => {
    const paused = { ...p1, active: false };
    expect(rows([takenAt(9)], [paused])).toEqual([
      { label: 'Logged dose', status: 'logged', log: 'l-9', additional: true },
    ]);
  });

  it('never repeats a dose that already fills a slot, and ignores other days', () => {
    const yesterday = makeLog('y', { protocolId: 'p1', timestamp: localIso('2026-12-15', 9), unscheduled: true });
    expect(rows([takenAt(8, { slotIndex: 0 }), yesterday])).toEqual([
      { label: 'Daily Dose', status: 'logged', log: 'l-8', additional: false },
    ]);
  });

  it('keeps additional doses out of what is due', () => {
    const items = getDailyChecklist([p1], [takenAt(12, { unscheduled: true })], [], TODAY);
    expect(items.filter(isChecklistItemDue).map((i) => i.slotLabel)).toEqual(['Daily Dose']);
  });
});
