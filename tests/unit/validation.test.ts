import { describe, expect, it } from 'vitest';
import { parseDatetimeLocal, validateProtocolForm, type ProtocolFormValues } from '../../src/utils/validation';

const valid: ProtocolFormValues = {
  name: 'BPC-157',
  doseAmount: '250',
  doseUnit: 'mcg',
  vialQuantityMg: '5',
  bacWaterMl: '2',
  frequencyType: 'daily',
  specificDays: [],
  startDate: '2026-12-01',
  reconstitutedDate: '2026-12-01',
};

describe('validateProtocolForm', () => {
  it('accepts a complete protocol', () => {
    expect(validateProtocolForm(valid)).toEqual([]);
    expect(validateProtocolForm({ ...valid, frequencyType: 'specific_days', specificDays: [1] })).toEqual([]);
  });

  it.each([
    [{ name: '   ' }, 'Enter a peptide or compound name.'],
    [{ doseAmount: '0' }, 'Enter a dose above zero.'],
    [{ doseAmount: '' }, 'Enter a dose above zero.'],
    [{ doseAmount: '6', doseUnit: 'mg' as const }, 'The dose is larger than the whole vial.'],
    [{ vialQuantityMg: '0' }, 'Enter the vial amount (above 0 mg).'],
    [{ bacWaterMl: '-1' }, 'Enter the BAC water volume (above 0 mL).'],
    [{ frequencyType: 'specific_days' as const, specificDays: [] }, 'Pick at least one day of the week.'],
    [{ startDate: '' }, 'Choose a start date.'],
    [{ startDate: '2026-02-30' }, 'Choose a start date.'],
    [{ reconstitutedDate: 'yesterday' }, 'Choose the date the vial was reconstituted.'],
  ])('rejects %j', (patch, message) => {
    expect(validateProtocolForm({ ...valid, ...patch })).toEqual([message]);
  });

  it('ignores an empty day list unless the schedule uses specific days', () => {
    expect(validateProtocolForm({ ...valid, frequencyType: 'cycling', specificDays: [] })).toEqual([]);
  });
});

describe('parseDatetimeLocal', () => {
  it('parses valid values and rejects empty, rollover, or unrepresentable ones', () => {
    expect(parseDatetimeLocal('2026-12-19T08:30')?.getHours()).toBe(8);
    expect(parseDatetimeLocal('2026-12-19T08:30:45')?.getSeconds()).toBe(45);
    expect(parseDatetimeLocal('')).toBeNull();
    // Calendar rollover dates must be rejected rather than silently shifted into the next month
    expect(parseDatetimeLocal('2026-02-30T10:00')).toBeNull();
    expect(parseDatetimeLocal('2026-04-31T08:00')).toBeNull();
    expect(parseDatetimeLocal('2026-12-19T25:00')).toBeNull();
    // The field accepts 5+ digit years (e.g. a typo'd "20266"), which Date can't parse
    expect(parseDatetimeLocal('20266-12-19T08:00')).toBeNull();
    expect(parseDatetimeLocal('275760-09-13T00:00')).toBeNull();
    expect(parseDatetimeLocal('not a date')).toBeNull();
  });
});
