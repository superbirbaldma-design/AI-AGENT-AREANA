import { DOCTRINE_PROFILES } from './presets';
import type {
  AgentConfig,
  AudioEventType,
  BattleRecord,
  FighterState,
  PowerDefinition,
  SideId,
  SimulationState,
} from './types';

export const ARENA_WIDTH = 1000;
export const ARENA_HEIGHT = 620;
export const ARENA_CENTER_X = 500;
export const ARENA_CENTER_Y = 310;
export const ARENA_RADIUS = 248;
export const MAX_BATTLE_DURATION = 120;

const FIGHTER_MAX_HP = 1000;
const FIGHTER_RADIUS = 26;
const ENERGY_REGEN_PER_SEC = 13.5;
const BASIC_ATTACK_COOLDOWN = 1.05;
const BASIC_ATTACK_DAMAGE = 28;
const BASIC_PROJECTILE_SPEED = 500;

export interface StepResult {
  audioEvents: AudioEventType[];
  battleFinished: boolean;
}

function nextRand(sim: SimulationState): number {
  // Fast deterministic LCG
  sim.seed = (sim.seed * 1664525 + 1013904223) >>> 0;
  return sim.seed / 4294967296;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function dist(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot(x2 - x1, y2 - y1);
}

function getOpponentId(id: SideId): SideId {
  return id === 'solaris' ? 'vesper' : 'solaris';
}

function createFighter(
  config: AgentConfig,
  x: number,
  y: number,
  angle: number
): FighterState {
  const cooldowns: Record<string, number> = {};
  const powerUsage: Record<string, { casts: number; output: number }> = {};
  for (const pid of config.powerIds) {
    cooldowns[pid] = 0.6;
    powerUsage[pid] = { casts: 0, output: 0 };
  }

  return {
    id: config.id,
    name: config.name,
    doctrine: config.doctrine,
    color: config.primaryColor,
    x,
    y,
    vx: 0,
    vy: 0,
    angle,
    radius: FIGHTER_RADIUS,
    hp: FIGHTER_MAX_HP,
    maxHp: FIGHTER_MAX_HP,
    ghostHp: FIGHTER_MAX_HP,
    shield: 0,
    maxShield: 320,
    energy: 65,
    maxEnergy: 100,
    stunTimer: 0,
    hitFlashTimer: 0,
    basicAttackCooldown: 0.4,
    surgeTimer: 0,
    cooldowns,
    activeCast: null,
    strafeDir: config.id === 'solaris' ? 1 : -1,
    strafeSwapTimer: 2.2,
    damageDealt: 0,
    damageBlocked: 0,
    healingDone: 0,
    powersCast: 0,
    stunsLanded: 0,
    powerUsage,
    dashTrail: [],
    koProgress: 0,
  };
}

export function createSimulation(
  configs: Record<SideId, AgentConfig>,
  powers: PowerDefinition[],
  seed = 1337
): SimulationState {
  const powersById: Record<string, PowerDefinition> = {};
  for (const power of powers) {
    powersById[power.id] = power;
  }

  return {
    arenaWidth: ARENA_WIDTH,
    arenaHeight: ARENA_HEIGHT,
    centerX: ARENA_CENTER_X,
    centerY: ARENA_CENTER_Y,
    arenaRadius: ARENA_RADIUS,
    phase: 'ready',
    elapsed: 0,
    maxDuration: MAX_BATTLE_DURATION,
    hitstopTimer: 0,
    koBeatTimer: 0,
    trauma: 0,
    winner: null,
    winReason: null,
    nextEntityId: 1,
    lastSampleTime: 0,
    seed: seed >>> 0,
    surgesUsed: 0,
    fighters: {
      solaris: createFighter(configs.solaris, ARENA_CENTER_X - 155, ARENA_CENTER_Y, 0),
      vesper: createFighter(configs.vesper, ARENA_CENTER_X + 155, ARENA_CENTER_Y, Math.PI),
    },
    powersById,
    configs: {
      solaris: { ...configs.solaris, powerIds: [...configs.solaris.powerIds] as [string, string, string] },
      vesper: { ...configs.vesper, powerIds: [...configs.vesper.powerIds] as [string, string, string] },
    },
    projectiles: [],
    effects: [],
    callouts: [],
    logs: [
      {
        id: 0,
        time: 0,
        side: 'system',
        type: 'cast',
        message: `${configs.solaris.name} (${DOCTRINE_PROFILES[configs.solaris.doctrine].label}) faces ${configs.vesper.name} (${DOCTRINE_PROFILES[configs.vesper.doctrine].label}).`,
      },
    ],
    timeline: [{ time: 0, solarisHp: FIGHTER_MAX_HP, vesperHp: FIGHTER_MAX_HP }],
  };
}

function pushLog(
  sim: SimulationState,
  side: SideId | 'system',
  type: SimulationState['logs'][number]['type'],
  message: string,
  value?: number,
  powerName?: string
) {
  sim.logs.push({
    id: sim.nextEntityId++,
    time: Number(sim.elapsed.toFixed(1)),
    side,
    type,
    message,
    value,
    powerName,
  });
  if (sim.logs.length > 60) {
    sim.logs.splice(0, sim.logs.length - 60);
  }
}

function pushCallout(
  sim: SimulationState,
  x: number,
  y: number,
  text: string,
  color: string,
  scale = 1
) {
  sim.callouts.push({
    id: sim.nextEntityId++,
    x,
    y,
    vy: -42,
    text,
    color,
    life: 0.95,
    maxLife: 0.95,
    scale,
  });
}

function applyDamage(
  sim: SimulationState,
  attacker: FighterState,
  defender: FighterState,
  rawDamage: number,
  powerId: string | null,
  powerName: string,
  audioEvents: AudioEventType[],
  isHeavy = false
): number {
  const amount = Math.max(0, Math.round(rawDamage));
  if (amount <= 0) return 0;

  let remaining = amount;
  let blocked = 0;

  if (defender.shield > 0) {
    blocked = Math.min(defender.shield, remaining);
    defender.shield -= blocked;
    remaining -= blocked;
    defender.damageBlocked += blocked;
    pushCallout(sim, defender.x, defender.y - 34, `Block ${blocked}`, '#0284C7', 0.9);
    audioEvents.push('block');
    if (blocked > 0 && powerId) {
      pushLog(sim, defender.id, 'block', `${defender.name} blocked ${blocked} from ${powerName}.`, blocked, powerName);
    }
  }

  if (remaining > 0) {
    defender.hp = Math.max(0, defender.hp - remaining);
    defender.hitFlashTimer = isHeavy ? 0.14 : 0.08;
    attacker.damageDealt += remaining;
    pushCallout(
      sim,
      defender.x + (nextRand(sim) - 0.5) * 18,
      defender.y - 18,
      `-${remaining}`,
      isHeavy ? '#DC2626' : '#17171A',
      isHeavy ? 1.2 : 0.95
    );
    audioEvents.push('hit');

    if (isHeavy) {
      sim.hitstopTimer = Math.max(sim.hitstopTimer, 0.045);
      sim.trauma = clamp(sim.trauma + 0.42, 0, 1);
    } else {
      sim.trauma = clamp(sim.trauma + 0.12, 0, 1);
    }
  }

  if (powerId && attacker.powerUsage[powerId]) {
    attacker.powerUsage[powerId].output += amount;
  }

  return remaining;
}

function choosePower(
  sim: SimulationState,
  fighter: FighterState,
  opponent: FighterState,
  distanceToFoe: number
): PowerDefinition | null {
  const config = sim.configs[fighter.id];
  const doctrine = DOCTRINE_PROFILES[config.doctrine];
  const hpRatio = fighter.hp / fighter.maxHp;
  const foeHpRatio = opponent.hp / opponent.maxHp;
  const plan = config.tacticalPlan;

  let bestPower: PowerDefinition | null = null;
  let bestScore = -1;

  for (const pid of config.powerIds) {
    const power = sim.powersById[pid];
    if (!power) continue;
    if ((fighter.cooldowns[pid] ?? 0) > 0) continue;
    if (fighter.energy < power.energyCost) continue;
    if (power.category !== 'defense' && power.category !== 'restore' && distanceToFoe > power.range * 1.05) {
      continue;
    }

    let score = doctrine.priorityWeights[power.category] * 10;

    if (plan?.priorityPowerId === power.id) {
      score += 5.5;
    }

    if (power.category === 'restore') {
      if (hpRatio > 0.88) continue;
      score += (1 - hpRatio) * 26;
    } else if (power.category === 'defense') {
      if (fighter.shield > 120) continue;
      score += (1 - hpRatio) * 14 + (opponent.activeCast ? 14 : 0);
    } else if (power.category === 'control') {
      if (opponent.stunTimer > 0.4) {
        score -= 8;
      } else {
        score += (opponent.activeCast ? 10 : 4) + (hpRatio < 0.45 ? 5 : 0);
      }
    } else {
      // Strike bonus when foe is stunned or low HP
      if (opponent.stunTimer > 0.1) score += 8;
      if (foeHpRatio < 0.35) score += 7;
      if (plan) score += plan.aggression * 4;
    }

    // Add tiny deterministic variety so identical setups still feel lively
    score += nextRand(sim) * 3.2;

    if (score > bestScore) {
      bestScore = score;
      bestPower = power;
    }
  }

  return bestPower;
}

function resolveCast(
  sim: SimulationState,
  fighter: FighterState,
  opponent: FighterState,
  audioEvents: AudioEventType[]
) {
  const cast = fighter.activeCast;
  if (!cast) return;
  const power = sim.powersById[cast.powerId];
  if (!power) {
    cast.resolved = true;
    return;
  }

  cast.resolved = true;
  fighter.powersCast += 1;
  fighter.energy = Math.max(0, fighter.energy - power.energyCost);
  fighter.cooldowns[power.id] = power.cooldown * (fighter.surgeTimer > 0 ? 0.65 : 1);
  if (!fighter.powerUsage[power.id]) {
    fighter.powerUsage[power.id] = { casts: 0, output: 0 };
  }
  fighter.powerUsage[power.id].casts += 1;

  const dx = opponent.x - fighter.x;
  const dy = opponent.y - fighter.y;
  const d = Math.max(1, Math.hypot(dx, dy));
  const nx = dx / d;
  const ny = dy / d;

  if (power.effectType === 'shield') {
    const added = Math.min(power.magnitude, fighter.maxShield - fighter.shield);
    fighter.shield = Math.min(fighter.maxShield, fighter.shield + power.magnitude);
    fighter.powerUsage[power.id].output += Math.round(added);
    sim.effects.push({
      id: sim.nextEntityId++,
      type: 'shield',
      x1: fighter.x,
      y1: fighter.y,
      x2: fighter.x,
      y2: fighter.y,
      radius: 56,
      color: power.color,
      life: 0.55,
      maxLife: 0.55,
    });
    pushCallout(sim, fighter.x, fighter.y - 36, `+${power.magnitude} Shield`, power.color, 1.0);
    pushLog(sim, fighter.id, 'cast', `${fighter.name} raised ${power.name} (+${power.magnitude} shield).`, power.magnitude, power.name);
    audioEvents.push('shield');
    return;
  }

  if (power.effectType === 'drain') {
    const dealt = applyDamage(sim, fighter, opponent, power.magnitude * 0.65, power.id, power.name, audioEvents, false);
    const healed = Math.min(fighter.maxHp - fighter.hp, Math.round(power.magnitude));
    fighter.hp = Math.min(fighter.maxHp, fighter.hp + healed);
    fighter.healingDone += healed;
    fighter.powerUsage[power.id].output += healed;
    sim.effects.push({
      id: sim.nextEntityId++,
      type: 'drain',
      x1: opponent.x,
      y1: opponent.y,
      x2: fighter.x,
      y2: fighter.y,
      radius: 26,
      color: power.color,
      life: 0.45,
      maxLife: 0.45,
    });
    if (healed > 0) {
      pushCallout(sim, fighter.x, fighter.y - 34, `+${healed} HP`, '#059669', 1.05);
    }
    pushLog(sim, fighter.id, 'heal', `${fighter.name} cast ${power.name} (+${healed} HP, ${dealt} dmg).`, healed, power.name);
    audioEvents.push('drain');
    return;
  }

  if (power.effectType === 'beam') {
    const hit = d <= power.range + opponent.radius + 16;
    sim.effects.push({
      id: sim.nextEntityId++,
      type: 'beam',
      x1: fighter.x + nx * 20,
      y1: fighter.y + ny * 20,
      x2: opponent.x,
      y2: opponent.y,
      radius: 18,
      color: power.color,
      life: 0.34,
      maxLife: 0.34,
    });
    if (hit) {
      const dealt = applyDamage(sim, fighter, opponent, power.magnitude, power.id, power.name, audioEvents, true);
      opponent.vx += nx * 180;
      opponent.vy += ny * 180;
      pushLog(sim, fighter.id, 'hit', `${fighter.name} fired ${power.name} for ${dealt} damage.`, dealt, power.name);
    } else {
      pushLog(sim, fighter.id, 'cast', `${fighter.name} fired ${power.name} (evaded).`, 0, power.name);
    }
    audioEvents.push('beam');
    return;
  }

  if (power.effectType === 'volley') {
    const spread = [-0.22, 0, 0.22];
    const baseAngle = Math.atan2(ny, nx);
    for (const offset of spread) {
      const a = baseAngle + offset;
      sim.projectiles.push({
        id: sim.nextEntityId++,
        owner: fighter.id,
        powerId: power.id,
        x: fighter.x + Math.cos(a) * 26,
        y: fighter.y + Math.sin(a) * 26,
        vx: Math.cos(a) * 470,
        vy: Math.sin(a) * 470,
        radius: 9,
        damage: power.magnitude,
        color: power.color,
        life: 1.4,
        maxLife: 1.4,
        stunDuration: power.stunDuration,
        isDrain: false,
      });
    }
    pushLog(sim, fighter.id, 'cast', `${fighter.name} launched ${power.name} (3 bolts).`, power.magnitude * 3, power.name);
    audioEvents.push('volley');
    return;
  }

  if (power.effectType === 'nova') {
    sim.effects.push({
      id: sim.nextEntityId++,
      type: 'nova',
      x1: fighter.x,
      y1: fighter.y,
      x2: fighter.x,
      y2: fighter.y,
      radius: power.aoeRadius,
      color: power.color,
      life: 0.42,
      maxLife: 0.42,
    });
    if (d <= power.aoeRadius + opponent.radius) {
      const dealt = applyDamage(sim, fighter, opponent, power.magnitude, power.id, power.name, audioEvents, true);
      opponent.vx += nx * 260;
      opponent.vy += ny * 260;
      if (power.stunDuration > 0) {
        opponent.stunTimer = Math.max(opponent.stunTimer, power.stunDuration);
        fighter.stunsLanded += 1;
      }
      pushLog(sim, fighter.id, 'hit', `${fighter.name} detonated ${power.name} for ${dealt} damage.`, dealt, power.name);
    } else {
      pushLog(sim, fighter.id, 'cast', `${fighter.name} detonated ${power.name} (out of range).`, 0, power.name);
    }
    audioEvents.push('nova');
    return;
  }

  if (power.effectType === 'dash') {
    const travel = Math.min(d - 42, 200);
    const steps = 5;
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      fighter.dashTrail.push({
        x: fighter.x + nx * travel * t,
        y: fighter.y + ny * travel * t,
        alpha: 0.3 + t * 0.55,
      });
    }
    fighter.x += nx * Math.max(0, travel);
    fighter.y += ny * Math.max(0, travel);
    keepInsideArena(sim, fighter);

    const newDist = dist(fighter.x, fighter.y, opponent.x, opponent.y);
    if (newDist <= power.aoeRadius + opponent.radius + 14) {
      const dealt = applyDamage(sim, fighter, opponent, power.magnitude, power.id, power.name, audioEvents, true);
      opponent.vx += nx * 210;
      opponent.vy += ny * 210;
      if (power.stunDuration > 0) {
        opponent.stunTimer = Math.max(opponent.stunTimer, power.stunDuration);
        fighter.stunsLanded += 1;
      }
      pushLog(sim, fighter.id, 'hit', `${fighter.name} struck with ${power.name} for ${dealt} damage.`, dealt, power.name);
    } else {
      pushLog(sim, fighter.id, 'cast', `${fighter.name} dashed with ${power.name}.`, 0, power.name);
    }
    audioEvents.push('dash');
    return;
  }

  if (power.effectType === 'tether') {
    sim.effects.push({
      id: sim.nextEntityId++,
      type: 'tether',
      x1: fighter.x,
      y1: fighter.y,
      x2: opponent.x,
      y2: opponent.y,
      radius: power.aoeRadius,
      color: power.color,
      life: 0.48,
      maxLife: 0.48,
    });
    if (d <= power.range + opponent.radius + 20) {
      const dealt = applyDamage(sim, fighter, opponent, power.magnitude, power.id, power.name, audioEvents, false);
      const stun = Math.max(0.45, power.stunDuration);
      opponent.stunTimer = Math.max(opponent.stunTimer, stun);
      // Cancel opponent windup if not yet resolved!
      if (opponent.activeCast && !opponent.activeCast.resolved) {
        pushCallout(sim, opponent.x, opponent.y - 42, 'Interrupt', '#6D28D9', 1.0);
        opponent.activeCast = null;
      }
      fighter.stunsLanded += 1;
      pushCallout(sim, opponent.x, opponent.y - 30, `Stun ${stun.toFixed(1)}s`, power.color, 0.95);
      pushLog(sim, fighter.id, 'stun', `${fighter.name} snared ${opponent.name} with ${power.name} (${stun.toFixed(1)}s stun, ${dealt} dmg).`, dealt, power.name);
    }
    audioEvents.push('tether');
  }
}

