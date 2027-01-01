import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTAINER_CONFIG, SURVIVAL_CONFIG, SHARK_CONFIG } from '../src/shared/gameConfig.js';
import { RaftSimulation } from '../src/shared/simulation.js';

test('Module 1: loadSave hydrates debris, clears stale hookedBy locks, and keeps debris drifting & hookable', () => {
  const sim = new RaftSimulation('DEB1', 42, 'normal');
  const p = sim.addPlayer('p1', '测试员', 0);
  sim.startGame('normal');

  // Export save, corrupt debris state, and reload
  const save = sim.exportSave();
  save.nav.windSpeed = Number.NaN as unknown as number;
  sim.debris[0].hookedBy = 'ghost-player-id';
  sim.debris[0].vx = Number.NaN;
  sim.debris[0].vz = Number.NaN;

  assert.equal(sim.loadSave(save), true);
  assert.ok(sim.debris.length > 0, 'debris pool must be populated after loadSave');
  assert.equal(sim.debris[0].hookedBy, null, 'stale hookedBy must be cleared on loadSave');
  assert.ok(Number.isFinite(sim.nav.windSpeed) && sim.nav.windSpeed > 0, 'windSpeed must be sanitized');

  const tracked = sim.debris[0];
  const x0 = tracked.x;
  const z0 = tracked.z;
  for (let i = 0; i < 20; i++) sim.step(0.05);
  const moved = Math.hypot(tracked.x - x0, tracked.z - z0);
  assert.ok(moved > 0.2, `debris must keep drifting after loadSave (moved=${moved.toFixed(3)})`);

  // Orphan hookedBy created during live play must auto-release on next tick
  tracked.hookedBy = 'missing-player';
  sim.step(0.05);
  assert.equal(tracked.hookedBy, null, 'orphan hookedBy must auto-release so debris remains pickable/hookable');
  assert.ok(p.hook.phase === 'idle', 'player hook must be idle after loadSave');
});

test('Module 2: solo death & team wipe trigger fixed-countdown raft respawn without deleting raft or ending room', () => {
  const sim = new RaftSimulation('RSP1', 77, 'normal');
  const p1 = sim.addPlayer('p1', '甲', 0);
  const p2 = sim.addPlayer('p2', '乙', 1);
  sim.startGame('normal');

  // Put loose item in backpack slot (beyond hotbar) and keep tool in slot 0
  p1.inventory[CONTAINER_CONFIG.HOTBAR_SLOTS] = { itemId: 'wood', qty: 5 };
  const tileCountBefore = sim.tiles.size;

  // Solo death
  p1.hp = 0;
  sim.step(0.05);
  assert.equal(p1.downed, true);
  assert.equal(sim.phase, 'playing', 'solo death must not end the room');
  assert.ok((p1.respawnTimer ?? 0) > 0 && (p1.respawnTimer ?? 0) <= SURVIVAL_CONFIG.RESPAWN_COUNTDOWN_SECONDS);

  // Advance countdown past respawn time
  for (let i = 0; i < Math.ceil(SURVIVAL_CONFIG.RESPAWN_COUNTDOWN_SECONDS / 0.05) + 4; i++) {
    sim.step(0.05);
  }
  assert.equal(p1.downed, false, 'player must auto-respawn after fixed countdown');
  assert.ok(p1.hp >= SURVIVAL_CONFIG.RESPAWN_HP, `player should respawn with at least ${SURVIVAL_CONFIG.RESPAWN_HP} HP (got ${p1.hp})`);
  assert.ok((p1.invulnTimer ?? 0) > 0, 'player must receive post-respawn invulnerability window');
  assert.equal(p1.inventory[CONTAINER_CONFIG.HOTBAR_SLOTS], null, 'normal death clears loose backpack slot');
  assert.ok(p1.inventory[0] !== null, 'hotbar survival tool should be preserved');
  assert.equal(sim.tiles.size, tileCountBefore, 'raft tiles must remain intact');

  // Team wipe
  p1.hp = 0;
  p2.hp = 0;
  sim.step(0.05);
  assert.equal(sim.phase, 'playing', 'team wipe must NOT end game or delete save');
  assert.ok(sim.wipeRespawnTimer > 0, 'team wipe must start collective respawn countdown');

  for (let i = 0; i < Math.ceil(SURVIVAL_CONFIG.WIPE_RESPAWN_COUNTDOWN_SECONDS / 0.05) + 6; i++) {
    sim.step(0.05);
  }
  assert.equal(sim.phase, 'playing');
  assert.equal(p1.downed, false);
  assert.equal(p2.downed, false);
  assert.equal(sim.tiles.size, tileCountBefore, 'raft structure must be preserved after team wipe');
});

