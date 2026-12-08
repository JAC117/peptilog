import type { DoseLog, InjectionZoneId, Route, ZoneStatus } from '../types';

export interface InjectionZoneMeta {
  id: InjectionZoneId;
  label: string;
  shortLabel: string;
  region: 'Abdomen' | 'Thighs' | 'Glutes' | 'Deltoids';
  view: 'front' | 'back' | 'both';
  routes: Route[];
}

export const INJECTION_ZONES: InjectionZoneMeta[] = [
  // Abdomen (8 sub-zones: Left/Right Upper & Lower, Inner & Outer)
  { id: 'abd-lu-outer', label: 'Left Upper Abdomen (Outer)', shortLabel: 'Abd LU-Out', region: 'Abdomen', view: 'front', routes: ['SubQ'] },
  { id: 'abd-lu-inner', label: 'Left Upper Abdomen (Inner)', shortLabel: 'Abd LU-In', region: 'Abdomen', view: 'front', routes: ['SubQ'] },
  { id: 'abd-ru-inner', label: 'Right Upper Abdomen (Inner)', shortLabel: 'Abd RU-In', region: 'Abdomen', view: 'front', routes: ['SubQ'] },
  { id: 'abd-ru-outer', label: 'Right Upper Abdomen (Outer)', shortLabel: 'Abd RU-Out', region: 'Abdomen', view: 'front', routes: ['SubQ'] },
  { id: 'abd-ll-outer', label: 'Left Lower Abdomen (Outer)', shortLabel: 'Abd LL-Out', region: 'Abdomen', view: 'front', routes: ['SubQ'] },
  { id: 'abd-ll-inner', label: 'Left Lower Abdomen (Inner)', shortLabel: 'Abd LL-In', region: 'Abdomen', view: 'front', routes: ['SubQ'] },
  { id: 'abd-rl-inner', label: 'Right Lower Abdomen (Inner)', shortLabel: 'Abd RL-In', region: 'Abdomen', view: 'front', routes: ['SubQ'] },
  { id: 'abd-rl-outer', label: 'Right Lower Abdomen (Outer)', shortLabel: 'Abd RL-Out', region: 'Abdomen', view: 'front', routes: ['SubQ'] },
  // Thighs
  { id: 'thigh-l', label: 'Left Outer Thigh', shortLabel: 'L Thigh', region: 'Thighs', view: 'front', routes: ['SubQ', 'IM'] },
  { id: 'thigh-r', label: 'Right Outer Thigh', shortLabel: 'R Thigh', region: 'Thighs', view: 'front', routes: ['SubQ', 'IM'] },
  // Glutes
  { id: 'glute-l', label: 'Left Upper Outer Glute', shortLabel: 'L Glute', region: 'Glutes', view: 'back', routes: ['SubQ', 'IM'] },
  { id: 'glute-r', label: 'Right Upper Outer Glute', shortLabel: 'R Glute', region: 'Glutes', view: 'back', routes: ['SubQ', 'IM'] },
  // Deltoids
  { id: 'delt-l', label: 'Left Deltoid', shortLabel: 'L Delt', region: 'Deltoids', view: 'both', routes: ['SubQ', 'IM'] },
  { id: 'delt-r', label: 'Right Deltoid', shortLabel: 'R Delt', region: 'Deltoids', view: 'both', routes: ['SubQ', 'IM'] },
];

export const ZONE_MAP: Record<InjectionZoneId, InjectionZoneMeta> = INJECTION_ZONES.reduce(
  (acc, z) => {
    acc[z.id] = z;
    return acc;
  },
  {} as Record<InjectionZoneId, InjectionZoneMeta>
);

export interface ZoneState {
  meta: InjectionZoneMeta;
  lastUsed: Date | null;
  hoursSince: number | null;
  daysSince: number | null;
  useCount: number;
  status: ZoneStatus;
  disabled: boolean;
}

export function computeZoneStates(
  logs: DoseLog[],
  disabledSites: InjectionZoneId[],
  now: Date = new Date()
): Record<InjectionZoneId, ZoneState> {
  const lastUsedMap = new Map<InjectionZoneId, Date>();
  const countMap = new Map<InjectionZoneId, number>();

  for (const log of logs) {
    const dt = new Date(log.timestamp);
    countMap.set(log.siteId, (countMap.get(log.siteId) ?? 0) + 1);
    const existing = lastUsedMap.get(log.siteId);
    if (!existing || dt.getTime() > existing.getTime()) {
      lastUsedMap.set(log.siteId, dt);
    }
  }

  const disabledSet = new Set(disabledSites);
  const result = {} as Record<InjectionZoneId, ZoneState>;

  for (const meta of INJECTION_ZONES) {
    const disabled = disabledSet.has(meta.id);
    const lastUsed = lastUsedMap.get(meta.id) ?? null;
    const useCount = countMap.get(meta.id) ?? 0;

    let hoursSince: number | null = null;
    let daysSince: number | null = null;
    let status: ZoneStatus = 'ready';

    if (disabled) {
      status = 'disabled';
    } else if (lastUsed) {
      hoursSince = Math.max(0, (now.getTime() - lastUsed.getTime()) / (1000 * 60 * 60));
      daysSince = hoursSince / 24;
      if (hoursSince < 72) {
        status = 'avoid';
      } else if (daysSince <= 7) {
        status = 'recent';
      } else {
        status = 'ready';
      }
    }

    result[meta.id] = {
      meta,
      lastUsed,
      hoursSince,
      daysSince,
      useCount,
      status,
      disabled,
    };
  }

  return result;
}

export function getRecommendedSite(
  logs: DoseLog[],
  disabledSites: InjectionZoneId[],
  route?: Route,
  now: Date = new Date()
): ZoneState | null {
  const states = Object.values(computeZoneStates(logs, disabledSites, now));
  const enabled = states.filter((s) => !s.disabled);
  if (enabled.length === 0) return null;

  const routeFiltered = route ? enabled.filter((s) => s.meta.routes.includes(route)) : enabled;
  const pool = routeFiltered.length > 0 ? routeFiltered : enabled;

  // Sort: never used first, then oldest lastUsed timestamp
  const sorted = [...pool].sort((a, b) => {
    if (!a.lastUsed && !b.lastUsed) return 0;
    if (!a.lastUsed) return -1;
    if (!b.lastUsed) return 1;
    return a.lastUsed.getTime() - b.lastUsed.getTime();
  });

  return sorted[0] ?? null;
}

export function formatRelativeRecency(state: ZoneState): string {
  if (state.disabled) return 'Disabled';
  if (!state.lastUsed || state.hoursSince === null) return 'Never used';
  if (state.hoursSince < 1) return 'Just now';
  if (state.hoursSince < 24) return `${Math.floor(state.hoursSince)}h ago`;
  const days = Math.floor(state.hoursSince / 24);
  if (days === 1) return '1 day ago';
  return `${days} days ago`;
}
