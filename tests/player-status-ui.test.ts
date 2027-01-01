import assert from 'node:assert/strict';
import test from 'node:test';
import {
  STATUS_THRESHOLDS,
  evaluatePlayerStatus,
  type PlayerStatusInput,
} from '../src/shared/systems/statusEffects.js';
import {
  sampleHeartbeatPulse,
  stepStatusEdges,
} from '../src/client/render/statusEffectsOverlay.js';

function makePlayer(overrides: Partial<PlayerStatusInput> = {}): PlayerStatusInput {
  return {
    hp: 100,
    maxHp: 100,
    hunger: 85,
    bonusHunger: 0,
    thirst: 85,
    bonusThirst: 0,
    oxygen: 100,
    maxOxygen: 100,
    diving: false,
    downed: false,
    hitFlash: 0,
    invulnTimer: 0,
    ...overrides,
  };
}

test('evaluatePlayerStatus reports zero edge warnings for healthy player', () => {
  const report = evaluatePlayerStatus(makePlayer(), 'normal');
  assert.equal(report.hpSeverity, 'none');
  assert.equal(report.hungerSeverity, 'none');
  assert.equal(report.thirstSeverity, 'none');
  assert.equal(report.oxygenSeverity, 'none');
  assert.equal(report.edges.hpLow, 0);
  assert.equal(report.edges.thirstLow, 0);
  assert.equal(report.edges.hungerLow, 0);
  assert.equal(report.edges.oxygenLow, 0);
  assert.equal(report.edges.hitFlash, 0);
  assert.equal(report.edges.downed, 0);
  assert.equal(report.edges.draining, false);
  assert.equal(report.badges.length, 0);
});

test('evaluatePlayerStatus distinguishes warn, critical, and draining states for hunger/thirst/hp', () => {
  const warnReport = evaluatePlayerStatus(
    makePlayer({
      hp: STATUS_THRESHOLDS.HP_WARN - 5,
      hunger: STATUS_THRESHOLDS.HUNGER_WARN - 5,
      thirst: STATUS_THRESHOLDS.THIRST_WARN - 5,
    }),
    'normal'
  );
  assert.equal(warnReport.hpSeverity, 'warn');
  assert.equal(warnReport.hungerSeverity, 'warn');
  assert.equal(warnReport.thirstSeverity, 'warn');
  assert.ok(warnReport.edges.hpLow > 0);
  assert.ok(warnReport.edges.hungerLow > 0);
  assert.ok(warnReport.edges.thirstLow > 0);
  assert.equal(warnReport.edges.draining, false);
  assert.deepEqual(
    warnReport.badges.map((b) => b.id),
    ['hpLow', 'thirsty', 'hungry']
  );

  const critReport = evaluatePlayerStatus(
    makePlayer({ hp: 10, hunger: 0, thirst: 0 }),
    'normal'
  );
  assert.equal(critReport.hpSeverity, 'critical');
  assert.equal(critReport.hungerSeverity, 'critical');
  assert.equal(critReport.thirstSeverity, 'critical');
  assert.equal(critReport.isStarving, true);
  assert.equal(critReport.isDehydrating, true);
  assert.equal(critReport.edges.draining, true);
  assert.equal(critReport.edges.hpLow > warnReport.edges.hpLow, true);
  assert.equal(critReport.edges.hungerLow, 1);
  assert.equal(critReport.edges.thirstLow, 1);
  assert.deepEqual(
    critReport.badges.map((b) => b.id),
    ['hpCritical', 'dehydrating', 'starving']
  );
});

test('golden bonus bars suppress low hunger/thirst warnings and display positive badges', () => {
  const report = evaluatePlayerStatus(
    makePlayer({ hunger: 5, bonusHunger: 25, thirst: 4, bonusThirst: 18 }),
    'normal'
  );
  assert.equal(report.hungerSeverity, 'none');
  assert.equal(report.thirstSeverity, 'none');
  assert.equal(report.edges.hungerLow, 0);
  assert.equal(report.edges.thirstLow, 0);
  assert.equal(report.isStarving, false);
  assert.equal(report.isDehydrating, false);
  assert.deepEqual(
    report.badges.map((b) => b.id),
    ['goldenHunger', 'goldenThirst']
  );
});

