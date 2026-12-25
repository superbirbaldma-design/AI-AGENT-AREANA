import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Brain,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  Zap,
  BarChart3,
  Sliders,
} from 'lucide-react';
import { buildBattleRecord, createSimulation, stepSimulation, triggerUserSurge } from '../game/engine';
import { soundEngine } from '../game/audio';
import { DOCTRINE_PROFILES } from '../game/presets';
import { ArenaRenderer } from '../game/renderer';
import type {
  AgentConfig,
  BattleAnalysis,
  BattleLogEntry,
  BattlePhase,
  BattleRecord,
  PowerDefinition,
  SideId,
  TacticalPlan,
} from '../game/types';
import { requestBattleAnalysis, requestTacticalPlan } from '../services/aiClient';
import { FactionCrest } from './FactionCrest';

interface FighterHudSnapshot {
  hp: number;
  maxHp: number;
  ghostHp: number;
  shield: number;
  energy: number;
  maxEnergy: number;
  stunTimer: number;
  damageDealt: number;
  powersCast: number;
  cooldowns: Record<string, number>;
  activeCastName: string | null;
}

interface ArenaHudSnapshot {
  phase: BattlePhase;
  elapsed: number;
  winner: SideId | 'draw' | null;
  winReason: 'ko' | 'timeout' | null;
  solaris: FighterHudSnapshot;
  vesper: FighterHudSnapshot;
  logs: BattleLogEntry[];
}

interface ArenaViewProps {
  configs: Record<SideId, AgentConfig>;
  powers: PowerDefinition[];
  autoStartSignal: number;
  muted: boolean;
  onToggleMute: () => void;
  onUpdatePlan: (side: SideId, plan: TacticalPlan) => void;
  onBattleComplete: (record: BattleRecord) => void;
  onUpdateRecordAnalysis: (battleId: string, analysis: BattleAnalysis) => void;
  onNavigate: (tab: 'arena' | 'powers' | 'dashboard') => void;
  onSyncBodyState: (state: 'playing' | 'paused' | 'gameover') => void;
}

function makeHudSnapshot(sim: ReturnType<typeof createSimulation>): ArenaHudSnapshot {
  const toFighterSnap = (side: SideId): FighterHudSnapshot => {
    const f = sim.fighters[side];
    return {
      hp: Math.round(f.hp),
      maxHp: f.maxHp,
      ghostHp: Math.round(f.ghostHp),
      shield: Math.round(f.shield),
      energy: Math.round(f.energy),
      maxEnergy: f.maxEnergy,
      stunTimer: f.stunTimer,
      damageDealt: Math.round(f.damageDealt),
      powersCast: f.powersCast,
      cooldowns: { ...f.cooldowns },
      activeCastName: f.activeCast && !f.activeCast.resolved ? f.activeCast.powerName : null,
    };
  };

  return {
    phase: sim.phase,
    elapsed: sim.elapsed,
    winner: sim.winner,
    winReason: sim.winReason,
    solaris: toFighterSnap('solaris'),
    vesper: toFighterSnap('vesper'),
    logs: [...sim.logs].reverse().slice(0, 18),
  };
}

