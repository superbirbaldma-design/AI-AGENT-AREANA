import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIGS, PRESET_POWERS } from './presets';
import { buildBattleRecord, createSimulation, stepSimulation, triggerUserSurge } from './engine';

test('simulation starts cleanly and reaches a decisive KO or timeout finish', () => {
  const sim = createSimulation(DEFAULT_CONFIGS, PRESET_POWERS, 42);
  assert.equal(sim.phase, 'ready');
  sim.phase = 'fighting';

  let steps = 0;
  let finished = false;
  while (steps < 4000 && !finished) {
    const res = stepSimulation(sim, 0.04);
    finished = res.battleFinished;
    steps += 1;
  }

  assert.equal(finished, true, 'battle must conclude cleanly');
  assert.equal(sim.phase, 'finished');
  assert.ok(sim.winner === 'solaris' || sim.winner === 'vesper' || sim.winner === 'draw');
  assert.ok(sim.timeline.length >= 2, 'timeline snapshots must be recorded');

  const record = buildBattleRecord(sim, 'test-battle-1');
  assert.equal(record.id, 'test-battle-1');
  assert.equal(record.winner, sim.winner);
  assert.ok(record.solaris.damageDealt + record.vesper.damageDealt > 0);
  assert.ok(record.solaris.powersCast + record.vesper.powersCast > 0);
});

test('clamps large delta-time spikes so fighters stay inside arena bounds', () => {
  const sim = createSimulation(DEFAULT_CONFIGS, PRESET_POWERS, 7);
  sim.phase = 'fighting';

  for (let i = 0; i < 100; i++) {
    stepSimulation(sim, 2.5); // huge spike clamped internally to 0.05s
    const sDist = Math.hypot(sim.fighters.solaris.x - sim.centerX, sim.fighters.solaris.y - sim.centerY);
    const vDist = Math.hypot(sim.fighters.vesper.x - sim.centerX, sim.fighters.vesper.y - sim.centerY);
    assert.ok(sDist <= sim.arenaRadius, 'solaris must remain inside arena');
    assert.ok(vDist <= sim.arenaRadius, 'vesper must remain inside arena');
  }
});

test('triggerUserSurge boosts energy, speeds cooldowns, and logs the event', () => {
  const sim = createSimulation(DEFAULT_CONFIGS, PRESET_POWERS, 99);
  assert.equal(triggerUserSurge(sim, 'solaris'), false, 'cannot surge before fighting starts');

  sim.phase = 'fighting';
  sim.fighters.solaris.energy = 20;
  const triggered = triggerUserSurge(sim, 'solaris');
  assert.equal(triggered, true);
  assert.equal(sim.fighters.solaris.energy, 65);
  assert.equal(sim.surgesUsed, 1);
  assert.ok(sim.fighters.solaris.surgeTimer > 0);
  assert.ok(sim.logs.some((l) => l.type === 'surge'));
});

test('shield absorption reduces incoming HP loss and credits damageBlocked', () => {
  const sim = createSimulation(
    {
      solaris: {
        ...DEFAULT_CONFIGS.solaris,
        powerIds: ['bastion-plate', 'aegis-dome', 'bastion-plate'],
      },
      vesper: {
        ...DEFAULT_CONFIGS.vesper,
        powerIds: ['solar-lance', 'prism-volley', 'helios-nova'],
      },
    },
    PRESET_POWERS,
    2026
  );
  sim.phase = 'fighting';

  let steps = 0;
  let finished = false;
  while (steps < 1200 && !finished) {
    const res = stepSimulation(sim, 0.04);
    finished = res.battleFinished;
    steps += 1;
  }

  assert.ok(
    sim.fighters.solaris.damageBlocked > 0,
    'shield-heavy Solaris build must block measurable incoming damage'
  );
});
