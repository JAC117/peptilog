import { describe, expect, it } from 'vitest';
import {
  computeBatchTimestamps,
  formatScheduleLabel,
  getDailyChecklist,
  getScheduledSlotsForDate,
  getVialStatus,
  toLocalDateKey,
} from '../../src/utils/schedule';
import { localIso, makeLog, makeProtocol } from '../fixtures/factories';

describe('computeBatchTimestamps', () => {
  it('spaces entries one second apart starting at the chosen time', () => {
    const ts = computeBatchTimestamps(new Date(2026, 11, 16, 9, 0, 0), 3);
    expect(ts.map((t) => new Date(t).getTime() - new Date(ts[0]).getTime())).toEqual([0, 1000, 2000]);
    expect(new Date(ts[0]).getHours()).toBe(9);
  });

  it('keeps every entry on the same local day when logged just before midnight', () => {
    const ts = computeBatchTimestamps(new Date(2026, 11, 16, 23, 59, 58), 5);
    expect(new Set(ts).size).toBe(5);
    for (const t of ts) expect(toLocalDateKey(new Date(t))).toBe('2026-12-16');
  });

  it('returns nothing for an empty batch', () => {
    expect(computeBatchTimestamps(new Date(), 0)).toEqual([]);
  });
});

describe('getScheduledSlotsForDate slot labels', () => {
  const labelsFor = (overrides: Parameters<typeof makeProtocol>[0]) =>
    getScheduledSlotsForDate([makeProtocol(overrides)], [], '2026-12-16').map((s) => s.slotLabel);

  it('labels daily protocols "Daily Dose"', () => {
    expect(labelsFor({ frequencyType: 'daily' })).toEqual(['Daily Dose']);
  });

  it('labels twice-daily protocols AM/PM', () => {
    expect(labelsFor({ frequencyType: 'twice_daily' })).toEqual(['AM Dose', 'PM Dose']);
  });

  it('labels non-daily single doses "Scheduled Dose"', () => {
    expect(labelsFor({ frequencyType: 'every_other_day', startDate: '2026-12-16' })).toEqual([
      'Scheduled Dose',
    ]);
  });
});

describe('formatScheduleLabel', () => {
  it('sorts specific days without mutating the protocol array in place', () => {
    const days = [5, 1, 3];
    const protocol = makeProtocol({ frequencyType: 'specific_days', specificDays: days });
    expect(formatScheduleLabel(protocol)).toBe('Mon, Wed, Fri');
    expect(days).toEqual([5, 1, 3]);
  });
});

describe('getVialStatus', () => {
  it('does not lose a dose to floating-point error', () => {
    // 0.3 mg / 0.1 mg evaluates to 2.9999999999999996 in floating point
    expect(0.3 / 0.1).toBeLessThan(3);
    const status = getVialStatus(makeProtocol({ remainingMg: 0.3, doseAmount: 100, doseUnit: 'mcg' }));
    expect(status.remainingDoses).toBe(3);
  });
});

