import { useMemo, useState } from 'react';
import { Brain, ChevronDown, ChevronUp, Download, Search, Trash2 } from 'lucide-react';
import {
  computeDashboardMetrics,
  computePowerPerformance,
  filterBattleHistory,
  formatCsvReport,
} from '../game/analytics';
import { DOCTRINE_PROFILES } from '../game/presets';
import type { AgentConfig, BattleAnalysis, BattleRecord, PowerDefinition, SideId } from '../game/types';
import { requestBattleAnalysis } from '../services/aiClient';
import { FactionCrest } from './FactionCrest';

interface DashboardViewProps {
  configs: Record<SideId, AgentConfig>;
  powers: PowerDefinition[];
  history: BattleRecord[];
  onClearHistory: () => void;
  onUpdateRecordAnalysis: (battleId: string, analysis: BattleAnalysis) => void;
  onStartBattle: () => void;
}

function MatchHpCurveChart({ record }: { record: BattleRecord }) {
  const points = record.timeline;
  if (points.length < 2) return null;

  const w = 440;
  const h = 130;
  const padX = 28;
  const padY = 14;
  const maxT = Math.max(1, points[points.length - 1].time);
  const xFor = (t: number) => padX + (t / maxT) * (w - padX * 2);
  const yFor = (hp: number) => h - padY - (Math.max(0, Math.min(1000, hp)) / 1000) * (h - padY * 2);

  const solarisPath = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xFor(pt.time).toFixed(1)} ${yFor(pt.solarisHp).toFixed(1)}`)
    .join(' ');
  const vesperPath = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xFor(pt.time).toFixed(1)} ${yFor(pt.vesperHp).toFixed(1)}`)
    .join(' ');

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto" role="img" aria-label="Battle HP timeline chart">
      {[0, 500, 1000].map((val) => (
        <g key={val}>
          <line
            x1={padX}
            y1={yFor(val)}
            x2={w - padX}
            y2={yFor(val)}
            stroke="rgba(23,23,26,0.08)"
            strokeWidth="1"
          />
          <text
            x={padX - 6}
            y={yFor(val) + 3.5}
            textAnchor="end"
            fontSize="9"
            fill="#5C5C66"
            fontFamily="JetBrains Mono, monospace"
          >
            {val}
          </text>
        </g>
      ))}
      <path d={solarisPath} fill="none" stroke="#D9480F" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d={vesperPath} fill="none" stroke="#1D4ED8" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SeriesTrendChart({ history }: { history: BattleRecord[] }) {
  const chronological = useMemo(
    () => [...history].sort((a, b) => a.timestamp - b.timestamp),
    [history]
  );

  if (chronological.length === 0) {
    return (
      <div className="h-[180px] flex items-center justify-center text-sm text-[#5C5C66]">
        Run a battle to start tracking momentum.
      </div>
    );
  }

  let lead = 0;
  const series = chronological.map((b, idx) => {
    if (b.winner === 'solaris') lead += 1;
    else if (b.winner === 'vesper') lead -= 1;
    return { idx: idx + 1, lead, winner: b.winner };
  });

  const w = 540;
  const h = 180;
  const padX = 36;
  const padY = 22;
  const maxAbs = Math.max(2, ...series.map((s) => Math.abs(s.lead)));
  const xFor = (i: number) =>
    series.length === 1
      ? w * 0.5
      : padX + (i / (series.length - 1)) * (w - padX * 2);
  const yFor = (val: number) => h * 0.5 - (val / maxAbs) * (h * 0.5 - padY);

  const linePath = series
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(pt.lead).toFixed(1)}`)
    .join(' ');

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto" role="img" aria-label="Series lead trend chart">
      <line x1={padX} y1={yFor(0)} x2={w - padX} y2={yFor(0)} stroke="rgba(23,23,26,0.18)" strokeDasharray="4 4" />
      <text x={padX - 8} y={yFor(maxAbs) + 4} textAnchor="end" fontSize="10" fill="#D9480F" fontFamily="JetBrains Mono, monospace">
        +{maxAbs}
      </text>
      <text x={padX - 8} y={yFor(0) + 4} textAnchor="end" fontSize="10" fill="#5C5C66" fontFamily="JetBrains Mono, monospace">
        0
      </text>
      <text x={padX - 8} y={yFor(-maxAbs) + 4} textAnchor="end" fontSize="10" fill="#1D4ED8" fontFamily="JetBrains Mono, monospace">
        -{maxAbs}
      </text>
      <path d={linePath} fill="none" stroke="#17171A" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      {series.map((pt, i) => (
        <circle
          key={pt.idx}
          cx={xFor(i)}
          cy={yFor(pt.lead)}
          r="4.5"
          fill={pt.winner === 'solaris' ? '#D9480F' : pt.winner === 'vesper' ? '#1D4ED8' : '#5C5C66'}
          stroke="#FFFFFF"
          strokeWidth="1.8"
        />
      ))}
    </svg>
  );
}

export function DashboardView({
  configs,
  powers,
  history,
  onClearHistory,
  onUpdateRecordAnalysis,
  onStartBattle,
}: DashboardViewProps) {
  const [filter, setFilter] = useState<'all' | 'solaris' | 'vesper' | 'draw'>('all');
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(history[0]?.id ?? null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const metrics = useMemo(() => computeDashboardMetrics(history), [history]);
  const powerRows = useMemo(() => computePowerPerformance(history, powers), [history, powers]);
  const filteredHistory = useMemo(
    () => filterBattleHistory(history, filter, query),
    [history, filter, query]
  );

  const handleExportCsv = () => {
    const csv = formatCsvReport(history);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `solstice-arena-battles-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleAnalyze = async (record: BattleRecord) => {
    setAnalyzingId(record.id);
    setAnalysisError(null);
    try {
      const analysis = await requestBattleAnalysis(record);
      onUpdateRecordAnalysis(record.id, analysis);
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Unable to analyze battle.');
    } finally {
      setAnalyzingId(null);
    }
  };

  return (
    <div className="w-full max-w-[1360px] mx-auto px-4 sm:px-6 py-6 pb-28 lg:pb-12 flex flex-col gap-7">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#17171A] tracking-tight">
            Battle Dashboard
          </h1>
          <p className="text-sm text-[#5C5C66] mt-1">
            Track series momentum, power efficiency, and match-by-match outcomes.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            disabled={history.length === 0}
            onClick={handleExportCsv}
            className="min-h-[42px] px-4 rounded-xl bg-white border border-black/10 text-xs font-semibold text-[#17171A] flex items-center gap-1.5 hover:bg-[#F7F6F2] cursor-pointer disabled:opacity-45 whitespace-nowrap"
          >
            <Download size={14} />
            Export CSV
          </button>
          {history.length > 0 && !confirmClear && (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="min-h-[42px] px-4 rounded-xl bg-white border border-black/10 text-xs font-semibold text-[#5C5C66] flex items-center gap-1.5 hover:text-[#B91C1C] cursor-pointer whitespace-nowrap"
            >
              <Trash2 size={14} />
              Clear History
            </button>
          )}
          {confirmClear && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onClearHistory();
                  setConfirmClear(false);
                }}
                className="min-h-[42px] px-4 rounded-xl bg-[#B91C1C] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Confirm Clear
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="min-h-[42px] px-3 rounded-xl bg-[#EAE8E1] text-[#17171A] text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 4-column Hero KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-black/10 p-4 sm:p-5">
          <div className="text-xs text-[#5C5C66]">Total Battles</div>
          <div
            data-testid="kpi-total-battles"
            className="font-mono text-2xl sm:text-3xl font-bold tabular-nums text-[#17171A] mt-1"
          >
            {metrics.totalBattles}
          </div>
          <div className="text-xs text-[#5C5C66] mt-1 tabular-nums">
            {metrics.totalPowersCast} powers cast
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-black/10 p-4 sm:p-5">
          <div className="text-xs text-[#5C5C66]">Series Split</div>
          <div className="font-mono text-2xl sm:text-3xl font-bold tabular-nums mt-1 flex items-baseline gap-1.5">
            <span className="text-[#D9480F]">{metrics.solarisWins}</span>
            <span className="text-[#5C5C66] text-lg font-normal">–</span>
            <span className="text-[#1D4ED8]">{metrics.vesperWins}</span>
          </div>
          <div className="text-xs text-[#5C5C66] mt-1 tabular-nums">
            {metrics.solarisWinRate}% · {metrics.vesperWinRate}%
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-black/10 p-4 sm:p-5">
          <div className="text-xs text-[#5C5C66]">Avg Duration</div>
          <div className="font-mono text-2xl sm:text-3xl font-bold tabular-nums text-[#17171A] mt-1">
            {metrics.avgDuration.toFixed(1)}s
          </div>
          <div className="text-xs text-[#5C5C66] mt-1">
            {metrics.longestStreak
              ? `Best streak: ${metrics.longestStreak.count} (${metrics.longestStreak.side === 'solaris' ? configs.solaris.name : configs.vesper.name})`
              : 'No streak yet'}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-black/10 p-4 sm:p-5">
          <div className="text-xs text-[#5C5C66]">Total Damage</div>
          <div className="font-mono text-2xl sm:text-3xl font-bold tabular-nums text-[#17171A] mt-1">
            {metrics.totalDamage.toLocaleString()}
          </div>
          <div className="text-xs text-[#5C5C66] mt-1 tabular-nums">
            {metrics.totalBlocked.toLocaleString()} blocked
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 bg-white rounded-2xl border border-black/10 p-5">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div>
              <h2 className="text-base font-bold text-[#17171A]">Series Momentum</h2>
              <p className="text-xs text-[#5C5C66]">
                Positive favors {configs.solaris.name} · Negative favors {configs.vesper.name}
              </p>
            </div>
          </div>
          <SeriesTrendChart history={history} />
        </section>

        <section className="lg:col-span-5 bg-white rounded-2xl border border-black/10 p-5 flex flex-col justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-[#17171A]">Per-Match Averages</h2>
            <p className="text-xs text-[#5C5C66]">Side-by-side combat output across all battles</p>
          </div>

          <div className="space-y-4">
            {[
              { label: 'Damage Dealt', s: metrics.solarisAvgDamage, v: metrics.vesperAvgDamage },
              { label: 'Damage Blocked', s: metrics.solarisAvgBlock, v: metrics.vesperAvgBlock },
              { label: 'HP Restored', s: metrics.solarisAvgHeal, v: metrics.vesperAvgHeal },
            ].map((row) => {
              const total = Math.max(1, row.s + row.v);
              const sPct = (row.s / total) * 100;
              return (
                <div key={row.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span className="font-mono font-semibold text-[#D9480F]">{row.s}</span>
                    <span className="text-[#5C5C66] font-medium">{row.label}</span>
                    <span className="font-mono font-semibold text-[#1D4ED8]">{row.v}</span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-[#ECEAE3] overflow-hidden flex">
                    <div
                      className="h-full bg-[#D9480F] transition-[width] duration-300"
                      style={{ width: `${row.s + row.v === 0 ? 50 : sPct}%` }}
                    />
                    <div
                      className="h-full bg-[#1D4ED8] transition-[width] duration-300"
                      style={{ width: `${row.s + row.v === 0 ? 50 : 100 - sPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Power Performance Leaderboard Table */}
      <section className="bg-white rounded-2xl border border-black/10 overflow-hidden">
        <div className="px-5 py-4 border-b border-black/8 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#17171A]">Power Performance</h2>
            <p className="text-xs text-[#5C5C66]">Ranked by cumulative damage, shield, or healing output</p>
          </div>
          <span className="text-xs text-[#5C5C66] tabular-nums">{powerRows.length} tracked</span>
        </div>

        {powerRows.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#5C5C66]">
            No power metrics recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-black/8 text-xs text-[#5C5C66] font-medium">
                  <th className="py-3 px-5">Power</th>
                  <th className="py-3 px-3">Category</th>
                  <th className="py-3 px-3 text-right">Uses</th>
                  <th className="py-3 px-3 text-right">Total Output</th>
                  <th className="py-3 px-3 text-right">Avg / Use</th>
                  <th className="py-3 px-5 text-right">Win Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/6">
                {powerRows.map((row) => (
                  <tr key={row.powerId} className="hover:bg-[#FAF9F6] transition-colors">
                    <td className="py-3 px-5 font-semibold text-[#17171A] whitespace-nowrap">
                      {row.name}
                    </td>
                    <td className="py-3 px-3 text-xs text-[#5C5C66] capitalize whitespace-nowrap">
                      {row.category}{row.isCustom ? ' · Custom' : ''}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#17171A]">
                      {row.uses}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#17171A]">
                      {row.totalOutput.toLocaleString()}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#5C5C66]">
                      {row.avgOutputPerUse}
                    </td>
                    <td className="py-3 px-5 text-right font-mono tabular-nums text-[#17171A]">
                      {row.winRate}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Match History Ledger */}
      <section className="bg-white rounded-2xl border border-black/10 overflow-hidden">
        <div className="px-5 py-4 border-b border-black/8 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#17171A]">Match History</h2>
            <p className="text-xs text-[#5C5C66]">
              Showing {filteredHistory.length} of {history.length} battles
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#5C5C66]" />
              <input
                type="search"
                aria-label="Filter battles by power or doctrine"
                placeholder="Search powers or sides…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full sm:w-52 min-h-[38px] pl-8 pr-3 rounded-xl bg-[#F4F3EF] border border-black/8 text-xs text-[#17171A] focus:outline-none focus:ring-2 focus:ring-[#17171A]/15"
              />
            </div>

            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F4F3EF]">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'solaris', label: configs.solaris.name },
                  { id: 'vesper', label: configs.vesper.name },
                  { id: 'draw', label: 'Draw' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`min-h-[30px] px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    filter === tab.id ? 'bg-white text-[#17171A] shadow-sm' : 'text-[#5C5C66]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {analysisError && (
          <p className="px-5 pt-3 text-xs text-[#B91C1C]" role="alert">
            {analysisError}
          </p>
        )}

        {history.length === 0 ? (
          <div className="p-10 text-center flex flex-col items-center gap-3">
            <p className="text-sm text-[#5C5C66]">No battles logged yet. Launch a duel to start tracking stats.</p>
            <button
              type="button"
              onClick={onStartBattle}
              className="min-h-[44px] px-5 rounded-xl bg-[#17171A] text-white text-sm font-semibold cursor-pointer"
            >
              Start First Battle
            </button>
          </div>
        ) : filteredHistory.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#5C5C66]">
            No battles match your current filter.
          </div>
        ) : (
          <div className="divide-y divide-black/6">
            {filteredHistory.map((record) => {
              const isOpen = expandedId === record.id;
              const winnerLabel =
                record.winner === 'draw'
                  ? 'Draw'
                  : record.winner === 'solaris'
                    ? `${record.solaris.name} won`
                    : `${record.vesper.name} won`;
              return (
                <div key={record.id}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedId(isOpen ? null : record.id)}
                    className="w-full px-5 py-4 flex items-center justify-between gap-4 hover:bg-[#FAF9F6] transition-colors text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {record.winner !== 'draw' && (
                        <FactionCrest side={record.winner} size={34} className="border border-black/8" />
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#17171A] flex items-center gap-2 flex-wrap">
                          <span>{winnerLabel}</span>
                          <span className="text-xs font-normal text-[#5C5C66] tabular-nums">
                            · {record.duration.toFixed(1)}s · {record.winReason.toUpperCase()} · MVP: {record.mvpPowerName}
                          </span>
                        </div>
                        <div className="text-xs text-[#5C5C66] truncate mt-0.5 tabular-nums">
                          {record.solaris.name} ({record.solaris.finalHp} HP) vs {record.vesper.name} ({record.vesper.finalHp} HP)
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0 text-[#5C5C66]">
                      <span className="hidden sm:inline text-xs tabular-nums">
                        {new Date(record.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </div>
                  </button>

                  {isOpen && (
                    <div className="px-5 pb-5 pt-2 bg-[#FAF9F6] border-t border-black/6 grid grid-cols-1 lg:grid-cols-12 gap-5">
                      <div className="lg:col-span-6 space-y-2">
                        <div className="text-xs font-semibold text-[#17171A]">HP Timeline</div>
                        <MatchHpCurveChart record={record} />
                        <div className="grid grid-cols-2 gap-3 text-xs pt-1">
                          <div>
                            <div className="font-semibold text-[#D9480F]">
                              {record.solaris.name} ({DOCTRINE_PROFILES[record.solaris.doctrine].label})
                            </div>
                            <div className="text-[#5C5C66] mt-0.5">
                              {record.solaris.powerNames.join(' · ')}
                            </div>
                          </div>
                          <div>
                            <div className="font-semibold text-[#1D4ED8]">
                              {record.vesper.name} ({DOCTRINE_PROFILES[record.vesper.doctrine].label})
                            </div>
                            <div className="text-[#5C5C66] mt-0.5">
                              {record.vesper.powerNames.join(' · ')}
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="lg:col-span-6 flex flex-col justify-between gap-3">
                        <div>
                          <div className="text-xs font-semibold text-[#17171A] mb-1.5">Key Highlights</div>
                          <ul className="space-y-1 text-xs text-[#3A3A40]">
                            {record.highlights.map((h, i) => (
                              <li key={i}>{h}</li>
                            ))}
                          </ul>

                          {record.analysis && (
                            <div className="mt-3 pt-3 border-t border-black/8 text-xs text-[#3A3A40] space-y-1">
                              <div className="font-semibold text-[#17171A]">{record.analysis.headline}</div>
                              <p>{record.analysis.summary}</p>
                              <p className="text-[#5C5C66]">Turning point: {record.analysis.turningPoint}</p>
                              <p className="text-[#5C5C66]">Counter: {record.analysis.counterSuggestion}</p>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={analyzingId === record.id}
                            onClick={() => handleAnalyze(record)}
                            className="min-h-[40px] px-4 rounded-xl bg-white border border-black/10 text-xs font-semibold text-[#17171A] flex items-center gap-1.5 hover:bg-[#F4F3EF] cursor-pointer disabled:opacity-50"
                          >
                            <Brain size={14} />
                            {analyzingId === record.id ? 'Analyzing…' : record.analysis ? 'Refresh Analysis' : 'Analyze Match'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
