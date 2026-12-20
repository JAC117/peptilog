import React, { useMemo, useState } from 'react';
import {
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Flame,
  Search,
  SkipForward,
  Trash2,
} from 'lucide-react';
import type { DoseAdjustment, DoseLog, Protocol, Route } from '../types';
import { formatNumber } from '../utils/calculations';
import { exportLogsAsIcs, exportScheduleAsIcs } from '../utils/calendar';
import {
  computeAdherenceStreak,
  formatRelativeDayTime,
  formatScheduledDayLabel,
  getDailyChecklist,
  getLogScheduleDateKey,
  getScheduledSlotsForDate,
  getSlotStatus,
  parseLocalDateKey,
  toLocalDateKey,
} from '../utils/schedule';
import { ZONE_MAP } from '../utils/sites';
import { useCurrentDate } from '../utils/useCurrentDate';

interface HistoryViewProps {
  protocols: Protocol[];
  logs: DoseLog[];
  doseAdjustments: DoseAdjustment[];
  userName?: string;
  onDeleteLog: (logId: string) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const HistoryView: React.FC<HistoryViewProps> = ({
  protocols,
  logs,
  doseAdjustments,
  userName,
  onDeleteLog,
}) => {
  const today = useCurrentDate();
  const todayKey = toLocalDateKey(today);

  const [viewMonth, setViewMonth] = useState<Date>(
    () => new Date(today.getFullYear(), today.getMonth(), 1)
  );
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const [protocolFilter, setProtocolFilter] = useState<string>('all');
  const [routeFilter, setRouteFilter] = useState<'all' | Route>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const { streakDays, adherence30d } = useMemo(
    () => computeAdherenceStreak(protocols, logs, today, doseAdjustments),
    [protocols, logs, today, doseAdjustments]
  );

  // Build calendar grid for viewMonth
  const calendarDays = useMemo(() => {
    const year = viewMonth.getFullYear();
    const month = viewMonth.getMonth();
    const firstDow = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells: Array<{
      dateKey: string | null;
      dayNum?: number;
      scheduled: number;
      completed: number;
      skipped: number;
      isFuture?: boolean;
      isToday?: boolean;
    }> = [];

    for (let i = 0; i < firstDow; i++) {
      cells.push({ dateKey: null, scheduled: 0, completed: 0, skipped: 0 });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dt = new Date(year, month, d);
      const key = toLocalDateKey(dt);
      const slots = getScheduledSlotsForDate(protocols, logs, key, doseAdjustments);
      const dayLogs = logs.filter((l) => getLogScheduleDateKey(l) === key);
      // Skipped doses are excluded from what was due that day
      const skipped = slots.filter((s) => getSlotStatus(s) === 'skipped').length;
      const scheduled = slots.length - skipped;
      // Count filled scheduled slots when scheduled > 0 so duplicate logs on one slot can't mask a missed slot;
      // on rest/unscheduled days, count any logs taken for that day.
      const loggedSlots = slots.filter((s) => Boolean(s.logged)).length;
      const completed = scheduled > 0 ? loggedSlots : dayLogs.length;
      const isFuture = key > todayKey;
      const isToday = key === todayKey;

      cells.push({
        dateKey: key,
        dayNum: d,
        scheduled,
        completed,
        skipped,
        isFuture,
        isToday,
      });
    }

    return cells;
  }, [viewMonth, protocols, logs, doseAdjustments, todayKey]);

  // Skipped and deferred doses for the selected day (including doses deferred to it from earlier days)
  const selectedDayAdjustedSlots = useMemo(() => {
    if (!selectedDayKey) return [];
    return getDailyChecklist(protocols, logs, doseAdjustments, selectedDayKey).filter(
      (item) => item.status === 'skipped' || item.status === 'deferred'
    );
  }, [selectedDayKey, protocols, logs, doseAdjustments]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...logs]
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .filter((l) => {
        if (selectedDayKey) {
          const loggedDayKey = toLocalDateKey(new Date(l.timestamp));
          const scheduledDayKey = getLogScheduleDateKey(l);
          if (loggedDayKey !== selectedDayKey && scheduledDayKey !== selectedDayKey) {
            return false;
          }
        }
        if (protocolFilter !== 'all' && l.protocolId !== protocolFilter) {
          return false;
        }
        if (routeFilter !== 'all' && l.route !== routeFilter) {
          return false;
        }
        if (q) {
          const siteLabel = (ZONE_MAP[l.siteId]?.label ?? l.siteId).toLowerCase();
          const haystack = `${l.protocolName} ${siteLabel} ${l.notes ?? ''}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      });
  }, [logs, selectedDayKey, protocolFilter, routeFilter, searchQuery]);

  const monthTitle = viewMonth.toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });

  const getCellStyle = (cell: (typeof calendarDays)[number]) => {
    if (!cell.dateKey) return '';
    if (cell.isFuture) {
      return 'bg-slate-50/50 dark:bg-slate-800/20 text-slate-400 dark:text-slate-600 border-slate-100 dark:border-slate-800/60';
    }
    if (cell.completed > 0 && (cell.scheduled === 0 || cell.completed >= cell.scheduled)) {
      return 'bg-emerald-500/20 dark:bg-emerald-500/25 text-emerald-900 dark:text-emerald-200 border-emerald-400/50 dark:border-emerald-600/50 font-semibold';
    }
    if (cell.completed > 0 && cell.completed < cell.scheduled) {
      return 'bg-amber-500/20 dark:bg-amber-500/25 text-amber-900 dark:text-amber-200 border-amber-400/50 dark:border-amber-600/50 font-semibold';
    }
    if (cell.skipped > 0 && cell.scheduled === 0 && cell.completed === 0) {
      return 'bg-slate-100/70 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400 border-dashed border-slate-300 dark:border-slate-600';
    }
    if (cell.scheduled > 0 && cell.completed === 0 && !cell.isToday) {
      return 'bg-rose-500/15 dark:bg-rose-500/20 text-rose-800 dark:text-rose-200 border-rose-300/60 dark:border-rose-700/50';
    }
    return 'bg-slate-50 dark:bg-slate-800/40 text-slate-600 dark:text-slate-400 border-slate-200/70 dark:border-slate-800';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            History &amp; Adherence Calendar
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Review monthly adherence streaks, missed doses, injection sites, and historical notes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-2 text-xs">
            <Flame className="w-4 h-4 text-amber-500" />
            <span className="text-slate-500 dark:text-slate-400">Streak:</span>
            <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{streakDays}d</span>
          </div>
          <div className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400">30d Adherence:</span>
            <span className="font-mono font-bold text-teal-700 dark:text-teal-300">{adherence30d}%</span>
          </div>
          <button
            type="button"
            onClick={() => exportScheduleAsIcs(protocols, userName, 60, doseAdjustments)}
            title="Export next 60 days of scheduled doses (.ics)"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-500 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
          >
            <CalendarPlus className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
            Schedule .ics
          </button>
          <button
            type="button"
            onClick={() => exportLogsAsIcs(logs, userName)}
            title="Export logged dose history (.ics)"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-500 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
          >
            <CalendarPlus className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            Logs .ics
          </button>
        </div>
      </div>

      {/* Monthly Calendar Heatmap */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setViewMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))
              }
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Previous month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 min-w-[140px] text-center">
              {monthTitle}
            </h2>
            <button
              type="button"
              onClick={() =>
                setViewMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))
              }
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Next month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-emerald-500/30 border border-emerald-500/60" /> Complete
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-amber-500/30 border border-amber-500/60" /> Partial
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-rose-500/25 border border-rose-500/60" /> Missed
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-slate-100 dark:bg-slate-800 border border-dashed border-slate-400" /> Skipped
            </span>
            {selectedDayKey && (
              <button
                type="button"
                onClick={() => setSelectedDayKey(null)}
                className="text-teal-700 dark:text-teal-300 font-semibold hover:underline cursor-pointer"
              >
                Clear day filter ({selectedDayKey})
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1.5 text-center mb-1.5">
          {WEEKDAYS.map((w) => (
            <div key={w} className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 py-1">
              {w}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {calendarDays.map((cell, idx) => {
            if (!cell.dateKey) {
              return <div key={`empty-${idx}`} className="h-14 sm:h-16" />;
            }
            const isSelected = selectedDayKey === cell.dateKey;
            return (
              <button
                key={cell.dateKey}
                type="button"
                title={
                  cell.scheduled > 0 || cell.completed > 0 || cell.skipped > 0
                    ? [
                        `${cell.completed} of ${Math.max(cell.scheduled, cell.completed)} logged`,
                        cell.skipped > 0 ? `${cell.skipped} skipped` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : undefined
                }
                onClick={() =>
                  setSelectedDayKey((prev) => (prev === cell.dateKey ? null : cell.dateKey))
                }
                className={`h-14 sm:h-16 rounded-xl border p-1.5 flex flex-col items-start justify-between text-left transition-all cursor-pointer ${getCellStyle(
                  cell
                )} ${
                  isSelected
                    ? 'ring-2 ring-teal-600 dark:ring-teal-400'
                    : cell.isToday
                    ? 'ring-1 ring-slate-900 dark:ring-slate-100'
                    : ''
                }`}
              >
                <span className="font-mono text-xs">{cell.dayNum}</span>
                {cell.completed > 0 || (cell.scheduled > 0 && !cell.isFuture) ? (
                  <span className="font-mono text-[10px] leading-none opacity-85">
                    {cell.completed}/{Math.max(cell.scheduled, cell.completed)}
                    {cell.skipped > 0 && (
                      <span className="opacity-70 ml-1 inline-flex items-center gap-px align-middle">
                        <SkipForward className="w-2.5 h-2.5" aria-hidden="true" />
                        {cell.skipped}
                      </span>
                    )}
                  </span>
                ) : (
                  cell.skipped > 0 && (
                    <span className="text-[10px] leading-none opacity-85">Skipped</span>
                  )
                )}
              </button>
            );
          })}
        </div>

        {selectedDayKey && selectedDayAdjustedSlots.length > 0 && (
          <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Skipped &amp; deferred ·{' '}
              {parseLocalDateKey(selectedDayKey).toLocaleDateString(undefined, {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
              })}
            </h3>
            <ul className="space-y-1.5">
              {selectedDayAdjustedSlots.map((slot) => {
                const adj = slot.adjustment!;
                return (
                  <li
                    key={adj.id}
                    className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300"
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: slot.protocol.color }}
                    />
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {slot.protocol.name}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px]">
                      {slot.slotLabel}
                      {slot.carriedOver &&
                        ` · from ${formatScheduledDayLabel(slot.scheduledDateKey, todayKey)}`}
                    </span>
                    {adj.kind === 'skipped' ? (
                      <span className="text-amber-700 dark:text-amber-300 font-medium">
                        Skipped{adj.reason ? ` · ${adj.reason}` : ''}
                      </span>
                    ) : (
                      <span className="text-sky-700 dark:text-sky-300 font-medium">
                        Deferred to{' '}
                        {adj.deferredUntil
                          ? formatRelativeDayTime(new Date(adj.deferredUntil), today)
                          : '—'}
                        {adj.deferredUntil && new Date(adj.deferredUntil) < today && ' · not logged'}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      {/* Filterable Log Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Injection Log ({filteredLogs.length})
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:flex-initial">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search site or notes..."
                className="w-full sm:w-48 pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-500"
              />
            </div>

            <select
              value={protocolFilter}
              onChange={(e) => setProtocolFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-teal-500"
            >
              <option value="all">All Protocols</option>
              {protocols.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <select
              value={routeFilter}
              onChange={(e) => setRouteFilter(e.target.value as 'all' | Route)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-teal-500"
            >
              <option value="all">All Routes</option>
              <option value="SubQ">SubQ</option>
              <option value="IM">IM</option>
            </select>
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No injection logs match the current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="py-2.5 pr-4">Date &amp; Time</th>
                  <th className="py-2.5 pr-4">Compound</th>
                  <th className="py-2.5 pr-4">Dose / Draw</th>
                  <th className="py-2.5 pr-4">Site</th>
                  <th className="py-2.5 pr-4">Notes</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 pr-4 font-mono whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {new Date(log.timestamp).toLocaleString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      {log.scheduledDateKey &&
                        log.scheduledDateKey !== toLocalDateKey(new Date(log.timestamp)) && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/50 text-[10px] font-sans font-medium text-sky-700 dark:text-sky-300">
                            for {formatScheduledDayLabel(log.scheduledDateKey, todayKey)}
                          </span>
                        )}
                    </td>
                    <td className="py-3 pr-4 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {log.protocolName}
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        {log.route}
                      </span>
                    </td>
                    <td className="py-3 pr-4 font-mono whitespace-nowrap text-slate-700 dark:text-slate-300">
                      {log.doseAmount} {log.doseUnit}{' '}
                      <span className="text-teal-700 dark:text-teal-400">
                        ({formatNumber(log.syringeUnits, 1)} IU)
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {ZONE_MAP[log.siteId]?.label ?? log.siteId}
                    </td>
                    <td className="py-3 pr-4 text-slate-500 dark:text-slate-400 max-w-xs truncate">
                      {log.notes || '—'}
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => onDeleteLog(log.id)}
                        title="Delete log entry"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
