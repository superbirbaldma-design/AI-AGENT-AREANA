import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, Play, Sliders, Swords } from 'lucide-react';
import { ArenaView } from './components/ArenaView';
import { DashboardView } from './components/DashboardView';
import { PowersWorkshop } from './components/PowersWorkshop';
import { TitleScreen } from './components/TitleScreen';
import { soundEngine } from './game/audio';
import { PRESET_POWERS } from './game/presets';
import type {
  AgentConfig,
  BattleAnalysis,
  BattleRecord,
  PowerDefinition,
  SideId,
  TacticalPlan,
} from './game/types';
import {
  getAllPowers,
  loadBattleHistory,
  loadConfigs,
  loadCustomPowers,
  saveBattleHistory,
  saveConfigs,
  saveCustomPowers,
} from './services/storage';

type TabId = 'arena' | 'powers' | 'dashboard';

export default function App() {
  const shouldAutoStart =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const [entered, setEntered] = useState(shouldAutoStart);
  const [activeTab, setActiveTab] = useState<TabId>('arena');
  const [autoStartSignal, setAutoStartSignal] = useState(shouldAutoStart ? 1 : 0);
  const [muted, setMuted] = useState(false);

  const [configs, setConfigs] = useState<Record<SideId, AgentConfig>>(() => loadConfigs());
  const [customPowers, setCustomPowers] = useState<PowerDefinition[]>(() => loadCustomPowers());
  const [history, setHistory] = useState<BattleRecord[]>(() => loadBattleHistory());

  const allPowers = useMemo(() => getAllPowers(customPowers), [customPowers]);

  const solarisWins = useMemo(
    () => history.filter((b) => b.winner === 'solaris').length,
    [history]
  );
  const vesperWins = useMemo(
    () => history.filter((b) => b.winner === 'vesper').length,
    [history]
  );

  const syncBodyState = useCallback((state: 'title' | 'playing' | 'paused' | 'gameover') => {
    if (typeof document !== 'undefined') {
      document.body.dataset.state = state;
    }
  }, []);

  useEffect(() => {
    if (!entered) {
      syncBodyState('title');
    } else if (activeTab !== 'arena') {
      syncBodyState('playing');
    }
  }, [entered, activeTab, syncBodyState]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      return next;
    });
  }, []);

  const handleStartNewBattle = useCallback(() => {
    soundEngine.unlock();
    setEntered(true);
    setActiveTab('arena');
    setAutoStartSignal((n) => n + 1);
    syncBodyState('playing');
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }, [syncBodyState]);

  const handleOpenTab = useCallback((tab: TabId) => {
    setEntered(true);
    setActiveTab(tab);
  }, []);

  const handleUpdateConfig = useCallback((side: SideId, patch: Partial<AgentConfig>) => {
    setConfigs((prev) => {
      const next = {
        ...prev,
        [side]: { ...prev[side], ...patch },
      };
      saveConfigs(next);
      return next;
    });
  }, []);

  const handleAssignPower = useCallback((side: SideId, slotIndex: number, powerId: string) => {
    setConfigs((prev) => {
      const currentIds = [...prev[side].powerIds] as [string, string, string];
      const existingIdx = currentIds.indexOf(powerId);
      if (existingIdx !== -1 && existingIdx !== slotIndex) {
        // Swap positions so no duplicate power is forced into two slots
        const temp = currentIds[slotIndex];
        currentIds[slotIndex] = powerId;
        currentIds[existingIdx] = temp;
      } else {
        currentIds[slotIndex] = powerId;
      }
      const next = {
        ...prev,
        [side]: { ...prev[side], powerIds: currentIds },
      };
      saveConfigs(next);
      return next;
    });
  }, []);

  const handleUpdatePlan = useCallback((side: SideId, plan: TacticalPlan) => {
    setConfigs((prev) => {
      const next = {
        ...prev,
        [side]: { ...prev[side], tacticalPlan: plan },
      };
      saveConfigs(next);
      return next;
    });
  }, []);

  const handleAddPower = useCallback((power: PowerDefinition) => {
    setCustomPowers((prev) => {
      const next = [power, ...prev];
      saveCustomPowers(next);
      return next;
    });
  }, []);

  const handleDeleteCustomPower = useCallback((powerId: string) => {
    setCustomPowers((prev) => {
      const next = prev.filter((p) => p.id !== powerId);
      saveCustomPowers(next);
      return next;
    });
    // Replace any equipped reference with a clean preset power
    setConfigs((prev) => {
      const fallbackId = PRESET_POWERS[0].id;
      const cleanIds = (ids: [string, string, string]): [string, string, string] =>
        ids.map((id, i) => (id === powerId ? PRESET_POWERS[i % PRESET_POWERS.length].id || fallbackId : id)) as [
          string,
          string,
          string,
        ];
      const next = {
        solaris: { ...prev.solaris, powerIds: cleanIds(prev.solaris.powerIds) },
        vesper: { ...prev.vesper, powerIds: cleanIds(prev.vesper.powerIds) },
      };
      saveConfigs(next);
      return next;
    });
  }, []);

  const handleBattleComplete = useCallback((record: BattleRecord) => {
    setHistory((prev) => {
      const next = [record, ...prev];
      saveBattleHistory(next);
      return next;
    });
  }, []);

  const handleUpdateRecordAnalysis = useCallback((battleId: string, analysis: BattleAnalysis) => {
    setHistory((prev) => {
      const next = prev.map((b) => (b.id === battleId ? { ...b, analysis } : b));
      saveBattleHistory(next);
      return next;
    });
  }, []);

  const handleClearHistory = useCallback(() => {
    setHistory([]);
    saveBattleHistory([]);
  }, []);

  if (!entered) {
    return (
      <TitleScreen
        configs={configs}
        powers={allPowers}
        totalBattles={history.length}
        solarisWins={solarisWins}
        vesperWins={vesperWins}
        onStart={handleStartNewBattle}
        onOpenPowers={() => handleOpenTab('powers')}
        onOpenDashboard={() => handleOpenTab('dashboard')}
      />
    );
  }

  return (
    <div className="min-h-dvh bg-[#F4F3EF] text-[#17171A] flex flex-col">
      {/* Desktop 3-zone top bar / Compact mobile top bar (48px) */}
      <header className="sticky top-0 z-30 h-12 lg:h-16 bg-[#F4F3EF]/96 border-b border-black/8">
        <div className="h-full max-w-[1360px] mx-auto px-4 sm:px-6 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => {
              setEntered(false);
              syncBodyState('title');
            }}
            className="font-display font-bold text-lg tracking-tight text-[#17171A] whitespace-nowrap shrink-0 cursor-pointer hover:opacity-75 transition-opacity"
          >
            Solstice Arena
          </button>

          <nav className="hidden lg:flex items-center gap-7 text-sm font-medium" aria-label="Primary">
            {(
              [
                { id: 'arena', label: 'Arena' },
                { id: 'powers', label: 'Powers' },
                { id: 'dashboard', label: 'Dashboard' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                  activeTab === item.id
                    ? 'text-[#17171A] border-[#17171A]'
                    : 'text-[#5C5C66] border-transparent hover:text-[#17171A]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={handleStartNewBattle}
              className="min-h-[34px] lg:min-h-[40px] px-3.5 lg:px-4 rounded-xl bg-[#17171A] text-white text-xs font-semibold flex items-center gap-1.5 hover:bg-[#2A2A2F] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play size={13} fill="currentColor" />
              New Duel
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full">
        {activeTab === 'arena' && (
          <ArenaView
            configs={configs}
            powers={allPowers}
            autoStartSignal={autoStartSignal}
            muted={muted}
            onToggleMute={handleToggleMute}
            onUpdatePlan={handleUpdatePlan}
            onBattleComplete={handleBattleComplete}
            onUpdateRecordAnalysis={handleUpdateRecordAnalysis}
            onNavigate={setActiveTab}
            onSyncBodyState={syncBodyState}
          />
        )}
        {activeTab === 'powers' && (
          <PowersWorkshop
            configs={configs}
            powers={allPowers}
            onUpdateConfig={handleUpdateConfig}
            onAssignPower={handleAssignPower}
            onAddPower={handleAddPower}
            onDeleteCustomPower={handleDeleteCustomPower}
            onStartBattle={handleStartNewBattle}
          />
        )}
        {activeTab === 'dashboard' && (
          <DashboardView
            configs={configs}
            powers={allPowers}
            history={history}
            onClearHistory={handleClearHistory}
            onUpdateRecordAnalysis={handleUpdateRecordAnalysis}
            onStartBattle={handleStartNewBattle}
          />
        )}
      </main>

      {/* iOS-native bottom tab bar on mobile/tablet (< lg), 64px height */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 pb-safe bg-white/98 border-t border-black/10 grid grid-cols-3"
        aria-label="Mobile navigation"
      >
        {(
          [
            { id: 'arena', label: 'Arena', icon: Swords },
            { id: 'powers', label: 'Powers', icon: Sliders },
            { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                active ? 'text-[#17171A]' : 'text-[#5C5C66]'
              }`}
            >
              <Icon size={20} strokeWidth={active ? 2.4 : 1.9} />
              <span className="text-[11px] font-medium tracking-tight">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
