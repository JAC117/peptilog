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
  DoseLog,
  InjectionZoneId,
  InventoryItem,
  Protocol,
  UserProfile,
} from './types';
import { toMg } from './utils/calculations';
import { toLocalDateKey } from './utils/schedule';
import {
  fetchRemoteState,
  loadAppState,
  saveAppState,
  saveRemoteState,
  type ImportedData,
} from './utils/storage';
import { BodyMap } from './components/BodyMap';
import { CalculatorView } from './components/CalculatorView';
import { DashboardView } from './components/DashboardView';
import { HistoryView } from './components/HistoryView';
import { InventoryModal } from './components/InventoryModal';
import { InventoryView } from './components/InventoryView';
import { LogDoseModal } from './components/LogDoseModal';
import { ProtocolModal } from './components/ProtocolModal';
import { SettingsModal } from './components/SettingsModal';
import { UserSwitcher } from './components/UserSwitcher';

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
  const remoteHydratedRef = useRef(false);

  // Modals
  const [protocolModalOpen, setProtocolModalOpen] = useState(false);
  const [editingProtocol, setEditingProtocol] = useState<Protocol | null>(null);
  const [calculatorPrefill, setCalculatorPrefill] = useState<CalculatorPrefill | null>(null);

  const [inventoryModalOpen, setInventoryModalOpen] = useState(false);
  const [editingInventoryItem, setEditingInventoryItem] = useState<InventoryItem | null>(null);

  const [logModalTarget, setLogModalTarget] = useState<{
    protocol: Protocol;
    slotIndex?: number;
    slotLabel?: string;
  } | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);

  const activeUser: UserProfile =
    state.users.find((u) => u.id === state.activeUserId) ?? state.users[0];

  // Hydrate from Home Assistant add-on persistent /data storage if available
  useEffect(() => {
    let cancelled = false;
    fetchRemoteState().then((remote) => {
      if (cancelled) return;
      remoteHydratedRef.current = true;
      if (remote) {
        setState(remote);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist to localStorage (+ Home Assistant /data API) and sync dark class on <html>
  useEffect(() => {
    saveAppState(state);
    if (remoteHydratedRef.current) {
      void saveRemoteState(state);
    }
    const root = document.documentElement;
    if (state.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [state]);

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
      notes,
    };

    updateActiveUser((u) => ({
      ...u,
      logs: [newLog, ...u.logs],
      protocols: u.protocols.map((p) =>
        p.id === protocol.id
          ? { ...p, remainingMg: Math.max(0, Number((p.remainingMg - doseMg).toFixed(4))) }
          : p
      ),
    }));
  };

  const handleDeleteLog = (logId: string) => {
    updateActiveUser((u) => ({
      ...u,
      logs: u.logs.filter((l) => l.id !== logId),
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
                PeptiLog
              </div>
              <div className="hidden sm:flex items-center gap-1 text-[10px] font-medium text-slate-400 mt-0.5">
                <Lock className="w-2.5 h-2.5 text-teal-600 dark:text-teal-400" />
                <span>Local-Only Privacy</span>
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
            onOpenLogModal={(protocol, slotIndex, slotLabel) =>
              setLogModalTarget({ protocol, slotIndex, slotLabel })
            }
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
            onDeleteLog={handleDeleteLog}
          />
        )}
      </main>

      {/* Subtle Clinical Disclaimer Footer */}
      <footer className="border-t border-slate-200/80 dark:border-slate-800/80 bg-white/60 dark:bg-slate-900/40 pb-20 md:pb-5">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-400 dark:text-slate-500">
          <p>
            PeptiLog is for personal record-keeping and educational calculation purposes only and does not constitute medical advice, diagnosis, or treatment. Always consult a qualified healthcare professional.
          </p>
          <span className="shrink-0 font-mono">Stored locally in browser</span>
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
        logs={activeUser.logs}
        disabledSites={activeUser.disabledSites}
        onConfirm={handleConfirmLogDose}
      />

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        state={state}
        activeUser={activeUser}
        onImportData={handleImportData}
        onClearActiveUserData={handleClearActiveUserData}
      />
    </div>
  );
}

export default App;
