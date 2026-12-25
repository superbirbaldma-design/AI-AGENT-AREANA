import type {
  AgentProfile,
  BattleRecord,
  DashboardMetrics,
  EffectType,
  PowerCategory,
  PowerDefinition,
  PowerPerformanceRow,
  SideId,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function computeDashboardMetrics(history: BattleRecord[]): DashboardMetrics {
  const totalBattles = history.length;
  if (totalBattles === 0) {
    return {
      totalBattles: 0,
      solarisWins: 0,
      vesperWins: 0,
      draws: 0,
      solarisWinRate: 0,
      vesperWinRate: 0,
      avgDuration: 0,
      totalDamage: 0,
      totalHealing: 0,
      totalBlocked: 0,
      totalPowersCast: 0,
      solarisAvgDamage: 0,
      vesperAvgDamage: 0,
      solarisAvgBlock: 0,
      vesperAvgBlock: 0,
      solarisAvgHeal: 0,
      vesperAvgHeal: 0,
      longestStreak: null,
      currentStreak: null,
    };
  }

  let solarisWins = 0;
  let vesperWins = 0;
  let draws = 0;
  let totalDuration = 0;
  let solarisDamage = 0;
  let vesperDamage = 0;
  let solarisBlock = 0;
  let vesperBlock = 0;
  let solarisHeal = 0;
  let vesperHeal = 0;
  let totalPowersCast = 0;

  for (const battle of history) {
    if (battle.winner === 'solaris') solarisWins += 1;
    else if (battle.winner === 'vesper') vesperWins += 1;
    else draws += 1;

    totalDuration += battle.duration;
    solarisDamage += battle.solaris.damageDealt;
    vesperDamage += battle.vesper.damageDealt;
    solarisBlock += battle.solaris.damageBlocked;
    vesperBlock += battle.vesper.damageBlocked;
    solarisHeal += battle.solaris.healingDone;
    vesperHeal += battle.vesper.healingDone;
    totalPowersCast += battle.solaris.powersCast + battle.vesper.powersCast;
  }

  // Streaks computed chronologically (oldest -> newest)
  const chronological = [...history].sort((a, b) => a.timestamp - b.timestamp);
  let longestSide: SideId | null = null;
  let longestCount = 0;
  let runSide: SideId | null = null;
  let runCount = 0;

  for (const b of chronological) {
    if (b.winner === 'draw') {
      runSide = null;
      runCount = 0;
      continue;
    }
    if (b.winner === runSide) {
      runCount += 1;
    } else {
      runSide = b.winner;
      runCount = 1;
    }
    if (runCount > longestCount) {
      longestCount = runCount;
      longestSide = runSide;
    }
  }

  return {
    totalBattles,
    solarisWins,
    vesperWins,
    draws,
    solarisWinRate: Math.round((solarisWins / totalBattles) * 100),
    vesperWinRate: Math.round((vesperWins / totalBattles) * 100),
    avgDuration: Number((totalDuration / totalBattles).toFixed(1)),
    totalDamage: solarisDamage + vesperDamage,
    totalHealing: solarisHeal + vesperHeal,
    totalBlocked: solarisBlock + vesperBlock,
    totalPowersCast,
    solarisAvgDamage: Math.round(solarisDamage / totalBattles),
    vesperAvgDamage: Math.round(vesperDamage / totalBattles),
    solarisAvgBlock: Math.round(solarisBlock / totalBattles),
    vesperAvgBlock: Math.round(vesperBlock / totalBattles),
    solarisAvgHeal: Math.round(solarisHeal / totalBattles),
    vesperAvgHeal: Math.round(vesperHeal / totalBattles),
    longestStreak: longestSide ? { side: longestSide, count: longestCount } : null,
    currentStreak: runSide ? { side: runSide, count: runCount } : null,
  };
}

export function computePowerPerformance(
  history: BattleRecord[],
  powers: PowerDefinition[]
): PowerPerformanceRow[] {
  const byId = new Map<string, PowerPerformanceRow>();
  const powerMap = new Map(powers.map((p) => [p.id, p]));

  const ensureRow = (id: string, fallbackName?: string): PowerPerformanceRow => {
    const existing = byId.get(id);
    if (existing) return existing;
    const def = powerMap.get(id);
    const created: PowerPerformanceRow = {
      powerId: id,
      name: def?.name ?? fallbackName ?? id,
      category: def?.category ?? 'strike',
      isCustom: Boolean(def?.isCustom),
      equippedCount: 0,
      uses: 0,
      totalOutput: 0,
      avgOutputPerUse: 0,
      wins: 0,
      losses: 0,
      winRate: 0,
    };
    byId.set(id, created);
    return created;
  };

  for (const battle of history) {
    for (const side of ['solaris', 'vesper'] as SideId[]) {
      const stats = battle[side];
      const won = battle.winner === side;
      const lost = battle.winner !== 'draw' && battle.winner !== side;

      stats.powerIds.forEach((pid, idx) => {
        const row = ensureRow(pid, stats.powerNames[idx]);
        row.equippedCount += 1;
        if (won) row.wins += 1;
        if (lost) row.losses += 1;

        const usage = stats.powerUsage[pid];
        if (usage) {
          row.uses += usage.casts;
          row.totalOutput += usage.output;
        }
      });
    }
  }

  return Array.from(byId.values())
    .map((row) => ({
      ...row,
      totalOutput: Math.round(row.totalOutput),
      avgOutputPerUse: row.uses > 0 ? Math.round(row.totalOutput / row.uses) : 0,
      winRate:
        row.wins + row.losses > 0
          ? Math.round((row.wins / (row.wins + row.losses)) * 100)
          : 0,
    }))
    .sort((a, b) => b.totalOutput - a.totalOutput);
}

export function filterBattleHistory(
  history: BattleRecord[],
  filter: 'all' | 'solaris' | 'vesper' | 'draw',
  query: string
): BattleRecord[] {
  const q = query.trim().toLowerCase();
  return history.filter((b) => {
    if (filter !== 'all' && b.winner !== filter) return false;
    if (!q) return true;
    const haystack = [
      b.solaris.name,
      b.vesper.name,
      b.mvpPowerName,
      b.solaris.doctrine,
      b.vesper.doctrine,
      ...b.solaris.powerNames,
      ...b.vesper.powerNames,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
}

export function computeAgentProfile(powerIds: string[], powers: PowerDefinition[]): AgentProfile {
  const selected = powerIds
    .map((id) => powers.find((p) => p.id === id))
    .filter((p): p is PowerDefinition => Boolean(p));

  if (selected.length === 0) {
    return { attack: 0, defense: 0, control: 0, restore: 0, avgCost: 0, avgCooldown: 0 };
  }

  let attack = 0;
  let defense = 0;
  let control = 0;
  let restore = 0;
  let costSum = 0;
  let cdSum = 0;

  for (const p of selected) {
    costSum += p.energyCost;
    cdSum += p.cooldown;
    const rawScore = p.effectType === 'volley' ? p.magnitude * 2.8 : p.magnitude;
    if (p.category === 'strike') attack += rawScore * 0.55;
    if (p.category === 'defense') defense += rawScore * 0.6;
    if (p.category === 'control') control += rawScore * 0.45 + p.stunDuration * 45;
    if (p.category === 'restore') restore += rawScore * 0.72;
  }

  return {
    attack: Math.round(clamp(attack, 0, 100)),
    defense: Math.round(clamp(defense, 0, 100)),
    control: Math.round(clamp(control, 0, 100)),
    restore: Math.round(clamp(restore, 0, 100)),
    avgCost: Math.round(costSum / selected.length),
    avgCooldown: Number((cdSum / selected.length).toFixed(1)),
  };
}

export function sanitizeForgedPower(
  raw: Partial<PowerDefinition> & { name?: string; description?: string },
  id: string,
  origin: 'ai' | 'manual'
): PowerDefinition {
  const validCategories: PowerCategory[] = ['strike', 'defense', 'control', 'restore'];
  const validEffects: EffectType[] = ['beam', 'volley', 'nova', 'dash', 'shield', 'tether', 'drain'];

  const category: PowerCategory = validCategories.includes(raw.category as PowerCategory)
    ? (raw.category as PowerCategory)
    : 'strike';

  const defaultEffectByCat: Record<PowerCategory, EffectType> = {
    strike: 'beam',
    defense: 'shield',
    control: 'tether',
    restore: 'drain',
  };

  const effectType: EffectType = validEffects.includes(raw.effectType as EffectType)
    ? (raw.effectType as EffectType)
    : defaultEffectByCat[category];

  const defaultColorByCat: Record<PowerCategory, string> = {
    strike: '#D9480F',
    defense: '#0284C7',
    control: '#6D28D9',
    restore: '#059669',
  };

  const rawColor = typeof raw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color)
    ? raw.color
    : defaultColorByCat[category];

  const magnitude =
    effectType === 'volley'
      ? Math.round(clamp(Number(raw.magnitude) || 55, 35, 78))
      : Math.round(clamp(Number(raw.magnitude) || 125, 65, 220));

  const stunDuration =
    category === 'control'
      ? Number(clamp(Number(raw.stunDuration) || 1.0, 0.5, 1.8).toFixed(2))
      : Number(clamp(Number(raw.stunDuration) || 0, 0, 0.5).toFixed(2));

  return {
    id,
    name: (raw.name ?? 'Custom Power').trim().slice(0, 32),
    description: (raw.description ?? 'Custom tactical ability forged by the user.').trim().slice(0, 140),
    category,
    effectType,
    magnitude,
    stunDuration,
    energyCost: Math.round(clamp(Number(raw.energyCost) || 32, 18, 55)),
    cooldown: Number(clamp(Number(raw.cooldown) || 5.0, 3.0, 9.0).toFixed(1)),
    range: Math.round(clamp(Number(raw.range) || 380, 160, 600)),
    aoeRadius: Math.round(clamp(Number(raw.aoeRadius) || 56, 24, 210)),
    color: rawColor,
    isCustom: true,
    origin,
    tacticalNote: typeof raw.tacticalNote === 'string' ? raw.tacticalNote.trim().slice(0, 140) : undefined,
  };
}

export function formatCsvReport(history: BattleRecord[]): string {
  const escape = (val: string | number) => `"${String(val).replaceAll('"', '""')}"`;
  const headers = [
    'Battle ID',
    'Timestamp',
    'Winner',
    'Reason',
    'Duration (s)',
    'Solaris Doctrine',
    'Solaris Powers',
    'Solaris HP Left',
    'Solaris Damage',
    'Vesper Doctrine',
    'Vesper Powers',
    'Vesper HP Left',
    'Vesper Damage',
    'MVP Power',
  ];

  const rows = history.map((b) => [
    b.id,
    new Date(b.timestamp).toISOString(),
    b.winner,
    b.winReason,
    b.duration,
    b.solaris.doctrine,
    b.solaris.powerNames.join(' / '),
    b.solaris.finalHp,
    b.solaris.damageDealt,
    b.vesper.doctrine,
    b.vesper.powerNames.join(' / '),
    b.vesper.finalHp,
    b.vesper.damageDealt,
    b.mvpPowerName,
  ]);

  return [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
}
