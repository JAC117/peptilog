import React, { useMemo } from 'react';
import {
  AlertTriangle,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Edit3,
  Flame,
  Layers,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Syringe,
  Trash2,
} from 'lucide-react';
import type { DoseLog, InjectionZoneId, Protocol } from '../types';
import { formatNumber } from '../utils/calculations';
import {
  computeAdherenceStreak,
  formatScheduleLabel,
  getScheduledSlotsForDate,
  getVialStatus,
  toLocalDateKey,
} from '../utils/schedule';
import { getRecommendedSite, ZONE_MAP } from '../utils/sites';

interface DashboardViewProps {
  protocols: Protocol[];
  logs: DoseLog[];
  disabledSites: InjectionZoneId[];
  onOpenNewProtocol: () => void;
  onEditProtocol: (protocol: Protocol) => void;
  onDeleteProtocol: (id: string) => void;
  onToggleProtocolActive: (id: string) => void;
  onReconstituteNewVial: (id: string) => void;
  onOpenLogModal: (protocol: Protocol, slotIndex?: number, slotLabel?: string) => void;
  onOpenBatchLog: () => void;
  onNavigateToSites: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  protocols,
  logs,
  disabledSites,
  onOpenNewProtocol,
  onEditProtocol,
  onDeleteProtocol,
  onToggleProtocolActive,
  onReconstituteNewVial,
  onOpenLogModal,
  onOpenBatchLog,
  onNavigateToSites,
}) => {
  const today = useMemo(() => new Date(), []);
  const todayKey = toLocalDateKey(today);

  const todaySlots = useMemo(
    () => getScheduledSlotsForDate(protocols, logs, todayKey),
    [protocols, logs, todayKey]
  );

  const completedToday = todaySlots.filter((s) => Boolean(s.logged)).length;
  const { streakDays, adherence30d } = useMemo(
    () => computeAdherenceStreak(protocols, logs, today),
    [protocols, logs, today]
  );

  const nextSite = useMemo(
    () => getRecommendedSite(logs, disabledSites),
    [logs, disabledSites]
  );

  const vialAlerts = useMemo(() => {
    const alerts: Array<{ protocol: Protocol; reason: string; severity: 'warn' | 'danger' }> = [];
    for (const p of protocols) {
      if (!p.active) continue;
      const vs = getVialStatus(p, todayKey);
      if (vs.isExpired) {
        alerts.push({
          protocol: p,
          reason: `Vial reconstituted ${vs.vialAgeDays} days ago (>28-day guideline). Consider replacing.`,
          severity: 'danger',
        });
      }
      if (vs.isLow) {
        alerts.push({
          protocol: p,
          reason: `Low vial inventory: ${vs.remainingDoses} ${vs.remainingDoses === 1 ? 'dose' : 'doses'} (${formatNumber(p.remainingMg, 2)} mg) remaining.`,
          severity: 'warn',
        });
      }
    }
    return alerts;
  }, [protocols, todayKey]);

  const formattedDate = today.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Active Protocols &amp; Daily Checklist
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {formattedDate}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {protocols.some((p) => p.active) && (
            <button
              id="btn-batch-log"
              type="button"
              onClick={onOpenBatchLog}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-teal-500 text-slate-700 dark:text-slate-200 text-sm font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <Layers className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              Log Multiple
            </button>
          )}
          <button
            id="btn-new-protocol"
            type="button"
            onClick={onOpenNewProtocol}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Protocol
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Today&apos;s Doses</span>
            <CalendarCheck2 className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {completedToday}
            <span className="text-sm font-medium text-slate-400"> / {todaySlots.length}</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {todaySlots.length === 0
              ? 'No doses scheduled today'
              : completedToday === todaySlots.length
              ? 'All scheduled doses logged'
              : `${todaySlots.length - completedToday} remaining today`}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Adherence Streak</span>
            <Flame className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {streakDays}
            <span className="text-xs font-medium text-slate-400 ml-1">days</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            30-day rate: <span className="font-mono font-semibold text-slate-600 dark:text-slate-300">{adherence30d}%</span>
          </div>
        </div>

        <div
          onClick={onNavigateToSites}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-500/60 rounded-2xl p-4 shadow-xs cursor-pointer transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Next Best Site</span>
            <Sparkles className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
            {nextSite ? nextSite.meta.shortLabel : 'None enabled'}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 truncate">
            {nextSite ? nextSite.meta.label : 'Enable zones in Body Map'}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Vial Alerts</span>
            <AlertTriangle className={`w-4 h-4 ${vialAlerts.length > 0 ? 'text-rose-500' : 'text-slate-400'}`} />
          </div>
          <div className={`mt-2 font-mono text-2xl font-bold tabular-nums ${vialAlerts.length > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'}`}>
            {vialAlerts.length}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {vialAlerts.length > 0 ? 'Action recommended' : 'All vials fresh & stocked'}
          </div>
        </div>
      </div>

      {/* Vial Inventory & Expiration Alerts */}
      {vialAlerts.length > 0 && (
        <div className="space-y-2">
          {vialAlerts.map((alert, idx) => (
            <div
              key={`${alert.protocol.id}-${idx}`}
              className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs ${
                alert.severity === 'danger'
                  ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-200'
                  : 'bg-amber-50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-200'
              }`}
            >
              <div className="flex items-start sm:items-center gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
                <div>
                  <span className="font-semibold">{alert.protocol.name}:</span> {alert.reason}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onReconstituteNewVial(alert.protocol.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-current/20 font-semibold hover:bg-white dark:hover:bg-slate-900 transition-colors shrink-0 self-start sm:self-auto cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Log New Vial
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Today's Doses Checklist */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Today&apos;s Doses
          </h2>
          <span className="text-xs font-mono text-slate-400">
            {completedToday}/{todaySlots.length} completed
          </span>
        </div>

        {todaySlots.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No doses scheduled for today. Create an active protocol or enjoy your rest day.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {todaySlots.map((slot) => {
              const isDone = Boolean(slot.logged);
              return (
                <div
                  key={`${slot.protocol.id}-${slot.slotIndex}`}
                  className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`mt-0.5 w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                        isDone
                          ? 'bg-emerald-500 text-white'
                          : 'border-2 border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      {isDone && <CheckCircle2 className="w-3.5 h-3.5" />}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-sm font-semibold ${
                            isDone
                              ? 'line-through text-slate-400 dark:text-slate-500'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {slot.protocol.name}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          {slot.slotLabel}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/50 font-mono text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                          {slot.logged
                            ? `${slot.logged.doseAmount} ${slot.logged.doseUnit} · ${formatNumber(slot.logged.syringeUnits, 1)} IU`
                            : `${slot.protocol.doseAmount} ${slot.protocol.doseUnit} · ${formatNumber(slot.protocol.syringeUnits, 1)} IU`}
                        </span>
                        <span className="text-[11px] text-slate-400">{slot.protocol.route}</span>
                      </div>

                      {isDone && slot.logged ? (
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-x-2">
                          <span>
                            Logged at{' '}
                            <span className="font-mono">
                              {new Date(slot.logged.timestamp).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </span>
                          <span>·</span>
                          <span>Site: {ZONE_MAP[slot.logged.siteId]?.label ?? slot.logged.siteId}</span>
                        </div>
                      ) : (
                        slot.protocol.notes && (
                          <div className="text-xs text-slate-400 mt-0.5 line-clamp-1">
                            {slot.protocol.notes}
                          </div>
                        )
                      )}
                    </div>
                  </div>

                  {isDone ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold self-start sm:self-auto">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Logged
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenLogModal(slot.protocol, slot.slotIndex, slot.slotLabel)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold shadow-xs transition-colors self-start sm:self-auto cursor-pointer"
                    >
                      <Syringe className="w-3.5 h-3.5" />
                      Log Dose
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Active Protocols Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Protocols &amp; Vial Inventory ({protocols.length})
          </h2>
        </div>

        {protocols.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-10 text-center space-y-3">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No peptide protocols configured yet.
            </p>
            <button
              type="button"
              onClick={onOpenNewProtocol}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Create Your First Protocol
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {protocols.map((p) => {
              const vs = getVialStatus(p, todayKey);
              return (
                <div
                  key={p.id}
                  className={`bg-white dark:bg-slate-900 border rounded-2xl p-5 shadow-xs flex flex-col justify-between gap-4 transition-opacity ${
                    p.active
                      ? 'border-slate-200 dark:border-slate-800'
                      : 'border-slate-200/60 dark:border-slate-800/60 opacity-65'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: p.color }}
                        />
                        <div>
                          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                            {p.name}
                            {!p.active && (
                              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-500">
                                Paused
                              </span>
                            )}
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {formatScheduleLabel(p)} · {p.route}
                          </p>
                        </div>
                      </div>

                      <div className="text-right font-mono">
                        <div className="text-sm font-bold text-teal-700 dark:text-teal-300">
                          {p.doseAmount} {p.doseUnit}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {formatNumber(p.syringeUnits, 1)} IU ({formatNumber(p.volumeMl, 3)} mL)
                        </div>
                      </div>
                    </div>

                    {/* Vial Inventory Progress */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-500 dark:text-slate-400">
                          Vial Inventory ({p.vialQuantityMg} mg / {p.bacWaterMl} mL BAC)
                        </span>
                        <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                          {vs.remainingDoses} / {vs.totalDoses} doses
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            vs.isLow ? 'bg-amber-500' : 'bg-teal-600'
                          }`}
                          style={{ width: `${vs.remainingPercent}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span className="font-mono">
                          {formatNumber(p.remainingMg, 2)} mg left
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 ${
                            vs.isExpired ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''
                          }`}
                        >
                          <Clock className="w-3 h-3" />
                          Reconstituted {vs.vialAgeDays}d ago {vs.isExpired ? '(>28d)' : ''}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800 gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenLogModal(p)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-950 text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <Syringe className="w-3.5 h-3.5" /> Log
                      </button>
                      <button
                        type="button"
                        onClick={() => onReconstituteNewVial(p.id)}
                        title="Reset vial inventory to full with today's reconstitution date"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition-colors cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" /> New Vial
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onToggleProtocolActive(p.id)}
                        title={p.active ? 'Pause protocol' : 'Resume protocol'}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {p.active ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditProtocol(p)}
                        title="Edit protocol"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteProtocol(p.id)}
                        title="Delete protocol"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