function keepInsideArena(sim: SimulationState, fighter: FighterState) {
  const dx = fighter.x - sim.centerX;
  const dy = fighter.y - sim.centerY;
  const d = Math.hypot(dx, dy);
  const maxR = sim.arenaRadius - fighter.radius - 6;
  if (d > maxR && d > 0) {
    fighter.x = sim.centerX + (dx / d) * maxR;
    fighter.y = sim.centerY + (dy / d) * maxR;
  }
}

function updateFighter(
  sim: SimulationState,
  fighter: FighterState,
  opponent: FighterState,
  dt: number,
  audioEvents: AudioEventType[]
) {
  const config = sim.configs[fighter.id];
  const doctrine = DOCTRINE_PROFILES[config.doctrine];
  const plan = config.tacticalPlan;

  // Decay visual timers
  fighter.hitFlashTimer = Math.max(0, fighter.hitFlashTimer - dt);
  fighter.surgeTimer = Math.max(0, fighter.surgeTimer - dt);
  fighter.ghostHp += (fighter.hp - fighter.ghostHp) * Math.min(1, dt * 4.2);

  for (let i = fighter.dashTrail.length - 1; i >= 0; i--) {
    fighter.dashTrail[i].alpha -= dt * 2.4;
    if (fighter.dashTrail[i].alpha <= 0) {
      fighter.dashTrail.splice(i, 1);
    }
  }

  // Cooldowns and energy regen
  const cdRate = fighter.surgeTimer > 0 ? 1.5 : 1.0;
  for (const pid of Object.keys(fighter.cooldowns)) {
    fighter.cooldowns[pid] = Math.max(0, fighter.cooldowns[pid] - dt * cdRate);
  }
  fighter.basicAttackCooldown = Math.max(0, fighter.basicAttackCooldown - dt * cdRate);
  fighter.energy = Math.min(fighter.maxEnergy, fighter.energy + ENERGY_REGEN_PER_SEC * (fighter.surgeTimer > 0 ? 1.7 : 1) * dt);

  const dx = opponent.x - fighter.x;
  const dy = opponent.y - fighter.y;
  const d = Math.max(1, Math.hypot(dx, dy));
  const nx = dx / d;
  const ny = dy / d;
  fighter.angle = Math.atan2(dy, dx);

  // Stunned?
  if (fighter.stunTimer > 0) {
    fighter.stunTimer = Math.max(0, fighter.stunTimer - dt);
    fighter.vx *= 0.86;
    fighter.vy *= 0.86;
    fighter.x += fighter.vx * dt;
    fighter.y += fighter.vy * dt;
    keepInsideArena(sim, fighter);
    return;
  }

  // Progress active power cast
  if (fighter.activeCast) {
    fighter.activeCast.elapsed += dt;
    fighter.vx *= 0.85;
    fighter.vy *= 0.85;
    if (!fighter.activeCast.resolved && fighter.activeCast.elapsed >= fighter.activeCast.windup) {
      resolveCast(sim, fighter, opponent, audioEvents);
    }
    if (fighter.activeCast && fighter.activeCast.elapsed >= fighter.activeCast.windup + 0.14) {
      fighter.activeCast = null;
    }
  } else {
    // AI spacing and movement decision
    fighter.strafeSwapTimer -= dt;
    if (fighter.strafeSwapTimer <= 0) {
      fighter.strafeDir = nextRand(sim) > 0.5 ? 1 : -1;
      fighter.strafeSwapTimer = 1.6 + nextRand(sim) * 1.8;
    }

    const hpRatio = fighter.hp / fighter.maxHp;
    const kiteThreshold = plan ? plan.kiteThreshold : doctrine.kiteThreshold;
    const basePref = plan ? plan.preferredRange : doctrine.preferredRange;
    const desiredRange = hpRatio < kiteThreshold ? Math.min(340, basePref + 85) : basePref;

    let moveX = 0;
    let moveY = 0;
    if (d > desiredRange + 26) {
      moveX += nx;
      moveY += ny;
    } else if (d < desiredRange - 36) {
      moveX -= nx * 0.9;
      moveY -= ny * 0.9;
    }

    // Perpendicular strafe for dynamic combat motion
    const strafeWeight = config.doctrine === 'opportunist' ? 0.95 : 0.65;
    moveX += -ny * fighter.strafeDir * strafeWeight;
    moveY += nx * fighter.strafeDir * strafeWeight;

    // Gentle pull away from arena wall
    const fromCenterX = fighter.x - sim.centerX;
    const fromCenterY = fighter.y - sim.centerY;
    const distFromCenter = Math.hypot(fromCenterX, fromCenterY);
    if (distFromCenter > sim.arenaRadius - 68 && distFromCenter > 0) {
      moveX -= (fromCenterX / distFromCenter) * 0.85;
      moveY -= (fromCenterY / distFromCenter) * 0.85;
    }

    const moveLen = Math.hypot(moveX, moveY) || 1;
    const speed = doctrine.moveSpeed * (fighter.surgeTimer > 0 ? 1.18 : 1);
    fighter.vx += ((moveX / moveLen) * speed - fighter.vx) * Math.min(1, dt * 8);
    fighter.vy += ((moveY / moveLen) * speed - fighter.vy) * Math.min(1, dt * 8);

    // Pick next power to cast
    const power = choosePower(sim, fighter, opponent, d);
    if (power) {
      const windup =
        power.category === 'defense' || power.category === 'restore'
          ? 0.2
          : power.effectType === 'nova' || power.effectType === 'beam'
            ? 0.36
            : 0.26;
      fighter.activeCast = {
        powerId: power.id,
        powerName: power.name,
        category: power.category,
        effectType: power.effectType,
        color: power.color,
        elapsed: 0,
        windup,
        targetX: opponent.x,
        targetY: opponent.y,
        resolved: false,
      };
    } else if (fighter.basicAttackCooldown <= 0 && d <= 470) {
      // Steady basic skirmish bolt so combat feels continuously alive
      fighter.basicAttackCooldown = BASIC_ATTACK_COOLDOWN;
      sim.projectiles.push({
        id: sim.nextEntityId++,
        owner: fighter.id,
        powerId: null,
        x: fighter.x + nx * 24,
        y: fighter.y + ny * 24,
        vx: nx * BASIC_PROJECTILE_SPEED,
        vy: ny * BASIC_PROJECTILE_SPEED,
        radius: 5.5,
        damage: BASIC_ATTACK_DAMAGE,
        color: fighter.color,
        life: 1.25,
        maxLife: 1.25,
        stunDuration: 0,
        isDrain: false,
      });
    }
  }

  fighter.x += fighter.vx * dt;
  fighter.y += fighter.vy * dt;
  keepInsideArena(sim, fighter);
}

