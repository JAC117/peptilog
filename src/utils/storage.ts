import type { AppState, DoseLog } from '../types';
import { createSeedData } from './seedData';
import { ZONE_MAP } from './sites';

const STORAGE_KEY = 'peptilog_state_v1';

export function loadAppState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = createSeedData();
      // Respect OS preference on first load
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        seed.theme = 'dark';
      }
      saveAppState(seed);
      return seed;
    }
    const parsed = JSON.parse(raw) as Partial<AppState>;
    return {
      protocols: Array.isArray(parsed.protocols) ? parsed.protocols : [],
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
      disabledSites: Array.isArray(parsed.disabledSites) ? parsed.disabledSites : [],
      isSampleData: Boolean(parsed.isSampleData),
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
    };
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
    version: 1,
    exportedAt: new Date().toISOString(),
    app: 'PeptiLog',
    data: {
      protocols: state.protocols,
      logs: state.logs,
      disabledSites: state.disabledSites,
    },
  };
  const dateStr = new Date().toISOString().slice(0, 10);
  downloadFile(JSON.stringify(payload, null, 2), `peptilog-backup-${dateStr}.json`, 'application/json');
}

export function exportLogsAsCsv(logs: DoseLog[]): void {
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
  downloadFile(csv, `peptilog-logs-${dateStr}.csv`, 'text/csv;charset=utf-8;');
}

export function parseImportedJson(
  text: string
): { ok: true; data: Pick<AppState, 'protocols' | 'logs' | 'disabledSites'> } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(text);
    const source = parsed.data ?? parsed;
    if (!Array.isArray(source.protocols) || !Array.isArray(source.logs)) {
      return { ok: false, error: 'Invalid backup format: missing protocols or logs array.' };
    }
    return {
      ok: true,
      data: {
        protocols: source.protocols,
        logs: source.logs,
        disabledSites: Array.isArray(source.disabledSites) ? source.disabledSites : [],
      },
    };
  } catch {
    return { ok: false, error: 'Could not parse JSON file. Please check the file contents.' };
  }
}
