import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESET_POWERS, SEEDED_BATTLES } from './presets';
import {
  computeAgentProfile,
  computeDashboardMetrics,
  computePowerPerformance,
  filterBattleHistory,
  formatCsvReport,
  sanitizeForgedPower,
} from './analytics';

test('computeDashboardMetrics accurately aggregates seeded battles', () => {
  const metrics = computeDashboardMetrics(SEEDED_BATTLES);
  assert.equal(metrics.totalBattles, 6);
  assert.equal(metrics.solarisWins, 3);
  assert.equal(metrics.vesperWins, 3);
  assert.equal(metrics.solarisWinRate, 50);
  assert.equal(metrics.vesperWinRate, 50);
  assert.ok(metrics.avgDuration > 30 && metrics.avgDuration < 60);
  assert.ok(metrics.totalDamage > 5000);
});

test('computeDashboardMetrics handles empty history safely', () => {
  const metrics = computeDashboardMetrics([]);
  assert.equal(metrics.totalBattles, 0);
  assert.equal(metrics.solarisWinRate, 0);
  assert.equal(metrics.longestStreak, null);
});

test('computePowerPerformance ranks powers and calculates win rate', () => {
  const rows = computePowerPerformance(SEEDED_BATTLES, PRESET_POWERS);
  assert.ok(rows.length >= 6);
  assert.ok(rows[0].totalOutput >= rows[1].totalOutput, 'rows should be sorted descending by output');
  const solarLance = rows.find((r) => r.powerId === 'solar-lance');
  assert.ok(solarLance);
  assert.ok(solarLance.uses > 0);
  assert.ok(solarLance.winRate >= 0 && solarLance.winRate <= 100);
});

test('filterBattleHistory filters by winner and search query', () => {
  const solarisOnly = filterBattleHistory(SEEDED_BATTLES, 'solaris', '');
  assert.equal(solarisOnly.length, 3);
  const byPower = filterBattleHistory(SEEDED_BATTLES, 'all', 'sunwell');
  assert.ok(byPower.length >= 2);
  const empty = filterBattleHistory(SEEDED_BATTLES, 'draw', '');
  assert.equal(empty.length, 0);
});

test('sanitizeForgedPower clamps extreme values and guards invalid fields', () => {
  const sanitized = sanitizeForgedPower(
    {
      name: 'Hyper Meteor',
      description: 'Massive meteor blast',
      category: 'invalid' as 'strike',
      effectType: 'nova',
      magnitude: 99999,
      energyCost: 2,
      cooldown: 0.2,
      range: 5000,
      color: 'not-a-color',
    },
    'custom-1',
    'ai'
  );

  assert.equal(sanitized.category, 'strike');
  assert.equal(sanitized.magnitude, 220);
  assert.equal(sanitized.energyCost, 18);
  assert.equal(sanitized.cooldown, 3.0);
  assert.equal(sanitized.range, 600);
  assert.match(sanitized.color, /^#[0-9a-fA-F]{6}$/);
  assert.equal(sanitized.isCustom, true);
});

test('computeAgentProfile and formatCsvReport produce valid structured outputs', () => {
  const profile = computeAgentProfile(['solar-lance', 'aegis-dome', 'frost-tether'], PRESET_POWERS);
  assert.ok(profile.attack > 0 && profile.defense > 0 && profile.control > 0);

  const csv = formatCsvReport(SEEDED_BATTLES.slice(0, 2));
  const lines = csv.split('\n');
  assert.equal(lines.length, 3);
  assert.ok(lines[0].includes('MVP Power'));
});