export function triggerUserSurge(sim: SimulationState, side: SideId): boolean {
  if (sim.phase !== 'fighting') return false;
  const fighter = sim.fighters[side];
  fighter.energy = Math.min(fighter.maxEnergy, fighter.energy + 45);
  fighter.surgeTimer = 4.0;
  for (const pid of Object.keys(fighter.cooldowns)) {
    fighter.cooldowns[pid] = Math.max(0, fighter.cooldowns[pid] - 2.0);
  }
  sim.surgesUsed += 1;
  sim.effects.push({
    id: sim.nextEntityId++,
    type: 'surge',
    x1: fighter.x,
    y1: fighter.y,
    x2: fighter.x,
    y2: fighter.y,
    radius: 74,
    color: fighter.color,
    life: 0.55,
    maxLife: 0.55,
  });
  pushCallout(sim, fighter.x, fighter.y - 42, 'Surge +45', fighter.color, 1.15);
  pushLog(sim, side, 'surge', `Tactical Surge boosted ${fighter.name}'s energy and cooldown tempo.`);
  return true;
}

export function stepAmbientSparring(sim: SimulationState, rawDt: number): void {
  const dt = Math.min(rawDt, 0.05);
  sim.elapsed += dt;
  const s = sim.fighters.solaris;
  const v = sim.fighters.vesper;

  const orbitR = 148;
  const t = sim.elapsed * 0.55;
  s.x = sim.centerX + Math.cos(t + Math.PI) * orbitR;
  s.y = sim.centerY + Math.sin(t + Math.PI) * (orbitR * 0.62);
  v.x = sim.centerX + Math.cos(t) * orbitR;
  v.y = sim.centerY + Math.sin(t) * (orbitR * 0.62);
  s.angle = Math.atan2(v.y - s.y, v.x - s.x);
  v.angle = Math.atan2(s.y - v.y, s.x - v.x);
}