describe('getDailyChecklist with deleted protocols', () => {
  it('keeps today\'s already-completed doses when a protocol is deleted, while dropping un-dosed slots', () => {
    const amLog = makeLog('l-am', {
      protocolId: 'deleted-proto',
      protocolName: 'TB-500',
      timestamp: localIso('2026-12-16', 8, 15),
      slotIndex: 0,
    });
    const yesterdayLog = makeLog('l-old', {
      protocolId: 'deleted-proto',
      protocolName: 'TB-500',
      timestamp: localIso('2026-12-15', 8, 15),
      slotIndex: 0,
    });
    const extraLog = makeLog('l-extra', {
      protocolId: 'deleted-proto',
      protocolName: 'TB-500',
      timestamp: localIso('2026-12-16', 14, 0),
      unscheduled: true,
    });

    const checklist = getDailyChecklist([], [amLog, yesterdayLog, extraLog], [], '2026-12-16');
    expect(checklist).toHaveLength(2);
    expect(checklist[0]).toMatchObject({
      status: 'logged',
      protocolDeleted: true,
      slotIndex: 0,
      carriedOver: false,
      logged: amLog,
    });
    expect(checklist[0].protocol.name).toBe('TB-500');
    // An extra dose taken today is listed too, as an additional (unscheduled) dose
    expect(checklist[1]).toMatchObject({
      status: 'logged',
      protocolDeleted: true,
      additionalDose: true,
      slotLabel: 'Extra dose',
      logged: extraLog,
    });
  });

  it('removes a deleted protocol completely from Today\'s Doses when it was not dosed today', () => {
    const yesterdayLog = makeLog('l-old', {
      protocolId: 'deleted-proto',
      timestamp: localIso('2026-12-15', 8, 0),
    });
    expect(getDailyChecklist([], [yesterdayLog], [], '2026-12-16')).toEqual([]);
  });

  it('keeps both AM and PM completed doses and carried-over deferred doses logged today', () => {
    const amLog = makeLog('l-am', {
      protocolId: 'deleted-bid',
      protocolName: 'BPC-157',
      timestamp: localIso('2026-12-16', 8, 0),
      slotIndex: 0,
    });
    const pmLog = makeLog('l-pm', {
      protocolId: 'deleted-bid',
      protocolName: 'BPC-157',
      timestamp: localIso('2026-12-16', 20, 0),
      slotIndex: 1,
    });
    const carriedLog = makeLog('l-carry', {
      protocolId: 'deleted-carry',
      protocolName: 'Ipamorelin',
      timestamp: localIso('2026-12-16', 9, 0),
      scheduledDateKey: '2026-12-15',
      slotIndex: 0,
    });

    const checklist = getDailyChecklist([], [pmLog, amLog, carriedLog], [], '2026-12-16');
    expect(checklist.map((c) => [c.protocol.name, c.slotLabel, c.carriedOver])).toEqual([
      ['Ipamorelin', 'Logged Dose', true],
      ['BPC-157', 'AM Dose', false],
      ['BPC-157', 'PM Dose', false],
    ]);
  });

  it('keeps completed doses visible for soft-deleted protocols even when passed unfiltered', () => {
    const softDeleted = makeProtocol({
      id: 'soft-del',
      name: 'BPC-157',
      active: false,
      deletedAt: '2026-12-16T12:00:00.000Z',
    });
    const log = makeLog('l-soft', {
      protocolId: 'soft-del',
      protocolName: 'BPC-157',
      timestamp: localIso('2026-12-16', 8, 0),
      slotIndex: 0,
    });

    const checklist = getDailyChecklist([softDeleted], [log], [], '2026-12-16');
    expect(checklist).toHaveLength(1);
    expect(checklist[0]).toMatchObject({
      status: 'logged',
      protocolDeleted: true,
    });
  });
});

describe('getUpcomingSchedule', () => {
  it('lists future scheduled doses starting tomorrow and includes carried-over deferrals', async () => {
    const { formatScheduledDayLabel, getUpcomingSchedule } = await import('../../src/utils/schedule');
    const { makeAdjustment } = await import('../fixtures/factories');

    const eod = makeProtocol({
      id: 'p-eod',
      name: 'TB-500',
      frequencyType: 'every_other_day',
      startDate: '2026-12-16',
    });
    const futureStart = makeProtocol({
      id: 'p-future',
      name: 'CJC-1295',
      frequencyType: 'daily',
      startDate: '2026-12-18',
    });
    const paused = makeProtocol({ id: 'p-paused', name: 'Paused', active: false });
    const deleted = makeProtocol({
      id: 'p-del',
      name: 'Deleted',
      active: false,
      deletedAt: '2026-12-15T00:00:00.000Z',
    });

    // Defer today's TB-500 dose to tomorrow (Dec 17)
    const defer = makeAdjustment({
      protocolId: 'p-eod',
      dateKey: '2026-12-16',
      slotIndex: 0,
      kind: 'deferred',
      deferredUntil: localIso('2026-12-17', 9),
    });

    const upcoming = getUpcomingSchedule(
      [eod, futureStart, paused, deleted],
      [],
      [defer],
      '2026-12-16',
      3
    );

    // Dec 17: carried-over TB-500 only; Dec 18: TB-500 + CJC-1295; Dec 19: CJC-1295
    expect(upcoming.map((d) => [d.dateKey, d.items.map((i) => `${i.protocol.name}${i.carriedOver ? '*' : ''}`)])).toEqual([
      ['2026-12-17', ['TB-500*']],
      ['2026-12-18', ['TB-500', 'CJC-1295']],
      ['2026-12-19', ['CJC-1295']],
    ]);
    expect(formatScheduledDayLabel('2026-12-17', '2026-12-16')).toBe('Tomorrow');
  });
});
