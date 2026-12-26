import { describe, expect, it } from 'vitest';
import { applyFormEdits, applyProtocolEdits } from '../../src/utils/formEdits';
import { makeInventoryItem, makeProtocol } from '../fixtures/factories';

describe('applyProtocolEdits', () => {
  const opened = makeProtocol({ activeVialId: 'v0', remainingMg: 5 });

  it('keeps a deduction and a pause from another device when only the notes were edited', () => {
    const current = { ...opened, remainingMg: 4.75, active: false };
    const saved = applyProtocolEdits(opened, { ...opened, notes: 'evening' }, current);
    expect(saved).toEqual({ ...current, notes: 'evening' });
  });

  it('saves a remaining amount the user typed, within the vial size', () => {
    expect(applyProtocolEdits(opened, { ...opened, remainingMg: 2 }, { ...opened, remainingMg: 4.75 }).remainingMg).toBe(2);
    expect(applyProtocolEdits(opened, { ...opened, vialQuantityMg: 3, remainingMg: 3 }, opened).remainingMg).toBe(3);
  });

  it('clears a field the user emptied', () => {
    const withNotes = { ...opened, notes: 'old' };
    const saved = applyProtocolEdits(withNotes, { ...withNotes, notes: undefined }, withNotes);
    expect(saved.notes).toBeUndefined();
    expect('notes' in saved).toBe(false);
  });

  it('works out the draw from the combined dose and vial', () => {
    const current = { ...opened, bacWaterMl: 3, syringeUnits: 15, volumeMl: 0.15 };
    const saved = applyProtocolEdits(opened, { ...opened, doseAmount: 500, syringeUnits: 20, volumeMl: 0.2 }, current);
    expect(saved).toMatchObject({ doseAmount: 500, bacWaterMl: 3, syringeUnits: 30, volumeMl: 0.3 });
  });

  it('does not apply corrections for the old vial to a new one from another device', () => {
    const current = { ...opened, activeVialId: 'v1', vialQuantityMg: 10, remainingMg: 10, syringeUnits: 5, volumeMl: 0.05 };
    const saved = applyProtocolEdits(opened, { ...opened, bacWaterMl: 1, remainingMg: 3, notes: 'x' }, current);
    expect(saved).toEqual({ ...current, notes: 'x' });
  });
});

describe('applyFormEdits', () => {
  it('keeps a storage quantity that changed while the item was being edited', () => {
    const opened = makeInventoryItem({ quantity: 5 });
    const saved = applyFormEdits(opened, { ...opened, vendor: 'New vendor' }, { ...opened, quantity: 4 });
    expect(saved).toMatchObject({ quantity: 4, vendor: 'New vendor' });
  });
});
