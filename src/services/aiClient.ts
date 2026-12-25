import { sanitizeForgedPower } from '../game/analytics';
import type {
  AgentConfig,
  BattleAnalysis,
  BattleRecord,
  PowerDefinition,
  TacticalPlan,
} from '../game/types';

export async function forgePowerWithAI(name: string, description: string): Promise<PowerDefinition> {
  const res = await fetch('/api/powers/forge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, description }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Could not forge power right now.');
  }

  const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return sanitizeForgedPower(data.power ?? {}, id, 'ai');
}

export async function requestTacticalPlan(
  side: AgentConfig,
  opponent: AgentConfig,
  allPowers: PowerDefinition[]
): Promise<TacticalPlan> {
  const sidePowers = side.powerIds
    .map((pid) => allPowers.find((p) => p.id === pid))
    .filter((p): p is PowerDefinition => Boolean(p));

  const opponentPowerNames = opponent.powerIds.map(
    (pid) => allPowers.find((p) => p.id === pid)?.name ?? pid
  );

  const res = await fetch('/api/battle/tactics', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      side: { name: side.name, doctrine: side.doctrine },
      opponent: { name: opponent.name, doctrine: opponent.doctrine, powerNames: opponentPowerNames },
      powers: sidePowers,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Could not reach the AI tactician.');
  }
  return data.plan as TacticalPlan;
}

export async function requestBattleAnalysis(record: BattleRecord): Promise<BattleAnalysis> {
  const res = await fetch('/api/battle/summary', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ record }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Could not generate post-battle analysis.');
  }
  return data.analysis as BattleAnalysis;
}
