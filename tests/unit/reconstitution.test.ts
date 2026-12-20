import { describe, expect, it } from 'vitest';
import type { VialRecord } from '../../src/types';
import {
  computeProtocolChanges,
  computeVialUsage,
  getAvailableLyophilizedVials,
  getBackupVialSummary,
  isActiveInventoryItem,
  namesMatchCompound,
  normalizeCompoundName,
} from '../../src/utils/reconstitution';
import { makeInventoryItem, makeLog, makeProtocol } from '../fixtures/factories';

describe('reconstitution helpers', () => {
  it('normalizes compound names by stripping strength units and punctuation', () => {
    expect(normalizeCompoundName('BPC-157 5mg')).toBe('bpc 157');
    expect(normalizeCompoundName('  bpc 157 (10 mg) ')).toBe('bpc 157');
    expect(namesMatchCompound('BPC-157 5mg', 'BPC-157')).toBe(true);
    expect(namesMatchCompound('TB-500', 'BPC-157')).toBe(false);
  });

  it('sorts matching lyophilized vials first, then FEFO expiration order', () => {
    const items = [
      makeInventoryItem({ id: 'tb', name: 'TB-500', expirationDate: '2026-12-25', quantity: 2 }),
      makeInventoryItem({ id: 'bpc-late', name: 'BPC-157 5mg', expirationDate: '2027-06-01', quantity: 2 }),
      makeInventoryItem({ id: 'bpc-soon', name: 'BPC-157', expirationDate: '2027-01-15', quantity: 1 }),
      makeInventoryItem({ id: 'diluent', name: 'BAC Water', form: 'diluent', strengthUnit: 'mL', quantity: 2 }),
      makeInventoryItem({ id: 'empty', name: 'BPC-157', quantity: 0 }),
      makeInventoryItem({ id: 'recon', name: 'BPC-157', form: 'reconstituted', location: 'fridge', quantity: 1 }),
    ];

    expect(getAvailableLyophilizedVials(items, 'BPC-157').map((i) => i.id)).toEqual([
      'bpc-soon',
      'bpc-late',
      'tb',
    ]);
  });

  it('summarizes backup vials while distinguishing expired vs non-expired stock', () => {
    const items = [
      makeInventoryItem({ id: 'a', name: 'BPC-157', quantity: 2, expirationDate: '2026-11-01' }), // expired
      makeInventoryItem({ id: 'b', name: 'BPC-157 10mg', quantity: 3, expirationDate: '2027-03-01' }),
      makeInventoryItem({ id: 'c', name: 'BPC-157', quantity: 1, expirationDate: '2027-01-10' }),
    ];
    const summary = getBackupVialSummary(items, 'BPC-157', '2026-12-19');
    expect(summary.count).toBe(6);
    expect(summary.nonExpiredCount).toBe(4);
    expect(summary.earliestExpiration).toBe('2027-01-10');
  });

  it('computes vial usage strictly from logs matching vialId', () => {
    const vial: VialRecord = {
      id: 'v1',
      protocolId: 'p1',
      protocolName: 'BPC-157',
      vialQuantityMg: 5,
      bacWaterMl: 2,
      concentrationMgPerMl: 2.5,
      reconstitutedDate: '2026-11-01',
      reconstitutedAt: '2026-11-01T08:00:00.000Z',
    };
    const logs = [
      makeLog('l1', { vialId: 'v1', doseAmount: 250, doseUnit: 'mcg' }),
      makeLog('l2', { vialId: 'v1', doseAmount: 0.5, doseUnit: 'mg' }),
      makeLog('l3', { vialId: 'v2', doseAmount: 1, doseUnit: 'mg' }),
    ];
    const usage = computeVialUsage(vial, logs, '2026-12-19');
    expect(usage.dosesLogged).toBe(2);
    expect(usage.usedMg).toBe(0.75);
    expect(usage.remainingMg).toBe(4.25);
    expect(usage.isExpired).toBe(true);
  });

  it('computes readable field diffs for protocol edits', () => {
    const prev = makeProtocol({ doseAmount: 250, doseUnit: 'mcg', bacWaterMl: 2 });
    const next = makeProtocol({ doseAmount: 500, doseUnit: 'mcg', bacWaterMl: 3, notes: 'AM fasted' });
    const changes = computeProtocolChanges(prev, next);
    expect(changes.map((c) => c.field)).toEqual(['dose', 'bacWaterMl', 'notes']);
  });

  it('treats missing status as active inventory item', () => {
    expect(isActiveInventoryItem(makeInventoryItem())).toBe(true);
    expect(isActiveInventoryItem(makeInventoryItem({ status: 'finished' }))).toBe(false);
    expect(isActiveInventoryItem(makeInventoryItem({ status: 'discarded' }))).toBe(false);
  });
});
