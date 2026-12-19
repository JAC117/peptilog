import type { FrequencyType, MassUnit } from '../types';
import { toMg } from './calculations';

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDateKey(value: string): boolean {
  if (!DATE_KEY_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

export interface ProtocolFormValues {
  name: string;
  doseAmount: string;
  doseUnit: MassUnit;
  vialQuantityMg: string;
  bacWaterMl: string;
  frequencyType: FrequencyType;
  specificDays: number[];
  startDate: string;
  reconstitutedDate: string;
}

/** Problems that stop a protocol from being saved, in form order (empty when it can be saved). */
export function validateProtocolForm(values: ProtocolFormValues): string[] {
  const errors: string[] = [];
  const dose = parseFloat(values.doseAmount);
  const vialMg = parseFloat(values.vialQuantityMg);
  const bacMl = parseFloat(values.bacWaterMl);

  if (!values.name.trim()) errors.push('Enter a peptide or compound name.');
  if (!(vialMg > 0)) errors.push('Enter the vial amount (above 0 mg).');
  if (!(bacMl > 0)) errors.push('Enter the BAC water volume (above 0 mL).');
  if (!(dose > 0)) {
    errors.push('Enter a dose above zero.');
  } else if (vialMg > 0 && toMg(dose, values.doseUnit) > vialMg) {
    errors.push('The dose is larger than the whole vial.');
  }
  if (values.frequencyType === 'specific_days' && values.specificDays.length === 0) {
    errors.push('Pick at least one day of the week.');
  }
  if (!isValidDateKey(values.startDate)) errors.push('Choose a start date.');
  if (!isValidDateKey(values.reconstitutedDate)) errors.push('Choose the date the vial was reconstituted.');
  return errors;
}

/**
 * Parses a datetime-local value; returns null when it is empty or not a real time (for example
 * a year beyond what a Date can represent, which would otherwise throw on toISOString()).
 */
export function parseDatetimeLocal(value: string): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}
