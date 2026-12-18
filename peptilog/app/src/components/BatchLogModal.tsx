import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Layers,
  MapPin,
  Sparkles,
  Syringe,
  X,
} from 'lucide-react';
import type { DoseAdjustment, DoseLog, InjectionZoneId, MassUnit, Protocol } from '../types';
import { calculateReconstitution, formatNumber } from '../utils/calculations';
import {
  computeBatchTimestamps,
  formatScheduledDayLabel,
  getDailyChecklist,
  isChecklistItemDue,
  toLocalDateKey,
} from '../utils/schedule';
import {
  computeZoneStates,
  formatRelativeRecency,
  getRecommendedSite,
  INJECTION_ZONES,
  ZONE_MAP,
} from '../utils/sites';
import { AnatomicalSvg, STATUS_COLORS } from './AnatomicalSvg';

export interface BatchLogEntry {
  protocol: Protocol;
  doseAmount: number;
  doseUnit: MassUnit;
  syringeUnits: number;
  volumeMl: number;
  siteId: InjectionZoneId;
  timestamp: string;
  slotIndex?: number;
  /** Scheduled date fulfilled by a dose deferred from an earlier day. */
  scheduledDateKey?: string;
  notes?: string;
}

interface BatchLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  protocols: Protocol[];
  logs: DoseLog[];
  doseAdjustments: DoseAdjustment[];
  disabledSites: InjectionZoneId[];
  onConfirmBatch: (entries: BatchLogEntry[]) => void;
}

interface DraftRow {
  rowKey: string;
  protocol: Protocol;
  slotIndex?: number;
  scheduledDateKey?: string;
  slotLabel: string;
  selected: boolean;
  doseAmount: string;
  doseUnit: MassUnit;
  siteId: InjectionZoneId;
}

function toDatetimeLocalValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Assign distinct recommended sites sequentially for each selected row
function assignDistinctSites(
  drafts: DraftRow[],
  existingLogs: DoseLog[],
  disabled: InjectionZoneId[]
): DraftRow[] {
  const usedInBatch = new Set<InjectionZoneId>();
  return drafts.map((row) => {
    const rec =
      getRecommendedSite(
        existingLogs,
        [...disabled, ...Array.from(usedInBatch)],
        row.protocol.route
      ) ?? getRecommendedSite(existingLogs, disabled, row.protocol.route);
    const siteId = rec?.meta.id ?? 'abd-lu';
    if (row.selected) {
      usedInBatch.add(siteId);
    }
    return { ...row, siteId };
  });
}

function buildInitialRows(
  protocols: Protocol[],
  logs: DoseLog[],
  doseAdjustments: DoseAdjustment[],
  disabledSites: InjectionZoneId[],
  now: Date
): DraftRow[] {
  const todayKey = toLocalDateKey(now);
  // Due today: pending or deferred-to-today slots, including doses deferred from earlier days
  const pendingSlots = getDailyChecklist(protocols, logs, doseAdjustments, todayKey).filter(
    isChecklistItemDue
  );

  const activeProtocols = protocols.filter((p) => p.active);
  const includedProtocolIds = new Set(pendingSlots.map((s) => s.protocol.id));

  const initialDrafts: DraftRow[] = [
    ...pendingSlots.map((slot) => ({
      rowKey: `${slot.protocol.id}-${slot.scheduledDateKey}-slot-${slot.slotIndex}`,
      protocol: slot.protocol,
      slotIndex: slot.slotIndex,
      scheduledDateKey: slot.carriedOver ? slot.scheduledDateKey : undefined,
      slotLabel: slot.carriedOver
        ? `${slot.slotLabel} · from ${formatScheduledDayLabel(slot.scheduledDateKey, todayKey)}`
        : slot.slotLabel,
      selected: true,
      doseAmount: String(slot.protocol.doseAmount),
      doseUnit: slot.protocol.doseUnit,
      siteId: 'abd-lu' as InjectionZoneId,
    })),
    ...activeProtocols
      .filter((p) => !includedProtocolIds.has(p.id))
      .map((p) => ({
        rowKey: `${p.id}-adhoc`,
        protocol: p,
        slotIndex: undefined,
        slotLabel: 'Ad-hoc Dose',
        selected: pendingSlots.length === 0,
        doseAmount: String(p.doseAmount),
        doseUnit: p.doseUnit,
        siteId: 'abd-lu' as InjectionZoneId,
      })),
  ];

  return assignDistinctSites(initialDrafts, logs, disabledSites);
}