export function ArenaView({
  configs,
  powers,
  autoStartSignal,
  muted,
  onToggleMute,
  onUpdatePlan,
  onBattleComplete,
  onUpdateRecordAnalysis,
  onNavigate,
  onSyncBodyState,
}: ArenaViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef(createSimulation(configs, powers, Date.now() & 0xfffff));
  const rendererRef = useRef(new ArenaRenderer());
  const pausedRef = useRef(false);
  const speedRef = useRef<1 | 2 | 4>(1);
  const finishedRecordedRef = useRef(false);

  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [hud, setHud] = useState<ArenaHudSnapshot>(() => makeHudSnapshot(simRef.current));
  const [lastRecord, setLastRecord] = useState<BattleRecord | null>(null);

  const [tacticsLoading, setTacticsLoading] = useState(false);
  const [tacticsError, setTacticsError] = useState<string | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const onBattleCompleteRef = useRef(onBattleComplete);
  onBattleCompleteRef.current = onBattleComplete;
  const onSyncBodyStateRef = useRef(onSyncBodyState);
  onSyncBodyStateRef.current = onSyncBodyState;

  const startFreshBattle = useCallback((unlockAudio = false) => {
    if (unlockAudio) soundEngine.unlock();
    const fresh = createSimulation(configs, powers, (Date.now() + Math.floor(Math.random() * 9999)) >>> 0);
    fresh.phase = 'fighting';
    simRef.current = fresh;
    rendererRef.current.resetEffects();
    pausedRef.current = false;
    finishedRecordedRef.current = false;
    setPaused(false);
    setLastRecord(null);
    setAnalysisError(null);
    setHud(makeHudSnapshot(fresh));
    onSyncBodyStateRef.current('playing');
  }, [configs, powers]);

  // Reset and start immediately whenever autoStartSignal increments
  useEffect(() => {
    startFreshBattle(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStartSignal]);

  // Keep simulation config tactical plans synced without restarting
  useEffect(() => {
    simRef.current.configs.solaris.tacticalPlan = configs.solaris.tacticalPlan;
    simRef.current.configs.vesper.tacticalPlan = configs.vesper.tacticalPlan;
  }, [configs.solaris.tacticalPlan, configs.vesper.tacticalPlan]);

  // Sync paused state
  const togglePause = useCallback(() => {
    if (simRef.current.phase === 'finished') return;
    soundEngine.unlock();
    const next = !pausedRef.current;
    pausedRef.current = next;
    setPaused(next);
    onSyncBodyStateRef.current(next ? 'paused' : 'playing');
  }, []);

  const handleSpeedChange = useCallback((nextSpeed: 1 | 2 | 4) => {
    speedRef.current = nextSpeed;
    setSpeed(nextSpeed);
  }, []);

  const handleSurge = useCallback((side: SideId) => {
    soundEngine.unlock();
    const ok = triggerUserSurge(simRef.current, side);
    if (ok) {
      soundEngine.play('surge');
      setHud(makeHudSnapshot(simRef.current));
    }
  }, []);

  const handleAskTacticians = useCallback(async () => {
    setTacticsLoading(true);
    setTacticsError(null);
    try {
      const [solarisPlan, vesperPlan] = await Promise.all([
        requestTacticalPlan(configs.solaris, configs.vesper, powers),
        requestTacticalPlan(configs.vesper, configs.solaris, powers),
      ]);
      onUpdatePlan('solaris', solarisPlan);
      onUpdatePlan('vesper', vesperPlan);
    } catch (err) {
      setTacticsError(err instanceof Error ? err.message : 'Unable to reach AI tacticians.');
    } finally {
      setTacticsLoading(false);
    }
  }, [configs, powers, onUpdatePlan]);

  const handleAnalyzeMatch = useCallback(async () => {
    if (!lastRecord) return;
    setAnalysisLoading(true);
    setAnalysisError(null);
    try {
      const analysis = await requestBattleAnalysis(lastRecord);
      const updated = { ...lastRecord, analysis };
      setLastRecord(updated);
      onUpdateRecordAnalysis(lastRecord.id, analysis);
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Could not analyze this battle.');
    } finally {
      setAnalysisLoading(false);
    }
  }, [lastRecord, onUpdateRecordAnalysis]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        togglePause();
      } else if (e.key === '1') {
        handleSpeedChange(1);
      } else if (e.key === '2') {
        handleSpeedChange(2);
      } else if (e.key === '3') {
        handleSpeedChange(4);
      } else if (e.key.toLowerCase() === 'r') {
        startFreshBattle(true);
      } else if (e.key.toLowerCase() === 'm') {
        onToggleMute();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePause, handleSpeedChange, startFreshBattle, onToggleMute]);

  // Decoupled 60fps simulation + Canvas2D loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();
    let hudTimer = 0;
    let accumulator = 0;
    const FIXED_STEP = 1 / 30;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const tick = (now: number) => {
      const rawDt = Math.min(Math.max((now - lastTime) / 1000, 0.001), 0.25);
      lastTime = now;
      const sim = simRef.current;

      if (!pausedRef.current && sim.phase !== 'finished') {
        accumulator += rawDt * speedRef.current;
        let substeps = 0;
        while (accumulator >= FIXED_STEP && substeps < 24) {
          const res = stepSimulation(sim, FIXED_STEP);
          accumulator -= FIXED_STEP;
          substeps += 1;
          for (const evt of res.audioEvents) {
            soundEngine.play(evt);
          }
          if (res.battleFinished && !finishedRecordedRef.current) {
            finishedRecordedRef.current = true;
            accumulator = 0;
            const rec = buildBattleRecord(sim, `battle-${Date.now()}`);
            setLastRecord(rec);
            onBattleCompleteRef.current(rec);
            onSyncBodyStateRef.current('gameover');
            setHud(makeHudSnapshot(sim));
            break;
          }
        }
      }

      const rect = canvas.getBoundingClientRect();
      rendererRef.current.render(ctx, sim, rect.width, rect.height, Math.min(rawDt, 0.05));

      hudTimer += rawDt;
      if (hudTimer >= 0.1) {
        hudTimer = 0;
        setHud(makeHudSnapshot(sim));
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const powerMap = new Map(powers.map((p) => [p.id, p]));

  const renderFighterStrip = (side: SideId) => {
    const config = configs[side];
    const snap = hud[side];
    const hpPct = Math.max(0, (snap.hp / snap.maxHp) * 100);
    const ghostPct = Math.max(0, (snap.ghostHp / snap.maxHp) * 100);
    const energyPct = Math.max(0, (snap.energy / snap.maxEnergy) * 100);
    const accent = side === 'solaris' ? '#D9480F' : '#1D4ED8';
    const isFinished = hud.phase === 'finished';

    return (
      <div className="bg-white rounded-2xl border border-black/10 p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <FactionCrest side={side} size={42} className="border border-black/8" />
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[#17171A] truncate">{config.name}</h2>
              <p className="text-xs text-[#5C5C66] truncate">
                {DOCTRINE_PROFILES[config.doctrine].label} · {snap.powersCast} casts
              </p>
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="font-mono text-xl font-bold tabular-nums leading-none" style={{ color: accent }}>
              {snap.hp}
            </div>
            <div className="text-[11px] text-[#5C5C66] tabular-nums mt-0.5">
              / {snap.maxHp} HP{snap.shield > 0 ? ` · +${snap.shield} SH` : ''}
            </div>
          </div>
        </div>

        {/* Trailing ghost HP bar */}
        <div className="space-y-1.5">
          <div className="relative h-2.5 w-full rounded-full bg-[#ECEAE3] overflow-hidden">
            <div
              className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-300"
              style={{ width: `${ghostPct}%`, backgroundColor: `${accent}45` }}
            />
            <div
              className="absolute inset-y-0 left-0 rounded-full"
              style={{ width: `${hpPct}%`, backgroundColor: accent }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-[#5C5C66] tabular-nums">
            <span>Energy {snap.energy}/{snap.maxEnergy}</span>
            <span>{snap.stunTimer > 0.1 ? `Stunned ${snap.stunTimer.toFixed(1)}s` : `${snap.damageDealt} dmg`}</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[#ECEAE3] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#17171A]/70 transition-[width] duration-100"
              style={{ width: `${energyPct}%` }}
            />
          </div>
        </div>

        {/* Equipped 3-power live cooldown grid */}
        <div className="grid grid-cols-3 gap-2 pt-1">
          {config.powerIds.map((pid) => {
            const p = powerMap.get(pid);
            const cd = snap.cooldowns[pid] ?? 0;
            const ready = cd <= 0.05 && snap.energy >= (p?.energyCost ?? 0);
            return (
              <div
                key={pid}
                className={`rounded-xl px-2.5 py-2 border transition-colors ${
                  ready
                    ? 'bg-[#F8F7F4] border-black/12'
                    : 'bg-[#F3F2EE] border-transparent opacity-70'
                }`}
              >
                <div className="text-[11px] font-semibold text-[#17171A] truncate">
                  {p?.name ?? pid}
                </div>
                <div className="text-[10px] font-mono tabular-nums text-[#5C5C66] mt-0.5">
                  {cd > 0.05 ? `${cd.toFixed(1)}s` : ready ? 'Ready' : `${p?.energyCost ?? 0} en`}
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          disabled={isFinished || paused}
          onClick={() => handleSurge(side)}
          className="w-full min-h-[44px] rounded-xl border border-black/10 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed hover:bg-[#F5F4F0] active:scale-[0.98]"
          style={{ color: accent }}
        >
          <Zap size={14} />
          Surge {config.name} (+45 energy)
        </button>

        {config.tacticalPlan && (
          <div className="pt-2 border-t border-black/8 text-xs text-[#3A3A40]">
            <span className="font-semibold text-[#17171A]">{config.tacticalPlan.openingStance}:</span>{' '}
            “{config.tacticalPlan.quote}”
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="w-full max-w-[1360px] mx-auto px-4 sm:px-6 py-4 sm:py-6 pb-24 lg:pb-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left/Center primary arena viewport */}
        <div className="lg:col-span-8 flex flex-col gap-4">
          <div className="relative rounded-2xl overflow-hidden border border-black/10 bg-[#EAE6DD] shadow-sm">
            {/* Aspect-ratio safe arena canvas */}
            <div className="relative w-full aspect-[16/10] sm:aspect-[1000/600]">
              <canvas
                ref={canvasRef}
                data-testid="arena-canvas"
                className="h-full w-full block"
                aria-label="Live AI Agent Battle Arena"
              />

              {/* Compact perimeter HUD overlay (top corners only) */}
              <div className="pointer-events-none absolute top-3 left-3 right-3 flex items-start justify-between gap-3">
                <div className="bg-white/95 border border-black/10 rounded-xl px-3 py-1.5 shadow-sm">
                  <div className="text-[10px] uppercase tracking-wider text-[#5C5C66] font-medium">
                    Clock
                  </div>
                  <div
                    data-testid="battle-clock"
                    className="font-mono text-base font-bold tabular-nums text-[#17171A] leading-tight"
                  >
                    {hud.elapsed.toFixed(1)}s
                  </div>
                </div>

                <div className="pointer-events-auto flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={togglePause}
                    aria-label={paused ? 'Resume battle' : 'Pause battle'}
                    className="min-h-[40px] min-w-[40px] rounded-xl bg-white/95 border border-black/10 text-[#17171A] flex items-center justify-center shadow-sm hover:bg-white cursor-pointer"
                  >
                    {paused ? <Play size={16} fill="currentColor" /> : <Pause size={16} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => startFreshBattle(true)}
                    aria-label="Restart battle"
                    className="min-h-[40px] min-w-[40px] rounded-xl bg-white/95 border border-black/10 text-[#17171A] flex items-center justify-center shadow-sm hover:bg-white cursor-pointer"
                  >
                    <RotateCcw size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={onToggleMute}
                    aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                    className="min-h-[40px] min-w-[40px] rounded-xl bg-white/95 border border-black/10 text-[#17171A] flex items-center justify-center shadow-sm hover:bg-white cursor-pointer"
                  >
                    {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                  </button>
                </div>
              </div>

              {/* Paused banner */}
              {paused && hud.phase !== 'finished' && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/25">
                  <div className="bg-white rounded-2xl border border-black/10 px-6 py-5 shadow-xl text-center max-w-xs w-[86%]">
                    <h3 className="text-xl font-bold text-[#17171A]">Battle Paused</h3>
                    <p className="text-sm text-[#5C5C66] mt-1">
                      Clock frozen at <span className="font-mono tabular-nums">{hud.elapsed.toFixed(1)}s</span>
                    </p>
                    <div className="mt-4 flex flex-col gap-2">
                      <button
                        type="button"
                        onClick={togglePause}
                        className="w-full min-h-[44px] rounded-xl bg-[#17171A] text-white font-semibold text-sm cursor-pointer hover:bg-[#2A2A2F]"
                      >
                        Resume Battle
                      </button>
                      <button
                        type="button"
                        onClick={() => startFreshBattle(true)}
                        className="w-full min-h-[44px] rounded-xl bg-[#F4F3EF] text-[#17171A] font-medium text-sm cursor-pointer hover:bg-[#E7E5DE]"
                      >
                        Restart
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Outcome-matched victory modal */}
              {hud.phase === 'finished' && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/30 p-4">
                  <div className="bg-white rounded-2xl border border-black/10 p-5 sm:p-6 shadow-2xl max-w-md w-full max-h-[92%] overflow-y-auto">
                    <div className="flex items-center gap-3">
                      {hud.winner && hud.winner !== 'draw' && (
                        <FactionCrest side={hud.winner} size={48} className="border border-black/10" />
                      )}
                      <div>
                        <p className="text-xs text-[#5C5C66]">
                          {hud.winReason === 'ko' ? 'Knockout finish' : 'Time decision'} · {hud.elapsed.toFixed(1)}s
                        </p>
                        <h3 className="text-2xl font-bold text-[#17171A]" data-testid="battle-winner">
                          {hud.winner === 'draw'
                            ? 'Draw'
                            : `${hud.winner === 'solaris' ? configs.solaris.name : configs.vesper.name} Wins`}
                        </h3>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-3 mt-4 pt-4 border-t border-black/8">
                      <div>
                        <div className="text-[11px] text-[#5C5C66]">Solaris dmg</div>
                        <div className="font-mono text-lg font-bold tabular-nums text-[#D9480F]">
                          {hud.solaris.damageDealt}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[#5C5C66]">Vesper dmg</div>
                        <div className="font-mono text-lg font-bold tabular-nums text-[#1D4ED8]">
                          {hud.vesper.damageDealt}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[#5C5C66]">MVP Power</div>
                        <div className="text-sm font-semibold text-[#17171A] truncate mt-0.5">
                          {lastRecord?.mvpPowerName ?? '—'}
                        </div>
                      </div>
                    </div>

                    {lastRecord?.analysis && (
                      <div className="mt-4 pt-3 border-t border-black/8 text-xs text-[#3A3A40] space-y-1.5">
                        <div className="font-semibold text-[#17171A]">{lastRecord.analysis.headline}</div>
                        <p>{lastRecord.analysis.summary}</p>
                        <p className="text-[#5C5C66]">Counter idea: {lastRecord.analysis.counterSuggestion}</p>
                      </div>
                    )}

                    {analysisError && (
                      <p className="mt-3 text-xs text-[#B91C1C]" role="alert">
                        {analysisError}
                      </p>
                    )}

                    <div className="mt-5 flex flex-col gap-2">
                      <button
                        type="button"
                        data-start="true"
                        onClick={() => startFreshBattle(true)}
                        className="w-full min-h-[46px] rounded-xl bg-[#17171A] text-white font-semibold text-sm cursor-pointer hover:bg-[#2A2A2F]"
                      >
                        Rematch
                      </button>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={handleAnalyzeMatch}
                          disabled={analysisLoading || !lastRecord}
                          className="min-h-[44px] rounded-xl bg-[#F4F3EF] text-[#17171A] font-medium text-xs px-3 flex items-center justify-center gap-1.5 cursor-pointer hover:bg-[#E7E5DE] disabled:opacity-50"
                        >
                          <Brain size={14} />
                          {analysisLoading ? 'Analyzing…' : 'Analyze Match'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigate('dashboard')}
                          className="min-h-[44px] rounded-xl bg-[#F4F3EF] text-[#17171A] font-medium text-xs px-3 flex items-center justify-center gap-1.5 cursor-pointer hover:bg-[#E7E5DE]"
                        >
                          <BarChart3 size={14} />
                          Dashboard
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Clean control toolbar directly beneath canvas */}
            <div className="bg-white border-t border-black/8 px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 bg-[#F4F3EF] p-1 rounded-xl" role="group" aria-label="Simulation speed">
                {([1, 2, 4] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => handleSpeedChange(s)}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-mono font-semibold tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
                      speed === s
                        ? 'bg-white text-[#17171A] shadow-sm'
                        : 'text-[#5C5C66] hover:text-[#17171A]'
                    }`}
                  >
                    {s}×
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleAskTacticians}
                  disabled={tacticsLoading}
                  className="min-h-[38px] px-3.5 rounded-xl bg-[#F4F3EF] text-[#17171A] text-xs font-semibold flex items-center gap-1.5 hover:bg-[#E8E6DF] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <Brain size={14} />
                  {tacticsLoading ? 'Planning…' : 'AI Tactics'}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('powers')}
                  className="min-h-[38px] px-3.5 rounded-xl bg-[#F4F3EF] text-[#17171A] text-xs font-semibold flex items-center gap-1.5 hover:bg-[#E8E6DF] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Sliders size={14} />
                  Edit Powers
                </button>
              </div>
            </div>
          </div>

          {tacticsError && (
            <p className="text-xs text-[#B91C1C] px-1" role="alert">
              {tacticsError}
            </p>
          )}

          {/* Side-by-side live fighter status cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {renderFighterStrip('solaris')}
            {renderFighterStrip('vesper')}
          </div>
        </div>

        {/* Right column: Live Play-by-Play Battle Log */}
        <aside className="lg:col-span-4 bg-white rounded-2xl border border-black/10 p-4 flex flex-col gap-3 lg:sticky lg:top-20">
          <div className="flex items-center justify-between pb-2 border-b border-black/8">
            <h2 className="text-base font-bold text-[#17171A]">Battle Log</h2>
            <span className="text-xs font-mono tabular-nums text-[#5C5C66]">
              {hud.logs.length} events
            </span>
          </div>

          <div className="max-h-[340px] lg:max-h-[600px] overflow-y-auto divide-y divide-black/6 pr-1">
            {hud.logs.map((entry) => (
              <div key={entry.id} className="py-2.5 flex items-start gap-2.5 text-xs">
                <span className="font-mono tabular-nums text-[#5C5C66] shrink-0 w-9">
                  {entry.time.toFixed(1)}s
                </span>
                <p
                  className={`leading-relaxed ${
                    entry.side === 'solaris'
                      ? 'text-[#17171A]'
                      : entry.side === 'vesper'
                        ? 'text-[#17171A]'
                        : 'text-[#5C5C66]'
                  }`}
                >
                  {entry.side !== 'system' && (
                    <span
                      className="font-semibold mr-1"
                      style={{ color: entry.side === 'solaris' ? '#D9480F' : '#1D4ED8' }}
                    >
                      {entry.side === 'solaris' ? configs.solaris.name : configs.vesper.name}
                    </span>
                  )}
                  {entry.message}
                </p>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
