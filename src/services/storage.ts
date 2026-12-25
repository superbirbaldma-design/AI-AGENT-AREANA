import { DEFAULT_CONFIGS, PRESET_POWERS, SEEDED_BATTLES } from '../game/presets';
import type { AgentConfig, BattleRecord, PowerDefinition, SideId } from '../game/types';

const STORAGE_KEYS = {
  configs: 'solstice_arena_configs_v1',
  customPowers: 'solstice_arena_custom_powers_v1',
  history: 'solstice_arena_history_v1',
};

function safeRead<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite(key: string, value: unknown) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota failures
  }
}

export function loadConfigs(): Record<SideId, AgentConfig> {
  const stored = safeRead<Partial<Record<SideId, AgentConfig>>>(STORAGE_KEYS.configs, {});
  return {
    solaris: stored.solaris
      ? { ...DEFAULT_CONFIGS.solaris, ...stored.solaris }
      : { ...DEFAULT_CONFIGS.solaris },
    vesper: stored.vesper
      ? { ...DEFAULT_CONFIGS.vesper, ...stored.vesper }
      : { ...DEFAULT_CONFIGS.vesper },
  };
}

export function saveConfigs(configs: Record<SideId, AgentConfig>) {
  safeWrite(STORAGE_KEYS.configs, configs);
}

export function loadCustomPowers(): PowerDefinition[] {
  const stored = safeRead<PowerDefinition[]>(STORAGE_KEYS.customPowers, []);
  return Array.isArray(stored) ? stored.filter((p) => p && p.id && p.name) : [];
}

export function saveCustomPowers(powers: PowerDefinition[]) {
  safeWrite(STORAGE_KEYS.customPowers, powers);
}

export function loadBattleHistory(): BattleRecord[] {
  if (typeof window === 'undefined') return SEEDED_BATTLES;
  const raw = window.localStorage.getItem(STORAGE_KEYS.history);
  if (raw === null) {
    // Seed initial deterministic history so Dashboard is immediately populated
    safeWrite(STORAGE_KEYS.history, SEEDED_BATTLES);
    return SEEDED_BATTLES;
  }
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : SEEDED_BATTLES;
  } catch {
    return SEEDED_BATTLES;
  }
}

export function saveBattleHistory(history: BattleRecord[]) {
  safeWrite(STORAGE_KEYS.history, history);
}

export function getAllPowers(customPowers: PowerDefinition[]): PowerDefinition[] {
  return [...PRESET_POWERS, ...customPowers];
}