/**
 * Mounts the form only while open so its draft rows are initialized once per opening.
 * Background sync updates to protocols/logs must not reset in-progress edits.
 */
export const BatchLogModal: React.FC<BatchLogModalProps> = ({ isOpen, ...rest }) => {
  if (!isOpen) return null;
  return <BatchLogForm {...rest} />;
};

const BatchLogForm: React.FC<Omit<BatchLogModalProps, 'isOpen'>> = ({
  onClose,
  protocols,
  logs,
  doseAdjustments,
  disabledSites,
  onConfirmBatch,
}) => {
  const [openedAt] = useState(() => new Date());
  const [rows, setRows] = useState<DraftRow[]>(() =>
    buildInitialRows(protocols, logs, doseAdjustments, disabledSites, openedAt)
  );
  const [openMapRowKey, setOpenMapRowKey] = useState<string | null>(null);
  const [mapViewSide, setMapViewSide] = useState<'front' | 'back'>('front');
  const [timestampLocal, setTimestampLocal] = useState<string>(() =>
    toDatetimeLocalValue(openedAt)
  );
  const [sharedNotes, setSharedNotes] = useState<string>('');

  const zoneStates = useMemo(
    () => computeZoneStates(logs, disabledSites),
    [logs, disabledSites]
  );

  const evaluatedRows = useMemo(() => {
    return rows.map((row) => {
      const parsedDose = parseFloat(row.doseAmount) || 0;
      const isDefault =
        parsedDose === row.protocol.doseAmount && row.doseUnit === row.protocol.doseUnit;
      if (isDefault) {
        return {
          ...row,
          valid: parsedDose > 0,
          parsedDose,
          syringeUnits: row.protocol.syringeUnits,
          volumeMl: row.protocol.volumeMl,
        };
      }
      const calc = calculateReconstitution({
        vialQuantity: row.protocol.vialQuantityMg,
        vialUnit: 'mg',
        bacWaterMl: row.protocol.bacWaterMl,
        desiredDose: parsedDose,
        doseUnit: row.doseUnit,
        syringeSize: row.protocol.syringeSize,
      });
      return {
        ...row,
        valid: calc.valid && parsedDose > 0,
        parsedDose,
        syringeUnits: Number(calc.syringeUnits.toFixed(2)),
        volumeMl: Number(calc.volumeToDrawMl.toFixed(4)),
      };
    });
  }, [rows]);

  const selectedRows = evaluatedRows.filter((r) => r.selected);
  const canSubmit = selectedRows.length > 0 && selectedRows.every((r) => r.valid);

  const toggleRow = (rowKey: string) => {
    setRows((prev) =>
      prev.map((r) => (r.rowKey === rowKey ? { ...r, selected: !r.selected } : r))
    );
    if (openMapRowKey === rowKey) {
      setOpenMapRowKey(null);
    }
  };

  const updateRow = (rowKey: string, patch: Partial<DraftRow>) => {
    setRows((prev) =>
      prev.map((r) => (r.rowKey === rowKey ? { ...r, ...patch } : r))
    );
  };

  const handleToggleRowMap = (row: DraftRow) => {
    if (openMapRowKey === row.rowKey) {
      setOpenMapRowKey(null);
      return;
    }
    setOpenMapRowKey(row.rowKey);
    const v = ZONE_MAP[row.siteId]?.view;
    setMapViewSide(v === 'back' ? 'back' : 'front');
  };

  const handleAutoRotate = () => {
    setRows((prev) => assignDistinctSites(prev, logs, disabledSites));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    const parsedTime = timestampLocal ? new Date(timestampLocal) : new Date();
    const baseTime = Number.isNaN(parsedTime.getTime()) ? new Date() : parsedTime;
    const noteText = sharedNotes.trim() || undefined;
    const timestamps = computeBatchTimestamps(baseTime, selectedRows.length);

    const entries: BatchLogEntry[] = selectedRows.map((r, idx) => ({
      protocol: r.protocol,
      doseAmount: r.parsedDose,
      doseUnit: r.doseUnit,
      syringeUnits: r.syringeUnits,
      volumeMl: r.volumeMl,
      siteId: r.siteId,
      timestamp: timestamps[idx],
      slotIndex: r.slotIndex,
      scheduledDateKey: r.scheduledDateKey,
      notes: noteText,
    }));

    onConfirmBatch(entries);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center">
              <Layers className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Log Multiple Doses
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Select doses to log together with distinct auto-rotated injection sites.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Dose Rows */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Doses ({selectedRows.length} selected)
              </span>
              <button
                type="button"
                onClick={handleAutoRotate}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-teal-200 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-950 text-[11px] font-semibold transition-colors cursor-pointer"
              >
                <Sparkles className="w-3 h-3" /> Auto-Rotate Sites
              </button>
            </div>

            {evaluatedRows.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
                No active protocols available to log.
              </div>
            ) : (
              <div className="space-y-2.5">
                {evaluatedRows.map((row) => {
                  const isMapOpen = openMapRowKey === row.rowKey;
                  const selectedZoneState = zoneStates[row.siteId];
                  const recommendedForRow = getRecommendedSite(
                    logs,
                    disabledSites,
                    row.protocol.route
                  );
                  return (
                    <div
                      key={row.rowKey}
                      className={`p-3.5 rounded-xl border transition-colors ${
                        row.selected
                          ? 'border-teal-500/60 bg-teal-50/30 dark:bg-teal-950/20'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 opacity-70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <label className="flex items-center gap-2.5 cursor-pointer min-w-0">
                          <input
                            type="checkbox"
                            checked={row.selected}
                            onChange={() => toggleRow(row.rowKey)}
                            className="w-4 h-4 rounded accent-teal-600 cursor-pointer shrink-0"
                          />
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: row.protocol.color }}
                          />
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {row.protocol.name}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-600 dark:text-slate-300 shrink-0">
                            {row.slotLabel}
                          </span>
                          <span className="text-[11px] text-slate-400 shrink-0">
                            {row.protocol.route}
                          </span>
                        </label>

                        <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-300 shrink-0 flex items-center gap-1">
                          <Syringe className="w-3.5 h-3.5" />
                          {row.valid ? `${formatNumber(row.syringeUnits, 1)} IU` : '—'}
                        </span>
                      </div>

                      {row.selected && (
                        <div className="mt-3 space-y-2.5 pl-6">
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                            {/* Dose amount + unit */}
                            <div className="sm:col-span-4 flex rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
                              <input
                                type="number"
                                min="0.001"
                                step="any"
                                value={row.doseAmount}
                                onChange={(e) =>
                                  updateRow(row.rowKey, { doseAmount: e.target.value })
                                }
                                aria-label={`${row.protocol.name} dose amount`}
                                className="w-full px-2.5 py-1.5 bg-transparent font-mono text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none"
                              />
                              <select
                                value={row.doseUnit}
                                onChange={(e) =>
                                  updateRow(row.rowKey, {
                                    doseUnit: e.target.value as MassUnit,
                                  })
                                }
                                className="px-2 bg-slate-50 dark:bg-slate-800 border-l border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none"
                              >
                                <option value="mcg">mcg</option>
                                <option value="mg">mg</option>
                              </select>
                            </div>

                            {/* Injection Site dropdown + Body Map toggle */}
                            <div className="sm:col-span-8 flex items-center gap-1.5">
                              <select
                                value={row.siteId}
                                onChange={(e) => {
                                  const nextId = e.target.value as InjectionZoneId;
                                  updateRow(row.rowKey, { siteId: nextId });
                                  if (isMapOpen) {
                                    const v = ZONE_MAP[nextId]?.view;
                                    if (v === 'back') setMapViewSide('back');
                                    else if (v === 'front') setMapViewSide('front');
                                  }
                                }}
                                aria-label={`${row.protocol.name} injection site`}
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-500"
                              >
                                {INJECTION_ZONES.map((z) => {
                                  const st = zoneStates[z.id];
                                  const tag =
                                    st.status === 'ready'
                                      ? 'Ready'
                                      : st.status === 'recent'
                                      ? 'Recent'
                                      : st.status === 'avoid'
                                      ? 'Avoid <72h'
                                      : 'Disabled';
                                  return (
                                    <option key={z.id} value={z.id}>
                                      {z.label} — {tag} ({formatRelativeRecency(st)})
                                    </option>
                                  );
                                })}
                              </select>

                              <button
                                type="button"
                                onClick={() => handleToggleRowMap(row)}
                                title={isMapOpen ? 'Hide Body Map' : 'Pick site on Body Map'}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
                                  isMapOpen
                                    ? 'border-teal-600 bg-teal-600 text-white'
                                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-teal-500 hover:text-teal-700 dark:hover:text-teal-300'
                                }`}
                              >
                                <MapPin className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Map</span>
                              </button>
                            </div>
                          </div>

                          {/* Inline Interactive Body Map Picker */}
                          {isMapOpen && (
                            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-2.5">
                              <div className="flex items-center justify-between gap-2">
                                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
                                  <button
                                    type="button"
                                    onClick={() => setMapViewSide('front')}
                                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                                      mapViewSide === 'front'
                                        ? 'bg-teal-600 text-white'
                                        : 'text-slate-500 dark:text-slate-400'
                                    }`}
                                  >
                                    Front
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setMapViewSide('back')}
                                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                                      mapViewSide === 'back'
                                        ? 'bg-teal-600 text-white'
                                        : 'text-slate-500 dark:text-slate-400'
                                    }`}
                                  >
                                    Back
                                  </button>
                                </div>

                                <div className="flex items-center gap-2 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                  <span className="inline-flex items-center gap-1">
                                    <span className="w-2 h-2 rounded-full bg-emerald-500" /> Ready
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <span className="w-2 h-2 rounded-full bg-amber-500" /> 3–7d
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <span className="w-2 h-2 rounded-full bg-rose-500" /> &lt;72h
                                  </span>
                                </div>
                              </div>

                              <div className="flex justify-center">
                                <AnatomicalSvg
                                  viewSide={mapViewSide}
                                  zoneStates={zoneStates}
                                  selectedZoneId={row.siteId}
                                  recommendedZoneId={recommendedForRow?.meta.id}
                                  onSelectZone={(zId) => updateRow(row.rowKey, { siteId: zId })}
                                  className="w-full max-w-[195px] h-auto select-none"
                                />
                              </div>

                              {selectedZoneState && (
                                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
                                  <div className="min-w-0">
                                    <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                      {selectedZoneState.meta.label}
                                    </div>
                                    <div className="text-[11px] text-slate-400">
                                      Last used: {formatRelativeRecency(selectedZoneState)}
                                    </div>
                                  </div>
                                  <span
                                    className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border shrink-0 ${
                                      STATUS_COLORS[selectedZoneState.status].badge
                                    }`}
                                  >
                                    {STATUS_COLORS[selectedZoneState.status].label}
                                  </span>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Shared Timestamp & Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div className="space-y-1.5">
              <label
                htmlFor="batch-timestamp"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
              >
                Administration Time
              </label>
              <input
                id="batch-timestamp"
                type="datetime-local"
                value={timestampLocal}
                onChange={(e) => setTimestampLocal(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-500"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="batch-notes"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
              >
                Shared Notes (Optional)
              </label>
              <input
                id="batch-notes"
                type="text"
                value={sharedNotes}
                onChange={(e) => setSharedNotes(e.target.value)}
                placeholder="e.g., Morning fasted stack"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-500"
              />
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              id="btn-confirm-batch-log"
              type="submit"
              disabled={!canSubmit}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white text-sm font-semibold shadow-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <CheckCircle2 className="w-4 h-4" />
              Confirm &amp; Log {selectedRows.length} {selectedRows.length === 1 ? 'Dose' : 'Doses'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
