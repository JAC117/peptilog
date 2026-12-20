import { describe, expect, it } from 'vitest';
import {
  computeBatchTimestamps,
  formatScheduleLabel,
  getScheduledSlotsForDate,
  getVialStatus,
  toLocalDateKey,
} from '../../src/utils/schedule';
import { makeProtocol } from '../fixtures/factories';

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
