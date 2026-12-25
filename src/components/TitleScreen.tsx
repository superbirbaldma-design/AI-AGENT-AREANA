import { useEffect, useRef } from 'react';
import { BarChart3, Play, Sliders } from 'lucide-react';
import { createSimulation, stepAmbientSparring } from '../game/engine';
import { ArenaRenderer } from '../game/renderer';
import type { AgentConfig, PowerDefinition, SideId } from '../game/types';
import { FactionCrest } from './FactionCrest';

interface TitleScreenProps {
  configs: Record<SideId, AgentConfig>;
  powers: PowerDefinition[];
  totalBattles: number;
  solarisWins: number;
  vesperWins: number;
  onStart: () => void;
  onOpenPowers: () => void;
  onOpenDashboard: () => void;
}

export function TitleScreen({
  configs,
  powers,
  totalBattles,
  solarisWins,
  vesperWins,
  onStart,
  onOpenPowers,
  onOpenDashboard,
}: TitleScreenProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef(createSimulation(configs, powers, 2026));
  const rendererRef = useRef(new ArenaRenderer());

  useEffect(() => {
    simRef.current = createSimulation(configs, powers, 2026);
  }, [configs, powers]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();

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
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
      stepAmbientSparring(simRef.current, dt);
      const rect = canvas.getBoundingClientRect();
      rendererRef.current.render(ctx, simRef.current, rect.width, rect.height, dt);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onStart();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onStart]);

  return (
    <main className="relative min-h-dvh w-full overflow-hidden bg-[#EAE6DD] flex flex-col justify-between">
      {/* Live ambient arena stage */}
      <canvas
        ref={canvasRef}
        data-testid="title-canvas"
        className="absolute inset-0 h-full w-full block"
        aria-hidden="true"
      />

      {/* Measured contrast scrim anchored to top and bottom calm zones */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(244,243,239,0.92) 0%, rgba(244,243,239,0.42) 34%, rgba(244,243,239,0.34) 64%, rgba(244,243,239,0.94) 100%)',
        }}
      />

      {/* Top negative-space lockup */}
      <div className="relative z-10 w-full max-w-4xl mx-auto px-6 pt-12 md:pt-16 text-center flex flex-col items-center">
        {/* Custom inline SVG emblem lockup */}
        <svg
          viewBox="0 0 360 92"
          className="w-[290px] sm:w-[340px] h-auto mb-3"
          role="img"
          aria-label="Solstice Arena"
        >
          <g transform="translate(180 22)">
            <circle cx="0" cy="0" r="14" fill="#FFFFFF" stroke="#17171A" strokeWidth="2.2" />
            <path d="M-14 0 A14 14 0 0 1 0 -14 L0 0 Z" fill="#D9480F" />
            <path d="M14 0 A14 14 0 0 1 0 14 L0 0 Z" fill="#1D4ED8" />
            <line x1="-22" y1="0" x2="-17" y2="0" stroke="#17171A" strokeWidth="2" strokeLinecap="round" />
            <line x1="17" y1="0" x2="22" y2="0" stroke="#17171A" strokeWidth="2" strokeLinecap="round" />
            <circle cx="0" cy="0" r="3.2" fill="#FFFFFF" stroke="#17171A" strokeWidth="1.5" />
          </g>
          <text
            x="180"
            y="72"
            textAnchor="middle"
            fontFamily="Outfit, sans-serif"
            fontWeight="800"
            fontSize="40"
            letterSpacing="-1.2"
            fill="#17171A"
          >
            Solstice Arena
          </text>
        </svg>

        <p className="text-[15px] sm:text-base text-[#3A3A40] max-w-md leading-relaxed">
          Equip two autonomous AI sides with custom powers and watch every clash play out live.
        </p>

        {/* Clean unboxed series readout */}
        <div className="mt-5 flex items-center gap-4 text-sm text-[#17171A]">
          <div className="flex items-center gap-2">
            <FactionCrest side="solaris" size={32} className="shadow-sm border border-black/10" />
            <span className="font-semibold">{configs.solaris.name}</span>
            <span className="font-mono tabular-nums text-[#D9480F] font-semibold">{solarisWins}</span>
          </div>
          <span className="text-[#5C5C66]" aria-hidden="true">·</span>
          <span className="text-[#5C5C66] tabular-nums">{totalBattles} battles</span>
          <span className="text-[#5C5C66]" aria-hidden="true">·</span>
          <div className="flex items-center gap-2">
            <span className="font-mono tabular-nums text-[#1D4ED8] font-semibold">{vesperWins}</span>
            <span className="font-semibold">{configs.vesper.name}</span>
            <FactionCrest side="vesper" size={32} className="shadow-sm border border-black/10" />
          </div>
        </div>
      </div>

      {/* Bottom CTA cluster & quiet control hint */}
      <div className="relative z-10 w-full max-w-md mx-auto px-6 pb-8 sm:pb-12 pb-safe flex flex-col items-center gap-3">
        <button
          type="button"
          data-start="true"
          onClick={onStart}
          className="w-full min-h-[52px] rounded-2xl bg-[#17171A] text-white font-semibold text-base px-6 flex items-center justify-center gap-2.5 shadow-lg shadow-black/15 hover:bg-[#2A2A2F] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
        >
          <Play size={18} fill="currentColor" />
          Start Battle
        </button>

        <div className="w-full grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onOpenPowers}
            className="min-h-[46px] rounded-2xl bg-white/95 border border-black/10 text-[#17171A] font-medium text-sm px-4 flex items-center justify-center gap-2 hover:bg-white active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
          >
            <Sliders size={16} />
            Powers
          </button>
          <button
            type="button"
            onClick={onOpenDashboard}
            className="min-h-[46px] rounded-2xl bg-white/95 border border-black/10 text-[#17171A] font-medium text-sm px-4 flex items-center justify-center gap-2 hover:bg-white active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
          >
            <BarChart3 size={16} />
            Dashboard
          </button>
        </div>

        <p className="mt-2 text-xs text-[#5C5C66] text-center">
          Enter Start · Space Pause · 1–3 Speed · M Mute
        </p>
      </div>
    </main>
  );
}