export function stepSimulation(sim: SimulationState, rawDt: number): StepResult {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  const audioEvents: AudioEventType[] = [];

  // Decay screen trauma smoothly even during hitstop
  sim.trauma = Math.max(0, sim.trauma - dt * 1.9);

  // Decay floating callouts and visual effects
  for (let i = sim.effects.length - 1; i >= 0; i--) {
    sim.effects[i].life -= dt;
    if (sim.effects[i].life <= 0) sim.effects.splice(i, 1);
  }
  for (let i = sim.callouts.length - 1; i >= 0; i--) {
    sim.callouts[i].y += sim.callouts[i].vy * dt;
    sim.callouts[i].vy *= 0.94;
    sim.callouts[i].life -= dt;
    if (sim.callouts[i].life <= 0) sim.callouts.splice(i, 1);
  }

  if (sim.phase === 'ready' || sim.phase === 'finished') {
    return { audioEvents, battleFinished: false };
  }

  if (sim.phase === 'ko_beat') {
    sim.koBeatTimer += dt;
    if (sim.winner && sim.winner !== 'draw') {
      const loser = sim.fighters[getOpponentId(sim.winner)];
      loser.koProgress = clamp(sim.koBeatTimer / 0.72, 0, 1);
    }
    if (sim.koBeatTimer >= 0.75) {
      sim.phase = 'finished';
      audioEvents.push('victory');
      return { audioEvents, battleFinished: true };
    }
    return { audioEvents, battleFinished: false };
  }

  // Hitstop freeze frame for heavy impact juice
  if (sim.hitstopTimer > 0) {
    sim.hitstopTimer = Math.max(0, sim.hitstopTimer - dt);
    return { audioEvents, battleFinished: false };
  }

  sim.elapsed += dt;

  const solaris = sim.fighters.solaris;
  const vesper = sim.fighters.vesper;

  updateFighter(sim, solaris, vesper, dt, audioEvents);
  updateFighter(sim, vesper, solaris, dt, audioEvents);

  // Keep fighters from overlapping
  const sepDx = vesper.x - solaris.x;
  const sepDy = vesper.y - solaris.y;
  const sepD = Math.hypot(sepDx, sepDy) || 1;
  const minSep = solaris.radius + vesper.radius + 8;
  if (sepD < minSep) {
    const push = (minSep - sepD) * 0.5;
    const ux = sepDx / sepD;
    const uy = sepDy / sepD;
    solaris.x -= ux * push;
    solaris.y -= uy * push;
    vesper.x += ux * push;
    vesper.y += uy * push;
    keepInsideArena(sim, solaris);
    keepInsideArena(sim, vesper);
  }

  // Step projectiles
  for (let i = sim.projectiles.length - 1; i >= 0; i--) {
    const p = sim.projectiles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;

    const target = sim.fighters[getOpponentId(p.owner)];
    const attacker = sim.fighters[p.owner];
    if (dist(p.x, p.y, target.x, target.y) <= p.radius + target.radius) {
      const powerName = p.powerId ? sim.powersById[p.powerId]?.name ?? 'Power' : 'Skirmish Bolt';
      applyDamage(sim, attacker, target, p.damage, p.powerId, powerName, audioEvents, false);
      if (p.stunDuration > 0) {
        target.stunTimer = Math.max(target.stunTimer, p.stunDuration);
        attacker.stunsLanded += 1;
      }
      sim.projectiles.splice(i, 1);
      continue;
    }

    if (p.life <= 0 || dist(p.x, p.y, sim.centerX, sim.centerY) > sim.arenaRadius + 24) {
      sim.projectiles.splice(i, 1);
    }
  }

  // Record timeline snapshot every 2.0s for the Dashboard HP curve chart
  if (sim.elapsed - sim.lastSampleTime >= 2.0) {
    sim.lastSampleTime = sim.elapsed;
    sim.timeline.push({
      time: Number(sim.elapsed.toFixed(1)),
      solarisHp: Math.round(solaris.hp),
      vesperHp: Math.round(vesper.hp),
    });
  }

  // Win / KO / Timeout checks
  if (solaris.hp <= 0 || vesper.hp <= 0) {
    sim.phase = 'ko_beat';
    sim.koBeatTimer = 0;
    sim.winReason = 'ko';
    sim.trauma = 0.75;
    if (solaris.hp <= 0 && vesper.hp <= 0) {
      sim.winner = 'draw';
      pushLog(sim, 'system', 'ko', 'Double knockout! Match ends in a draw.');
    } else if (vesper.hp <= 0) {
      sim.winner = 'solaris';
      sim.effects.push({
        id: sim.nextEntityId++,
        type: 'ko',
        x1: vesper.x,
        y1: vesper.y,
        x2: vesper.x,
        y2: vesper.y,
        radius: 110,
        color: solaris.color,
        life: 0.7,
        maxLife: 0.7,
      });
      pushLog(sim, 'solaris', 'ko', `${solaris.name} knocked out ${vesper.name} in ${sim.elapsed.toFixed(1)}s.`);
    } else {
      sim.winner = 'vesper';
      sim.effects.push({
        id: sim.nextEntityId++,
        type: 'ko',
        x1: solaris.x,
        y1: solaris.y,
        x2: solaris.x,
        y2: solaris.y,
        radius: 110,
        color: vesper.color,
        life: 0.7,
        maxLife: 0.7,
      });
      pushLog(sim, 'vesper', 'ko', `${vesper.name} knocked out ${solaris.name} in ${sim.elapsed.toFixed(1)}s.`);
    }
    sim.timeline.push({
      time: Number(sim.elapsed.toFixed(1)),
      solarisHp: Math.round(solaris.hp),
      vesperHp: Math.round(vesper.hp),
    });
    audioEvents.push('ko');
  } else if (sim.elapsed >= sim.maxDuration) {
    sim.phase = 'finished';
    sim.winReason = 'timeout';
    if (solaris.hp > vesper.hp) sim.winner = 'solaris';
    else if (vesper.hp > solaris.hp) sim.winner = 'vesper';
    else sim.winner = 'draw';
    sim.timeline.push({
      time: Number(sim.elapsed.toFixed(1)),
      solarisHp: Math.round(solaris.hp),
      vesperHp: Math.round(vesper.hp),
    });
    audioEvents.push('victory');
    return { audioEvents, battleFinished: true };
  }

  return { audioEvents, battleFinished: false };
}

