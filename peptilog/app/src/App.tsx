import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Calculator,
  CalendarDays,
  Lock,
  Moon,
  Settings,
  Snowflake,
  Sparkles,
  Sun,
  UserCheck,
} from 'lucide-react';
import type {
  AppState,
  CalculatorPrefill,
  DoseAdjustment,
  DoseLog,
  InjectionZoneId,
  InventoryItem,
  Protocol,
  UserProfile,
} from './types';
import { toMg } from './utils/calculations';
import { doseAdjustmentId, toLocalDateKey } from './utils/schedule';
import { mergeUsersThreeWay } from './utils/syncMerge';
import {
  checkAddonHealth,
  fetchRemoteUsers,
  loadAppState,
  saveAppState,
  saveRemoteUsers,
  type ImportedData,
  type StorageMode,
} from './utils/storage';
import { BatchLogModal, type BatchLogEntry } from './components/BatchLogModal';
import { BodyMap } from './components/BodyMap';
import { CalculatorView } from './components/CalculatorView';
import { DashboardView } from './components/DashboardView';
import { HistoryView } from './components/HistoryView';
import { InventoryModal } from './components/InventoryModal';
import { InventoryView } from './components/InventoryView';
import { LogDoseModal } from './components/LogDoseModal';
import { ProtocolModal } from './components/ProtocolModal';
import { SettingsModal } from './components/SettingsModal';
import { SkipDoseModal, type SkipDoseTarget } from './components/SkipDoseModal';
import { UserSwitcher } from './components/UserSwitcher';

const MAX_CONFLICT_RETRIES = 3;

/** Records which scheduled day a deferred dose fulfils when it is logged on a different day. */
function scheduledDateKeyField(
  scheduledDateKey: string | undefined,
  timestamp: string
): { scheduledDateKey?: string } {
  if (!scheduledDateKey) return {};
  return scheduledDateKey === toLocalDateKey(new Date(timestamp)) ? {} : { scheduledDateKey };
}

function parseSyncedUsers(json: string): UserProfile[] {
  if (!json) return [];
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? (parsed as UserProfile[]) : [];
  } catch {
    return [];
  }
}

type TabId = 'dashboard' | 'calculator' | 'sites' | 'inventory' | 'history';

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Protocols', icon: Activity },
  { id: 'calculator', label: 'Calculator', icon: Calculator },
  { id: 'sites', label: 'Body Map', icon: UserCheck },
  { id: 'inventory', label: 'Storage', icon: Snowflake },
  { id: 'history', label: 'History', icon: CalendarDays },
];