test('Module 3: debug toggleFreeBuild bypasses material checks & deduction for craft and build', () => {
  const sim = new RaftSimulation('FRB1', 99, 'normal');
  const p = sim.addPlayer('p1', '建造师', 0);
  sim.startGame('normal');

  // Clear player inventory completely
  p.inventory.fill(null);

  // Without freeBuild, craft fails
  sim.handleAction(p.id, { type: 'action', action: 'craft', recipeId: 'rope' });
  assert.equal(p.inventory.some((s) => s?.itemId === 'rope'), false, 'cannot craft without mats when freeBuild is off');

  // Enable freeBuild
  const res = sim.handleDebugCommand(p.id, { kind: 'toggleFreeBuild' });
  assert.equal(res.ok, true);
  assert.equal(sim.debugFlags.freeBuild, true);

  // Craft succeeds with zero mats
  sim.handleAction(p.id, { type: 'action', action: 'craft', recipeId: 'rope' });
  assert.equal(p.inventory.some((s) => s?.itemId === 'rope'), true, 'must craft freely when freeBuild is on');

  // Build foundation succeeds with zero mats
  const beforeTiles = sim.tiles.size;
  sim.handleAction(p.id, { type: 'action', action: 'build', gx: 1, gz: 0, buildMode: 'tile', floor: 0 });
  assert.equal(sim.tiles.size, beforeTiles + 1, 'must expand raft freely when freeBuild is on');

  // Disable freeBuild -> restores normal requirement
  sim.handleDebugCommand(p.id, { kind: 'toggleFreeBuild' });
  assert.equal(sim.debugFlags.freeBuild, false);
  sim.handleAction(p.id, { type: 'action', action: 'build', gx: 2, gz: 0, buildMode: 'tile', floor: 0 });
  assert.equal(sim.tiles.size, beforeTiles + 1, 'must reject build without mats after turning freeBuild off');
});

test('Module 5: shark config matches official Raft numbers and skips freshly-respawned invulnerable swimmers', () => {
  assert.equal(SHARK_CONFIG.getMaxHp(1), 150, 'Bruce HP matches official Raft Normal (150)');
  assert.equal(SHARK_CONFIG.BITE_DAMAGE, 20, 'Raft chew bite deals 20 dmg (5 bites = 100 HP)');
  assert.equal(SHARK_CONFIG.PLAYER_BITE_DAMAGE, 30, 'Bruce player bite deals 30 dmg on Normal');
  assert.equal(SHARK_CONFIG.INTERRUPT_DAMAGE, 15, '15 dmg chases Bruce off (3 Wood / 2 Metal / 1 Titanium)');
  assert.equal(SHARK_CONFIG.RESPAWN_MIN, 180, 'Bruce respawns after 3 minutes (180s)');
  assert.ok(SHARK_CONFIG.TELEGRAPH_DURATION >= 1.5, 'shark bite must give clear warning telegraph');
  assert.ok(SHARK_CONFIG.PLAYER_BITE_COOLDOWN_MIN >= 1.5, 'swimmer attack recovery must prevent instant same-frame combo death');

  const sim = new RaftSimulation('SHK1', 123, 'normal');
  const p = sim.addPlayer('p1', '泳者', 0);
  sim.startGame('normal');
  p.x = 6;
  p.z = 6;
  p.inWater = true;
  p.invulnTimer = 4.0;
  sim.shark.biteCooldown = 0;
  sim.shark.phase = 'patrol';
  sim.step(0.05);
  assert.notEqual(sim.shark.targetPlayerId, p.id, 'shark must not immediately aggro freshly-respawned invulnerable player');
});