export function buildBattleRecord(sim: SimulationState, id: string): BattleRecord {
  const s = sim.fighters.solaris;
  const v = sim.fighters.vesper;

  let mvpPowerId = sim.configs.solaris.powerIds[0];
  let mvpPowerName = sim.powersById[mvpPowerId]?.name ?? 'Primary Power';
  let mvpSide: SideId | null = null;
  let bestOutput = -1;

  for (const side of ['solaris', 'vesper'] as SideId[]) {
    const f = sim.fighters[side];
    for (const [pid, usage] of Object.entries(f.powerUsage)) {
      if (usage.output > bestOutput) {
        bestOutput = usage.output;
        mvpPowerId = pid;
        mvpPowerName = sim.powersById[pid]?.name ?? pid;
        mvpSide = side;
      }
    }
  }

  const highlights: string[] = [];
  if (sim.winner === 'draw') {
    highlights.push(`Match concluded in a draw after ${sim.elapsed.toFixed(1)}s.`);
  } else if (sim.winner) {
    const winnerName = sim.fighters[sim.winner].name;
    const hpLeft = Math.round(sim.fighters[sim.winner].hp);
    highlights.push(`${winnerName} won by ${sim.winReason === 'ko' ? 'KO' : 'HP decision'} with ${hpLeft} HP left.`);
  }
  if (bestOutput > 0) {
    highlights.push(`${mvpPowerName} led all powers with ${Math.round(bestOutput)} total output.`);
  }
  const topBlockSide = s.damageBlocked >= v.damageBlocked ? s : v;
  if (topBlockSide.damageBlocked > 0) {
    highlights.push(`${topBlockSide.name} absorbed ${Math.round(topBlockSide.damageBlocked)} incoming damage via shields.`);
  }

  return {
    id,
    timestamp: Date.now(),
    duration: Number(sim.elapsed.toFixed(1)),
    winner: sim.winner ?? 'draw',
    winReason: sim.winReason ?? 'ko',
    mvpPowerName,
    mvpPowerId,
    mvpSide,
    surgesUsed: sim.surgesUsed,
    solaris: {
      name: s.name,
      doctrine: s.doctrine,
      powerIds: [...sim.configs.solaris.powerIds] as [string, string, string],
      powerNames: sim.configs.solaris.powerIds.map((pid) => sim.powersById[pid]?.name ?? pid),
      finalHp: Math.round(s.hp),
      maxHp: s.maxHp,
      damageDealt: Math.round(s.damageDealt),
      damageBlocked: Math.round(s.damageBlocked),
      healingDone: Math.round(s.healingDone),
      powersCast: s.powersCast,
      stunsLanded: s.stunsLanded,
      powerUsage: { ...s.powerUsage },
    },
    vesper: {
      name: v.name,
      doctrine: v.doctrine,
      powerIds: [...sim.configs.vesper.powerIds] as [string, string, string],
      powerNames: sim.configs.vesper.powerIds.map((pid) => sim.powersById[pid]?.name ?? pid),
      finalHp: Math.round(v.hp),
      maxHp: v.maxHp,
      damageDealt: Math.round(v.damageDealt),
      damageBlocked: Math.round(v.damageBlocked),
      healingDone: Math.round(v.healingDone),
      powersCast: v.powersCast,
      stunsLanded: v.stunsLanded,
      powerUsage: { ...v.powerUsage },
    },
    timeline: [...sim.timeline],
    highlights,
    analysis: null,
  };
}
