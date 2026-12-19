import { afterEach, describe, expect, it } from 'vitest';
import {
  daysBetweenDateKeys,
  formatRelativeDayTime,
  formatScheduledDayLabel,
  getScheduledDoseCount,
  getVialStatus,
  toLocalDateKey,
} from '../../src/utils/schedule';
import { makeProtocol } from '../fixtures/factories';

/**
 * Day counting across daylight-saving changes. Node applies a changed process.env.TZ to later
 * Date calls, so each case runs in a real DST time zone.
 */
const originalTz = process.env.TZ;
afterEach(() => {
  process.env.TZ = originalTz;
});

const ZONES = [
  // [time zone, spring-forward day, autumn fall-back day]
  ['America/New_York', '2026-03-08', '2026-11-01'],
  ['Europe/London', '2026-03-29', '2026-10-25'],
  ['Australia/Sydney', '2026-10-04', '2026-04-05'],
] as const;

const shift = (key: string, days: number) => {
  const [y, m, d] = key.split('-').map(Number);
  return toLocalDateKey(new Date(y, m - 1, d + days));
};

describe.each(ZONES)('daylight saving in %s', (tz, springForward, fallBack) => {
  it('counts calendar days across both clock changes', () => {
    process.env.TZ = tz;
    for (const change of [springForward, fallBack]) {
      expect(daysBetweenDateKeys(shift(change, -1), change)).toBe(1);
      expect(daysBetweenDateKeys(change, shift(change, 1))).toBe(1);
      expect(daysBetweenDateKeys(shift(change, -1), shift(change, 1))).toBe(2);
      expect(daysBetweenDateKeys(shift(change, -40), shift(change, 60))).toBe(100);
      expect(daysBetweenDateKeys(shift(change, 1), shift(change, -1))).toBe(-2);
    }
  });

  it('keeps every-other-day alternating through the change', () => {
    process.env.TZ = tz;
    const start = shift(springForward, -30);
    const protocol = makeProtocol({ frequencyType: 'every_other_day', startDate: start });
    const pattern = Array.from({ length: 10 }, (_, i) =>
      getScheduledDoseCount(protocol, shift(springForward, i - 4))
    );
    for (let i = 1; i < pattern.length; i++) expect(pattern[i]).not.toBe(pattern[i - 1]);
  });

  it('keeps cycling on/off days aligned months after the change', () => {
    process.env.TZ = tz;
    const start = shift(springForward, -3);
    const protocol = makeProtocol({ frequencyType: 'cycling', cycleOnDays: 5, cycleOffDays: 2, startDate: start });
    // 7-day cycle: the start weekday is always an "on" day, 5 and 6 days later are "off"
    for (const weeks of [1, 10, 20]) {
      expect(getScheduledDoseCount(protocol, shift(start, weeks * 7))).toBe(1);
      expect(getScheduledDoseCount(protocol, shift(start, weeks * 7 + 5))).toBe(0);
    }
  });

  it('labels the next and previous day correctly on the change day', () => {
    process.env.TZ = tz;
    const [y, m, d] = springForward.split('-').map(Number);
    const noon = new Date(y, m - 1, d, 12);
    expect(formatRelativeDayTime(new Date(y, m - 1, d + 1, 8), noon)).toMatch(/^Tomorrow /);
    expect(formatScheduledDayLabel(springForward, shift(springForward, 1))).toBe('Yesterday');
  });

  it('reports vial age in calendar days', () => {
    process.env.TZ = tz;
    const protocol = makeProtocol({ reconstitutedDate: shift(springForward, -1) });
    expect(getVialStatus(protocol, shift(springForward, 1)).vialAgeDays).toBe(2);
  });
});