test('creative difficulty suppresses starvation/dehydration HP-drain flags', () => {
  const report = evaluatePlayerStatus(
    makePlayer({ hunger: 0, thirst: 0 }),
    'creative'
  );
  assert.equal(report.isStarving, false);
  assert.equal(report.isDehydrating, false);
  assert.equal(report.edges.draining, false);
});

test('oxygen low/drowning, hitFlash, invuln, regen, and downed states behave accurately', () => {
  const divingLow = evaluatePlayerStatus(
    makePlayer({ diving: true, oxygen: 20, maxOxygen: 100 }),
    'normal'
  );
  assert.equal(divingLow.oxygenSeverity, 'warn');
  assert.ok(divingLow.edges.oxygenLow > 0);
  assert.equal(divingLow.isDrowning, false);

  const drowning = evaluatePlayerStatus(
    makePlayer({ diving: true, oxygen: 0, maxOxygen: 100, hitFlash: 0.35 }),
    'normal'
  );
  assert.equal(drowning.oxygenSeverity, 'critical');
  assert.equal(drowning.isDrowning, true);
  assert.equal(drowning.edges.draining, true);
  assert.equal(drowning.edges.oxygenLow, 1);
  assert.equal(drowning.edges.hitFlash, 1);
  assert.equal(drowning.badges[0]?.id, 'drowning');

  const regen = evaluatePlayerStatus(
    makePlayer({ hp: 70, hunger: 90, thirst: 90, invulnTimer: 2.5 }),
    'normal'
  );
  assert.equal(regen.isRegenerating, true);
  assert.deepEqual(
    regen.badges.map((b) => b.id),
    ['invuln', 'regen']
  );

  const downed = evaluatePlayerStatus(
    makePlayer({ hp: 0, downed: true, hunger: 0, thirst: 0 }),
    'normal'
  );
  assert.equal(downed.edges.downed, 1);
  assert.equal(downed.edges.hpLow, 0);
  assert.equal(downed.edges.hungerLow, 0);
  assert.equal(downed.edges.thirstLow, 0);
  assert.deepEqual(
    downed.badges.map((b) => b.id),
    ['downed']
  );
});

test('screen-edge smoothing and heartbeat curve remain bounded and responsive', () => {
  const start = { hpLow: 0, thirstLow: 0, hungerLow: 0, oxygenLow: 0, downed: 0, hitFlash: 0 };
  const target = {
    hpLow: 0.8,
    thirstLow: 0.5,
    hungerLow: 0.4,
    oxygenLow: 0.9,
    downed: 0,
    hitFlash: 0.75,
    draining: false,
  };
  const stepped = stepStatusEdges(start, target, 0.1);
  assert.ok(stepped.hpLow > 0 && stepped.hpLow < target.hpLow);
  assert.ok(stepped.thirstLow > 0 && stepped.thirstLow < target.thirstLow);
  assert.equal(stepped.hitFlash, 0.75, 'hitFlash must respond immediately without lag');

  const decayed = stepStatusEdges(stepped, { ...target, hitFlash: 0, hpLow: 0 }, 0.2);
  assert.equal(decayed.hitFlash, 0);
  assert.ok(decayed.hpLow < stepped.hpLow);

  const staticBeat = sampleHeartbeatPulse(0.14, 1, true);
  assert.equal(staticBeat, 0.65);
  const peakBeat = sampleHeartbeatPulse(0.14 / 1.8, 1, false);
  const troughBeat = sampleHeartbeatPulse(0.75 / 1.8, 1, false);
  assert.ok(peakBeat > troughBeat);
});