export function App() {
  const [state, setState] = useState<AppState>(() => loadAppState());
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');
  const [storageMode, setStorageMode] = useState<StorageMode>('local');

  const usersRef = useRef<UserProfile[]>(state.users);
  const remoteEnabledRef = useRef(false);
  const remoteRevisionRef = useRef(0);
  const lastSyncedUsersJsonRef = useRef('');
  const syncInFlightRef = useRef(false);
  const syncPendingRef = useRef(false);

  useEffect(() => {
    usersRef.current = state.users;
  }, [state.users]);

  // Modals
  const [protocolModalOpen, setProtocolModalOpen] = useState(false);
  const [editingProtocol, setEditingProtocol] = useState<Protocol | null>(null);
  const [calculatorPrefill, setCalculatorPrefill] = useState<CalculatorPrefill | null>(null);

  const [inventoryModalOpen, setInventoryModalOpen] = useState(false);
  const [editingInventoryItem, setEditingInventoryItem] = useState<InventoryItem | null>(null);

  const [batchLogModalOpen, setBatchLogModalOpen] = useState(false);

  const [logModalTarget, setLogModalTarget] = useState<{
    protocol: Protocol;
    slotIndex?: number;
    slotLabel?: string;
    scheduledDateKey?: string;
  } | null>(null);
  const [skipTarget, setSkipTarget] = useState<SkipDoseTarget | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);

  const activeUser: UserProfile =
    state.users.find((u) => u.id === state.activeUserId) ?? state.users[0];

  const applyRemoteUsers = React.useCallback((remoteUsers: UserProfile[], revision: number) => {
    remoteRevisionRef.current = revision;
    lastSyncedUsersJsonRef.current = JSON.stringify(remoteUsers);
    setState((prev) => ({
      ...prev,
      users: remoteUsers,
      activeUserId: remoteUsers.some((u) => u.id === prev.activeUserId)
        ? prev.activeUserId
        : remoteUsers[0].id,
    }));
  }, []);

  const flushRemoteSave = React.useCallback(async () => {
    if (!remoteEnabledRef.current) return;
    if (syncInFlightRef.current) {
      syncPendingRef.current = true;
      return;
    }

    syncInFlightRef.current = true;
    let conflictRetries = 0;
    try {
      while (remoteEnabledRef.current) {
        const snapshotUsers = usersRef.current;
        const snapshotJson = JSON.stringify(snapshotUsers);
        if (snapshotJson === lastSyncedUsersJsonRef.current) {
          syncPendingRef.current = false;
          break;
        }

        syncPendingRef.current = false;
        const result = await saveRemoteUsers(snapshotUsers, remoteRevisionRef.current);

        if (result.status === 'ok') {
          remoteRevisionRef.current = result.revision;
          lastSyncedUsersJsonRef.current = snapshotJson;
          if (!syncPendingRef.current && JSON.stringify(usersRef.current) === snapshotJson) {
            break;
          }
        } else if (result.status === 'conflict') {
          // Another device saved first: re-apply this device's changes on top of the
          // newer server copy instead of discarding them, then save the merged result.
          conflictRetries += 1;
          const base = parseSyncedUsers(lastSyncedUsersJsonRef.current);
          const localAtConflict = usersRef.current;
          const merged = mergeUsersThreeWay(base, localAtConflict, result.users);
          remoteRevisionRef.current = result.revision;
          lastSyncedUsersJsonRef.current = JSON.stringify(result.users);
          usersRef.current = merged;
          setState((prev) => {
            const users =
              prev.users === localAtConflict
                ? merged
                : mergeUsersThreeWay(base, prev.users, result.users);
            return {
              ...prev,
              users,
              activeUserId: users.some((u) => u.id === prev.activeUserId)
                ? prev.activeUserId
                : users[0].id,
            };
          });
          if (conflictRetries >= MAX_CONFLICT_RETRIES) break;
        } else {
          break;
        }
      }
    } finally {
      syncInFlightRef.current = false;
    }
  }, []);

  // Detect Home Assistant add-on backend and hydrate/seed persistent /data storage
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const health = await checkAddonHealth();
      if (cancelled) return;
      if (!health.available) {
        setStorageMode('local');
        return;
      }
      if (!health.persistOnServer) {
        setStorageMode('ha-local');
        return;
      }
      setStorageMode('ha-server');
      const remote = await fetchRemoteUsers();
      if (cancelled) return;
      if (remote.status === 'ok') {
        remoteEnabledRef.current = true;
        applyRemoteUsers(remote.users, remote.revision);
      } else if (remote.status === 'empty') {
        remoteEnabledRef.current = true;
        remoteRevisionRef.current = 0;
        void flushRemoteSave();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyRemoteUsers, flushRemoteSave]);

  // Refresh user profiles when returning to this tab/device so stale tabs don't clobber new doses
  useEffect(() => {
    const refreshFromRemote = async () => {
      if (!remoteEnabledRef.current || syncInFlightRef.current) return;
      if (JSON.stringify(usersRef.current) !== lastSyncedUsersJsonRef.current) return;
      const remote = await fetchRemoteUsers();
      if (remote.status === 'ok' && remote.revision !== remoteRevisionRef.current) {
        applyRemoteUsers(remote.users, remote.revision);
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshFromRemote();
      }
    };
    window.addEventListener('focus', refreshFromRemote);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('focus', refreshFromRemote);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [applyRemoteUsers]);

  // Persist full state (including per-device theme & activeUserId) to localStorage and sync dark class
  useEffect(() => {
    saveAppState(state);
    const root = document.documentElement;
    if (state.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [state]);

  // Debounce and serialize user-profile persistence to Home Assistant /data
  useEffect(() => {
    if (!remoteEnabledRef.current) return;
    if (JSON.stringify(state.users) === lastSyncedUsersJsonRef.current) return;
    const timer = window.setTimeout(() => {
      void flushRemoteSave();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [state.users, flushRemoteSave]);

  const updateActiveUser = (updater: (user: UserProfile) => UserProfile) => {
    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === prev.activeUserId ? updater(u) : u
      ),
    }));
  };

  const toggleTheme = () => {
    setState((prev) => ({
      ...prev,
      theme: prev.theme === 'dark' ? 'light' : 'dark',
    }));
  };

  // User profile actions
  const handleSelectUser = (userId: string) => {
    setState((prev) => ({ ...prev, activeUserId: userId }));
  };

  const handleAddUser = (name: string, avatarColor: string) => {
    const newUser: UserProfile = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      avatarColor,
      protocols: [],
      logs: [],
      disabledSites: [],
      inventory: [],
      doseAdjustments: [],
      isSampleData: false,
    };
    setState((prev) => ({
      ...prev,
      users: [...prev.users, newUser],
      activeUserId: newUser.id,
    }));
  };

  const handleRenameUser = (userId: string, name: string, avatarColor: string) => {
    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === userId ? { ...u, name, avatarColor } : u
      ),
    }));
  };

  const handleDeleteUser = (userId: string) => {
    setState((prev) => {
      if (prev.users.length <= 1) return prev;
      const remaining = prev.users.filter((u) => u.id !== userId);
      const nextActiveId =
        prev.activeUserId === userId ? remaining[0].id : prev.activeUserId;
      return {
        ...prev,
        users: remaining,
        activeUserId: nextActiveId,
      };
    });
  };

  // Protocol & Log actions (scoped to activeUser)
  const handleSaveProtocol = (input: Omit<Protocol, 'id'> & { id?: string }) => {
    updateActiveUser((u) => {
      if (input.id) {
        return {
          ...u,
          protocols: u.protocols.map((p) =>
            p.id === input.id ? { ...input, id: input.id } : p
          ),
        };
      }
      const newProtocol: Protocol = {
        ...input,
        id: `proto-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      };
      return {
        ...u,
        protocols: [newProtocol, ...u.protocols],
      };
    });
    setActiveTab('dashboard');
  };

  const handleDeleteProtocol = (id: string) => {
    updateActiveUser((u) => ({
      ...u,
      protocols: u.protocols.filter((p) => p.id !== id),
      doseAdjustments: u.doseAdjustments.filter((a) => a.protocolId !== id),
    }));
  };

  const handleToggleProtocolActive = (id: string) => {
    updateActiveUser((u) => ({
      ...u,
      protocols: u.protocols.map((p) =>
        p.id === id ? { ...p, active: !p.active } : p
      ),
    }));
  };

  const handleReconstituteNewVial = (id: string) => {
    const todayKey = toLocalDateKey(new Date());
    updateActiveUser((u) => ({
      ...u,
      protocols: u.protocols.map((p) =>
        p.id === id
          ? { ...p, remainingMg: p.vialQuantityMg, reconstitutedDate: todayKey }
          : p
      ),
    }));
  };

  const handleConfirmLogDose = (payload: {
    protocol: Protocol;
    doseAmount: number;
    doseUnit: Protocol['doseUnit'];
    syringeUnits: number;
    volumeMl: number;
    siteId: InjectionZoneId;
    timestamp: string;
    slotIndex?: number;
    scheduledDateKey?: string;
    notes?: string;
  }) => {
    const {
      protocol,
      doseAmount,
      doseUnit,
      syringeUnits,
      volumeMl,
      siteId,
      timestamp,
      slotIndex,
      scheduledDateKey,
      notes,
    } = payload;
    const doseMg = toMg(doseAmount, doseUnit);

    const newLog: DoseLog = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      protocolId: protocol.id,
      protocolName: protocol.name,
      doseAmount,
      doseUnit,
      syringeUnits,
      volumeMl,
      route: protocol.route,
      siteId,
      timestamp,
      slotIndex,
      ...scheduledDateKeyField(scheduledDateKey, timestamp),
      notes,
    };

    const logDateKey = toLocalDateKey(new Date(timestamp));

    updateActiveUser((u) => ({
      ...u,
      logs: [newLog, ...u.logs],
      protocols: u.protocols.map((p) => {
        if (p.id !== protocol.id) return p;
        // Only deduct from the current vial if the logged dose is on/after its reconstitution date
        if (logDateKey < p.reconstitutedDate) return p;
        return {
          ...p,
          remainingMg: Math.max(0, Number((p.remainingMg - doseMg).toFixed(6))),
        };
      }),
    }));
  };

  const handleConfirmBatchLog = (entries: BatchLogEntry[]) => {
    if (entries.length === 0) return;

    const nowMs = Date.now();
    const newLogs: DoseLog[] = entries.map((entry, idx) => ({
      id: `log-${nowMs}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      protocolId: entry.protocol.id,
      protocolName: entry.protocol.name,
      doseAmount: entry.doseAmount,
      doseUnit: entry.doseUnit,
      syringeUnits: entry.syringeUnits,
      volumeMl: entry.volumeMl,
      route: entry.protocol.route,
      siteId: entry.siteId,
      timestamp: entry.timestamp,
      slotIndex: entry.slotIndex,
      ...scheduledDateKeyField(entry.scheduledDateKey, entry.timestamp),
      notes: entry.notes,
    }));

    updateActiveUser((u) => {
      // Sum deductions per protocol only for doses on/after that protocol's reconstitutedDate
      const deductions = new Map<string, number>();
      for (const entry of entries) {
        const proto = u.protocols.find((p) => p.id === entry.protocol.id);
        if (!proto) continue;
        const logDateKey = toLocalDateKey(new Date(entry.timestamp));
        if (logDateKey < proto.reconstitutedDate) continue;
        const doseMg = toMg(entry.doseAmount, entry.doseUnit);
        deductions.set(proto.id, (deductions.get(proto.id) ?? 0) + doseMg);
      }

      return {
        ...u,
        logs: [...newLogs, ...u.logs],
        protocols: u.protocols.map((p) => {
          const deduct = deductions.get(p.id);
          if (!deduct) return p;
          return {
            ...p,
            remainingMg: Math.max(0, Number((p.remainingMg - deduct).toFixed(6))),
          };
        }),
      };
    });
  };

  const handleDeleteLog = (logId: string) => {
    updateActiveUser((u) => {
      const target = u.logs.find((l) => l.id === logId);
      if (!target) return u;

      const doseMg = toMg(target.doseAmount, target.doseUnit);
      const logDateKey = toLocalDateKey(new Date(target.timestamp));

      return {
        ...u,
        logs: u.logs.filter((l) => l.id !== logId),
        protocols: u.protocols.map((p) => {
          if (p.id !== target.protocolId) return p;
          // Only restore to the current vial if the deleted dose belonged to it
          if (logDateKey < p.reconstitutedDate) return p;
          return {
            ...p,
            remainingMg: Math.min(
              p.vialQuantityMg,
              Number((p.remainingMg + doseMg).toFixed(6))
            ),
          };
        }),
      };
    });
  };

  // Skip / defer scheduled doses
  const upsertDoseAdjustment = (
    target: SkipDoseTarget,
    build: (existing: DoseAdjustment | undefined) => Omit<
      DoseAdjustment,
      'id' | 'protocolId' | 'dateKey' | 'slotIndex' | 'createdAt'
    >
  ) => {
    const id = doseAdjustmentId(target.protocol.id, target.scheduledDateKey, target.slotIndex);
    updateActiveUser((u) => {
      const existing = u.doseAdjustments.find((a) => a.id === id);
      const next: DoseAdjustment = {
        id,
        protocolId: target.protocol.id,
        dateKey: target.scheduledDateKey,
        slotIndex: target.slotIndex,
        createdAt: new Date().toISOString(),
        ...build(existing),
      };
      return {
        ...u,
        doseAdjustments: existing
          ? u.doseAdjustments.map((a) => (a.id === id ? next : a))
          : [...u.doseAdjustments, next],
      };
    });
  };

  const handleDeferDose = (target: SkipDoseTarget, deferredUntil: string) => {
    upsertDoseAdjustment(target, () => ({ kind: 'deferred', deferredUntil }));
  };

  const handleSkipDose = (target: SkipDoseTarget, reason?: string) => {
    const todayKey = toLocalDateKey(new Date());
    upsertDoseAdjustment(target, (existing) => {
      // Skipping a dose on the day it was deferred to keeps that date, so it stays listed
      // (as skipped) on that day's checklist and Undo can restore the deferral.
      const keepDeferredUntil =
        existing?.kind === 'deferred' &&
        existing.deferredUntil &&
        toLocalDateKey(new Date(existing.deferredUntil)) <= todayKey
          ? existing.deferredUntil
          : undefined;
      return {
        kind: 'skipped',
        ...(keepDeferredUntil ? { deferredUntil: keepDeferredUntil } : {}),
        ...(reason ? { reason } : {}),
      };
    });
  };

  const handleUndoDoseAdjustment = (adjustmentId: string) => {
    updateActiveUser((u) => ({
      ...u,
      doseAdjustments: u.doseAdjustments.flatMap((a): DoseAdjustment[] => {
        if (a.id !== adjustmentId) return [a];
        // Undoing a skip of a deferred dose restores the deferral
        if (a.kind === 'skipped' && a.deferredUntil) {
          return [{ ...a, kind: 'deferred', reason: undefined }];
        }
        return [];
      }),
    }));
  };

  const handleToggleDisableSite = (siteId: InjectionZoneId) => {
    updateActiveUser((u) => {
      const exists = u.disabledSites.includes(siteId);
      return {
        ...u,
        disabledSites: exists
          ? u.disabledSites.filter((s) => s !== siteId)
          : [...u.disabledSites, siteId],
      };
    });
  };

  // Cold Storage Inventory actions
  const handleSaveInventoryItem = (
    input: Omit<InventoryItem, 'id' | 'updatedAt'> & { id?: string }
  ) => {
    const nowIso = new Date().toISOString();
    updateActiveUser((u) => {
      if (input.id) {
        return {
          ...u,
          inventory: u.inventory.map((it) =>
            it.id === input.id ? { ...input, id: input.id, updatedAt: nowIso } : it
          ),
        };
      }
      const newItem: InventoryItem = {
        ...input,
        id: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        updatedAt: nowIso,
      };
      return {
        ...u,
        inventory: [newItem, ...u.inventory],
      };
    });
  };

  const handleDeleteInventoryItem = (id: string) => {
    updateActiveUser((u) => ({
      ...u,
      inventory: u.inventory.filter((it) => it.id !== id),
    }));
  };

  const handleAdjustInventoryQuantity = (id: string, delta: number) => {
    const nowIso = new Date().toISOString();
    updateActiveUser((u) => ({
      ...u,
      inventory: u.inventory.map((it) =>
        it.id === id
          ? { ...it, quantity: Math.max(0, it.quantity + delta), updatedAt: nowIso }
          : it
      ),
    }));
  };

  const handlePullToFridge = (item: InventoryItem) => {
    if (item.quantity <= 0) return;
    const todayKey = toLocalDateKey(new Date());
    const nowIso = new Date().toISOString();

    updateActiveUser((u) => {
      const updated = u.inventory.map((it) =>
        it.id === item.id
          ? { ...it, quantity: Math.max(0, it.quantity - 1), updatedAt: nowIso }
          : it
      );
      const fridgeItem: InventoryItem = {
        id: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: item.name,
        form: 'reconstituted',
        location: 'fridge',
        quantity: 1,
        strengthAmount: item.strengthAmount,
        strengthUnit: item.strengthUnit,
        batchNumber: item.batchNumber,
        vendor: item.vendor,
        expirationDate: item.expirationDate,
        reconstitutedDate: todayKey,
        notes: `Pulled from freezer on ${todayKey}`,
        updatedAt: nowIso,
      };
      return {
        ...u,
        inventory: [fridgeItem, ...updated],
      };
    });
  };

  const handleClearActiveUserData = () => {
    updateActiveUser((u) => ({
      ...u,
      protocols: [],
      logs: [],
      disabledSites: [],
      inventory: [],
      doseAdjustments: [],
      isSampleData: false,
    }));
  };

  const handleImportData = (data: ImportedData) => {
    if (data.kind === 'multi') {
      setState((prev) => ({
        ...prev,
        users: data.users,
        activeUserId: data.activeUserId,
      }));
    } else {
      updateActiveUser((u) => ({
        ...u,
        protocols: data.protocols,
        logs: data.logs,
        disabledSites: data.disabledSites,
        // Legacy single-user backups carry no skip/defer data and replace all protocols
        doseAdjustments: [],
        isSampleData: false,
      }));
    }
  };

  const handleSaveFromCalculator = (prefill: CalculatorPrefill) => {
    setEditingProtocol(null);
    setCalculatorPrefill(prefill);
    setProtocolModalOpen(true);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0b1120] text-slate-900 dark:text-slate-100">
      {/* Top Clinical Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          {/* Brand */}
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-teal-600 flex items-center justify-center text-white font-mono font-bold text-sm shadow-xs">
              PL
            </div>
            <div>
              <div className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-none">
                PepiLog
              </div>
              <div className="hidden sm:flex items-center gap-1 text-[10px] font-medium text-slate-400 mt-0.5">
                <Lock className="w-2.5 h-2.5 text-teal-600 dark:text-teal-400" />
                <span>{storageMode === 'ha-server' ? 'HA Local Sync' : 'Local-Only Privacy'}</span>
              </div>
            </div>
          </div>

          {/* Desktop Navigation Tabs */}
          <nav className="hidden md:flex items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  id={`nav-${item.id}`}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right Utility Controls */}
          <div className="flex items-center gap-2">
            <UserSwitcher
              users={state.users}
              activeUser={activeUser}
              onSelectUser={handleSelectUser}
              onAddUser={handleAddUser}
              onRenameUser={handleRenameUser}
              onDeleteUser={handleDeleteUser}
            />
            <button
              id="btn-theme-toggle"
              type="button"
              onClick={toggleTheme}
              title={state.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {state.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              id="btn-open-settings"
              type="button"
              onClick={() => setSettingsOpen(true)}
              title="Backup, Export & Data Settings"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Settings className="w-4 h-4" />
              <span className="hidden sm:inline">Data</span>
            </button>
          </div>
        </div>
      </header>

      {/* Sample Data Banner */}
      {activeUser.isSampleData && (
        <div className="bg-teal-50 dark:bg-teal-950/50 border-b border-teal-200/80 dark:border-teal-800/60">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-teal-900 dark:text-teal-200">
              <Sparkles className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
              <span>
                <strong>Sample Data Loaded:</strong> Viewing 2 demo protocols, cold storage vials, and 10 days of sample logs for {activeUser.name}.
              </span>
            </div>
            <button
              id="btn-clear-sample-data"
              type="button"
              onClick={handleClearActiveUserData}
              className="px-3 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-semibold transition-colors self-start sm:self-auto shrink-0 cursor-pointer"
            >
              Clear Sample Data
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-10">
        {activeTab === 'dashboard' && (
          <DashboardView
            protocols={activeUser.protocols}
            logs={activeUser.logs}
            disabledSites={activeUser.disabledSites}
            onOpenNewProtocol={() => {
              setEditingProtocol(null);
              setCalculatorPrefill(null);
              setProtocolModalOpen(true);
            }}
            onEditProtocol={(p) => {
              setEditingProtocol(p);
              setCalculatorPrefill(null);
              setProtocolModalOpen(true);
            }}
            onDeleteProtocol={handleDeleteProtocol}
            onToggleProtocolActive={handleToggleProtocolActive}
            onReconstituteNewVial={handleReconstituteNewVial}
            doseAdjustments={activeUser.doseAdjustments}
            onOpenLogModal={(protocol, slotIndex, slotLabel, scheduledDateKey) =>
              setLogModalTarget({ protocol, slotIndex, slotLabel, scheduledDateKey })
            }
            onOpenSkipDialog={setSkipTarget}
            onUndoDoseAdjustment={handleUndoDoseAdjustment}
            onOpenBatchLog={() => setBatchLogModalOpen(true)}
            onNavigateToSites={() => setActiveTab('sites')}
          />
        )}

        {activeTab === 'calculator' && (
          <CalculatorView onSaveToProtocol={handleSaveFromCalculator} />
        )}

        {activeTab === 'sites' && (
          <BodyMap
            logs={activeUser.logs}
            disabledSites={activeUser.disabledSites}
            onToggleDisableSite={handleToggleDisableSite}
          />
        )}

        {activeTab === 'inventory' && (
          <InventoryView
            items={activeUser.inventory}
            onAddItem={() => {
              setEditingInventoryItem(null);
              setInventoryModalOpen(true);
            }}
            onEditItem={(item) => {
              setEditingInventoryItem(item);
              setInventoryModalOpen(true);
            }}
            onDeleteItem={handleDeleteInventoryItem}
            onAdjustQuantity={handleAdjustInventoryQuantity}
            onPullToFridge={handlePullToFridge}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            protocols={activeUser.protocols}
            logs={activeUser.logs}
            doseAdjustments={activeUser.doseAdjustments}
            userName={activeUser.name}
            onDeleteLog={handleDeleteLog}
          />
        )}
      </main>

      {/* Subtle Clinical Disclaimer Footer */}
      <footer className="border-t border-slate-200/80 dark:border-slate-800/80 bg-white/60 dark:bg-slate-900/40 pb-20 md:pb-5">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-400 dark:text-slate-500">
          <p>
            PepiLog is for personal record-keeping and educational calculation purposes only and does not constitute medical advice, diagnosis, or treatment. Always consult a qualified healthcare professional.
          </p>
          <span className="shrink-0 font-mono">
            {storageMode === 'ha-server'
              ? 'Synced to Home Assistant (/data)'
              : 'Stored locally in browser'}
          </span>
        </div>
      </footer>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md">
        <div className="grid grid-cols-5 h-16">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-1 text-[10px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'text-teal-600 dark:text-teal-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals */}
      <ProtocolModal
        isOpen={protocolModalOpen}
        onClose={() => {
          setProtocolModalOpen(false);
          setEditingProtocol(null);
          setCalculatorPrefill(null);
        }}
        onSave={handleSaveProtocol}
        editingProtocol={editingProtocol}
        prefill={calculatorPrefill}
      />

      <InventoryModal
        isOpen={inventoryModalOpen}
        onClose={() => {
          setInventoryModalOpen(false);
          setEditingInventoryItem(null);
        }}
        editingItem={editingInventoryItem}
        onSave={handleSaveInventoryItem}
      />

      <LogDoseModal
        isOpen={Boolean(logModalTarget)}
        onClose={() => setLogModalTarget(null)}
        protocol={logModalTarget?.protocol ?? null}
        slotIndex={logModalTarget?.slotIndex}
        slotLabel={logModalTarget?.slotLabel}
        scheduledDateKey={logModalTarget?.scheduledDateKey}
        logs={activeUser.logs}
        disabledSites={activeUser.disabledSites}
        onConfirm={handleConfirmLogDose}
      />

      <BatchLogModal
        isOpen={batchLogModalOpen}
        onClose={() => setBatchLogModalOpen(false)}
        protocols={activeUser.protocols}
        logs={activeUser.logs}
        doseAdjustments={activeUser.doseAdjustments}
        disabledSites={activeUser.disabledSites}
        onConfirmBatch={handleConfirmBatchLog}
      />

      <SkipDoseModal
        target={skipTarget}
        onClose={() => setSkipTarget(null)}
        onDefer={handleDeferDose}
        onSkip={handleSkipDose}
      />

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        state={state}
        activeUser={activeUser}
        storageMode={storageMode}
        onImportData={handleImportData}
        onClearActiveUserData={handleClearActiveUserData}
      />
    </div>
  );
}

export default App;
