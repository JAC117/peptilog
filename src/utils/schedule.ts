import type { DoseLog, Protocol } from '../types';
import { toMg } from './calculations';

export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseLocalDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function daysBetweenDateKeys(startKey: string, endKey: string): number {
  const start = parseLocalDateKey(startKey);
  const end = parseLocalDateKey(endKey);
  const diffMs = end.getTime() - start.getTime();
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

/**
 * Returns number of doses scheduled for a protocol on a specific YYYY-MM-DD date.
 */
export function getScheduledDoseCount(protocol: Protocol, dateKey: string): number {
  if (!protocol.active) return 0;
  const daysSinceStart = daysBetweenDateKeys(protocol.startDate, dateKey);
  if (daysSinceStart < 0) return 0;

  switch (protocol.frequencyType) {
    case 'daily':
      return 1;
    case 'twice_daily':
      return 2;
    case 'every_other_day':
      return daysSinceStart % 2 === 0 ? 1 : 0;
    case 'specific_days': {
      const dow = parseLocalDateKey(dateKey).getDay();
      return protocol.specificDays?.includes(dow) ? 1 : 0;
    }
    case 'cycling': {
      const onDays = Math.max(1, protocol.cycleOnDays ?? 5);
      const offDays = Math.max(1, protocol.cycleOffDays ?? 2);
      const cycleLen = onDays + offDays;
      return daysSinceStart % cycleLen < onDays ? 1 : 0;
    }
    default:
      return 0;
  }
}

export function formatScheduleLabel(protocol: Protocol): string {
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  switch (protocol.frequencyType) {
    case 'daily':
      return 'Daily';
    case 'twice_daily':
      return 'Twice Daily (AM/PM)';
    case 'every_other_day':
      return 'Every Other Day';
    case 'specific_days': {
      const days = (protocol.specificDays ?? []).sort((a, b) => a - b);
      if (days.length === 0) return 'No days set';
      return days.map((d) => dayNames[d]).join(', ');
    }
    case 'cycling':
      return `${protocol.cycleOnDays ?? 5}d On / ${protocol.cycleOffDays ?? 2}d Off`;
  }
}

/**
 * Spreads batch entries 1 second apart for deterministic ordering, shifting the start
 * earlier when needed so every entry stays on the same local calendar day as baseTime.
 */
export function computeBatchTimestamps(baseTime: Date, count: number): string[] {
  const spreadMs = Math.max(0, count - 1) * 1000;
  const endOfDay = new Date(
    baseTime.getFullYear(),
    baseTime.getMonth(),
    baseTime.getDate(),
    23,
    59,
    59,
    0
  ).getTime();
  const startMs = Math.min(baseTime.getTime(), endOfDay - spreadMs);
  return Array.from({ length: count }, (_, idx) => new Date(startMs + idx * 1000).toISOString());
}

export interface ScheduledSlot {
  protocol: Protocol;
  slotIndex: number;
  slotLabel: string;
  logged?: DoseLog;
}

export function getScheduledSlotsForDate(
  protocols: Protocol[],
  logs: DoseLog[],
  dateKey: string
): ScheduledSlot[] {
  const dayLogs = logs.filter((l) => toLocalDateKey(new Date(l.timestamp)) === dateKey);
  const slots: ScheduledSlot[] = [];

  for (const protocol of protocols) {
    const count = getScheduledDoseCount(protocol, dateKey);
    if (count === 0) continue;

    const protoLogs = dayLogs
      .filter((l) => l.protocolId === protocol.id)
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    for (let i = 0; i < count; i++) {
      const matched =
        protoLogs.find((l) => l.slotIndex === i) ?? protoLogs[i];
      slots.push({
        protocol,
        slotIndex: i,
        slotLabel:
          count === 2
            ? i === 0
              ? 'AM Dose'
              : 'PM Dose'
            : protocol.frequencyType === 'daily'
              ? 'Daily Dose'
              : 'Scheduled Dose',
        logged: matched,
      });
    }
  }

  return slots;
}

export function getVialStatus(protocol: Protocol, todayKey: string = toLocalDateKey(new Date())) {
  const doseMg = toMg(protocol.doseAmount, protocol.doseUnit);
  const remainingDoses = doseMg > 0 ? Math.floor(protocol.remainingMg / doseMg + 1e-9) : 0;
  const totalDoses = doseMg > 0 ? Math.floor(protocol.vialQuantityMg / doseMg + 1e-9) : 0;
  const remainingPercent =
    protocol.vialQuantityMg > 0
      ? Math.max(0, Math.min(100, (protocol.remainingMg / protocol.vialQuantityMg) * 100))
      : 0;
  const vialAgeDays = Math.max(0, daysBetweenDateKeys(protocol.reconstitutedDate, todayKey));
  const isExpired = vialAgeDays > 28;
  const isLow = remainingDoses <= 3 || remainingPercent <= 20;

  return {
    remainingDoses,
    totalDoses,
    remainingPercent,
    vialAgeDays,
    isExpired,
    isLow,
  };
}

export function computeAdherenceStreak(
  protocols: Protocol[],
  logs: DoseLog[],
  today: Date = new Date()
): { streakDays: number; adherence30d: number } {
  const activeProtocols = protocols.filter((p) => p.active);
  if (activeProtocols.length === 0) {
    return { streakDays: 0, adherence30d: 0 };
  }

  // Calculate streak backwards from yesterday (or today if today is already 100% done)
  let streakDays = 0;
  const todayKey = toLocalDateKey(today);
  const todaySlots = getScheduledSlotsForDate(activeProtocols, logs, todayKey);
  const todayComplete =
    todaySlots.length > 0 && todaySlots.every((s) => Boolean(s.logged));

  const startOffset = todayComplete ? 0 : 1;
  for (let offset = startOffset; offset < 60; offset++) {
    const d = new Date(today);
    d.setDate(d.getDate() - offset);
    const key = toLocalDateKey(d);
    const slots = getScheduledSlotsForDate(activeProtocols, logs, key);
    if (slots.length === 0) {
      // Rest day doesn't break streak if we have logs before it
      continue;
    }
    const allDone = slots.every((s) => Boolean(s.logged));
    if (allDone) {
      streakDays++;
    } else {
      break;
    }
  }

  // 30-day adherence rate (excluding today's still-pending doses)
  let totalScheduled = 0;
  let totalCompleted = 0;
  for (let offset = 1; offset <= 30; offset++) {
    const d = new Date(today);
    d.setDate(d.getDate() - offset);
    const key = toLocalDateKey(d);
    const slots = getScheduledSlotsForDate(activeProtocols, logs, key);
    totalScheduled += slots.length;
    totalCompleted += slots.filter((s) => Boolean(s.logged)).length;
  }

  // Include today's completed doses in numerator & denominator
  totalScheduled += todaySlots.filter((s) => Boolean(s.logged)).length;
  totalCompleted += todaySlots.filter((s) => Boolean(s.logged)).length;

  const adherence30d =
    totalScheduled > 0 ? Math.round((totalCompleted / totalScheduled) * 100) : 100;

  return { streakDays, adherence30d };
}
