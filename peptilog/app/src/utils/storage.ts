import type { AppState, DoseLog, InjectionZoneId, Protocol, UserProfile } from '../types';
import { createSeedData } from './seedData';
import { normalizeZoneId, ZONE_MAP } from './sites';

const STORAGE_KEY = 'peptilog_state_v1';

function normalizeUser(raw: Partial<UserProfile>, fallbackIndex = 0): UserProfile {
  const logs = Array.isArray(raw.logs)
    ? raw.logs.map((l) => ({ ...l, siteId: normalizeZoneId(l.siteId) }))
    : [];
  const disabledSites = Array.isArray(raw.disabledSites)
    ? Array.from(new Set(raw.disabledSites.map((s) => normalizeZoneId(s))))
    : [];
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `user-${Date.now()}-${fallbackIndex}`,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : `User ${fallbackIndex + 1}`,
    avatarColor: typeof raw.avatarColor === 'string' && raw.avatarColor ? raw.avatarColor : '#0d9488',
    protocols: Array.isArray(raw.protocols) ? raw.protocols : [],
    logs,
    disabledSites,
    inventory: Array.isArray(raw.inventory) ? raw.inventory : [],
    isSampleData: Boolean(raw.isSampleData),
  };
}

export function loadAppState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = createSeedData();
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        seed.theme = 'dark';
      }
      saveAppState(seed);
      return seed;
    }

    const parsed = JSON.parse(raw) as Partial<AppState> & {
      protocols?: Protocol[];
      logs?: DoseLog[];
      disabledSites?: InjectionZoneId[];
      isSampleData?: boolean;
    };

    const theme: 'light' | 'dark' = parsed.theme === 'dark' ? 'dark' : 'light';

    // Multi-user v2 state
    if (Array.isArray(parsed.users) && parsed.users.length > 0) {
      const users = parsed.users.map((u, i) => normalizeUser(u, i));
      const activeUserId = users.some((u) => u.id === parsed.activeUserId)
        ? (parsed.activeUserId as string)
        : users[0].id;
      return { users, activeUserId, theme };
    }

    // Migrate legacy v1 single-user state seamlessly
    const migratedUser = normalizeUser(
      {
        id: 'user-default',
        name: 'Primary User',
        avatarColor: '#0d9488',
        protocols: parsed.protocols ?? [],
        logs: parsed.logs ?? [],
        disabledSites: parsed.disabledSites ?? [],
        isSampleData: Boolean(parsed.isSampleData),
      },
      0
    );

    const migrated: AppState = {
      users: [migratedUser],
      activeUserId: migratedUser.id,
      theme,
    };
    saveAppState(migrated);
    return migrated;
  } catch {
    return createSeedData();
  }
}

export function saveAppState(state: AppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.error('Failed to persist state to localStorage:', err);
  }
}

export async function fetchRemoteState(): Promise<AppState | null> {
  try {
    const res = await fetch('./api/state', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) return null;
    const parsed = (await res.json()) as Partial<AppState> | null;
    if (!parsed || !Array.isArray(parsed.users) || parsed.users.length === 0) {
      return null;
    }
    const users = parsed.users.map((u, i) => normalizeUser(u, i));
    const activeUserId = users.some((u) => u.id === parsed.activeUserId)
      ? (parsed.activeUserId as string)
      : users[0].id;
    const theme: 'light' | 'dark' = parsed.theme === 'dark' ? 'dark' : 'light';
    return { users, activeUserId, theme };
  } catch {
    return null;
  }
}

export async function saveRemoteState(state: AppState): Promise<void> {
  try {
    await fetch('./api/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state),
    });
  } catch {
    // Silent no-op when running outside the Home Assistant add-on server
  }
}

export function downloadFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportStateAsJson(state: AppState): void {
  const payload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    app: 'PeptiLog',
    data: {
      users: state.users,
      activeUserId: state.activeUserId,
    },
  };
  const dateStr = new Date().toISOString().slice(0, 10);
  downloadFile(JSON.stringify(payload, null, 2), `peptilog-backup-${dateStr}.json`, 'application/json');
}

export function exportLogsAsCsv(logs: DoseLog[], userName?: string): void {
  const headers = [
    'Timestamp',
    'Protocol',
    'Dose',
    'Unit',
    'Syringe Units (IU)',
    'Volume (mL)',
    'Route',
    'Injection Site',
    'Notes',
  ];

  const escapeCsv = (val: string | number | undefined) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = [...logs]
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .map((l) => [
      new Date(l.timestamp).toLocaleString(),
      l.protocolName,
      l.doseAmount,
      l.doseUnit,
      l.syringeUnits,
      l.volumeMl,
      l.route,
      ZONE_MAP[l.siteId]?.label ?? l.siteId,
      l.notes ?? '',
    ]);

  const csv = [headers.join(','), ...rows.map((r) => r.map(escapeCsv).join(','))].join('\n');
  const dateStr = new Date().toISOString().slice(0, 10);
  const slug = userName ? `-${userName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}` : '';
  downloadFile(csv, `peptilog${slug}-logs-${dateStr}.csv`, 'text/csv;charset=utf-8;');
}

export type ImportedData =
  | { kind: 'multi'; users: UserProfile[]; activeUserId: string }
  | { kind: 'single'; protocols: Protocol[]; logs: DoseLog[]; disabledSites: InjectionZoneId[] };

export function parseImportedJson(
  text: string
): { ok: true; data: ImportedData } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(text);
    const source = parsed.data ?? parsed;

    // Multi-user v2 backup
    if (Array.isArray(source.users) && source.users.length > 0) {
      const users = source.users.map((u: Partial<UserProfile>, idx: number) =>
        normalizeUser({ ...u, isSampleData: false }, idx)
      );
      const activeUserId = users.some((u: UserProfile) => u.id === source.activeUserId)
        ? source.activeUserId
        : users[0].id;
      return { ok: true, data: { kind: 'multi', users, activeUserId } };
    }

    // Legacy v1 single-user backup
    if (!Array.isArray(source.protocols) || !Array.isArray(source.logs)) {
      return { ok: false, error: 'Invalid backup format: missing users, protocols, or logs array.' };
    }
    return {
      ok: true,
      data: {
        kind: 'single',
        protocols: source.protocols,
        logs: source.logs.map((l: DoseLog) => ({ ...l, siteId: normalizeZoneId(l.siteId) })),
        disabledSites: Array.isArray(source.disabledSites)
          ? Array.from(new Set(source.disabledSites.map((s: string) => normalizeZoneId(s))))
          : [],
      },
    };
  } catch {
    return { ok: false, error: 'Could not parse JSON file. Please check the file contents.' };
  }
}
