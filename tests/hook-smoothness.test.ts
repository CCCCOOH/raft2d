import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HOOK_STATS,
  advanceHookCharge,
  getHookArcHeight,
  getHookFlightDuration,
  getHookThrowDistance,
  sampleHookFlightHeight,
} from '../src/shared/constants.js';
import { LocalPlayerPredictor } from '../src/client/prediction.js';
import { RaftSimulation } from '../src/shared/simulation.js';
import type { GameSnapshot } from '../src/shared/types.js';

function makePlayingFixture() {
  const sim = new RaftSimulation('HOOK1', 42, 'normal');
  sim.startGame('normal');
  sim.addPlayer('p1', 'Tester', 0);
  const snap = sim.snapshot();
  const me = snap.players.find((p) => p.id === 'p1')!;
  return { sim, snap, me };
}

test('SSOT hook trajectory helpers agree across short and max distances', () => {
  for (const hookId of Object.keys(HOOK_STATS) as Array<keyof typeof HOOK_STATS>) {
    const stat = HOOK_STATS[hookId];
    const minDist = getHookThrowDistance(hookId, 0);
    const maxDist = getHookThrowDistance(hookId, 1);
    assert.ok(minDist >= stat.minDist && minDist < maxDist);
    assert.equal(maxDist, stat.maxDist);

    const durShort = getHookFlightDuration(hookId, minDist);
    const durLong = getHookFlightDuration(hookId, maxDist);
    assert.ok(durShort >= 0.24 && durLong <= 0.68 && durLong >= durShort);

    const arcShort = getHookArcHeight(minDist);
    const arcLong = getHookArcHeight(maxDist);
    assert.ok(arcLong > arcShort);
    assert.ok(arcLong <= 3.4);

    // Height endpoints must match hand start (0.72) and splashdown (0.1)
    assert.ok(Math.abs(sampleHookFlightHeight(0, arcLong) - 0.72) < 1e-6);
    assert.ok(Math.abs(sampleHookFlightHeight(1, arcLong) - 0.1) < 1e-6);
    assert.ok(sampleHookFlightHeight(0.5, arcLong) > 1.5);
  }
});

test('server simulation uses exact SSOT hook arc height during flight', () => {
  const sim = new RaftSimulation('HOOK2', 77, 'normal');
  sim.startGame('normal');
  sim.addPlayer('p1', 'Caster', 0);
  const p = sim.snapshot().players.find((pl) => pl.id === 'p1')!;
  assert.equal(p.inventory[0]?.itemId, 'hookPlastic');

  sim.setInput('p1', {
    seq: 1,
    mx: 0,
    mz: 0,
    dt: 0,
    aimX: p.x + 10,
    aimZ: p.z,
    selectedHotbar: 0,
    buildMode: 'none',
    hookHeld: true,
    interactHeld: false,
    diveHeld: false,
  });
  for (let i = 0; i < 6; i++) sim.step(0.05);

  sim.setInput('p1', {
    seq: 2,
    mx: 0,
    mz: 0,
    dt: 0,
    aimX: p.x + 10,
    aimZ: p.z,
    selectedHotbar: 0,
    buildMode: 'none',
    hookHeld: false,
    interactHeld: false,
    diveHeld: false,
  });
  sim.step(0.05);
  const flyingSnap = sim.snapshot().players.find((pl) => pl.id === 'p1')!;
  assert.equal(flyingSnap.hook.phase, 'flying');
  const dist = Math.hypot(
    flyingSnap.hook.targetX - flyingSnap.hook.startX,
    flyingSnap.hook.targetZ - flyingSnap.hook.startZ
  );
  const expectedY = sampleHookFlightHeight(flyingSnap.hook.flightT, getHookArcHeight(dist), 0.72, 0.1);
  assert.ok(Math.abs(flyingSnap.hook.y - expectedY) < 0.02);
});

test('client predictor keeps charging past 1.8s and reels smoothly without popping', () => {
  const { snap, me } = makePlayingFixture();
  const predictor = new LocalPlayerPredictor();
  const dt = 1 / 60;
  let now = 1000;

  // Prime predictor
  predictor.stepAndReconcile(
    snap,
    me,
    { mx: 0, mz: 0, aimX: me.x + 12, aimZ: me.z, hookHeld: false, diveHeld: false, blocked: false },
    dt,
    now,
    snap.nav
  );

  // Hold hook charge for 2.6s (well past the old 1.8s snap-to-20Hz timeout)
  predictor.startLocalHookCharge('hookPlastic', 0, now);
  let pred = predictor.stepAndReconcile(
    snap,
    me,
    { mx: 0, mz: 0, aimX: me.x + 12, aimZ: me.z, hookHeld: true, diveHeld: false, blocked: false },
    dt,
    now,
    snap.nav
  );
  for (let i = 0; i < 156; i++) {
    now += dt * 1000;
    const staleServerMe = { ...me, hook: { ...me.hook, phase: 'charging' as const, charge: 0.42 } };
    const staleSnap: GameSnapshot = { ...snap, tick: snap.tick + Math.floor(i / 3) };
    pred = predictor.stepAndReconcile(
      staleSnap,
      staleServerMe,
      { mx: 0, mz: 0, aimX: me.x + 12, aimZ: me.z, hookHeld: true, diveHeld: false, blocked: false },
      dt,
      now,
      staleSnap.nav
    );
  }
  assert.equal(pred.hook.phase, 'charging');
  assert.ok(pred.hook.charge > 0.99, `expected smooth full charge, got ${pred.hook.charge}`);

  // Release and fly
  assert.equal(predictor.releaseLocalHook(me.x + 12, me.z, now), true);
  let prevX = pred.hook.x;
  let enteredReeling = false;
  for (let i = 0; i < 45; i++) {
    now += dt * 1000;
    pred = predictor.stepAndReconcile(
      snap,
      me,
      { mx: 0, mz: 0, aimX: me.x + 12, aimZ: me.z, hookHeld: false, diveHeld: false, blocked: false },
      dt,
      now,
      snap.nav
    );
    if (pred.hook.phase === 'reeling') {
      enteredReeling = true;
      break;
    }
    prevX = pred.hook.x;
  }
  assert.equal(enteredReeling, true, 'predictor should transition smoothly into reeling');
  assert.equal(predictor.isLocalHookReeling(), true);
  assert.ok(Math.abs(pred.hook.x - prevX) < 1.2, 'flying->reeling handoff must not pop');

  // Reeling frame-to-frame step must stay smooth while reconciling toward a slightly offset server hook
  const beforeX = pred.hook.x;
  const serverReeling = {
    ...me,
    hook: { ...pred.hook, phase: 'reeling' as const, x: pred.hook.x - 0.8, z: pred.hook.z },
  };
  const after = predictor.stepAndReconcile(
    { ...snap, tick: snap.tick + 10 },
    serverReeling,
    { mx: 0, mz: 0, aimX: me.x + 12, aimZ: me.z, hookHeld: false, diveHeld: false, blocked: false },
    dt,
    now + dt * 1000,
    snap.nav
  );
  const delta = Math.abs(after.hook.x - beforeX);
  assert.ok(delta > 0.05 && delta < 0.5, `expected damped reeling step, got delta=${delta}`);

  // Once server returns to idle after seeing cast, predictor clears cleanly
  const done = predictor.stepAndReconcile(
    { ...snap, tick: snap.tick + 11 },
    { ...me, hook: { ...me.hook, phase: 'idle' } },
    { mx: 0, mz: 0, aimX: me.x + 12, aimZ: me.z, hookHeld: false, diveHeld: false, blocked: false },
    dt,
    now + dt * 2000,
    snap.nav
  );
  assert.equal(done.hook.phase, 'idle');
  assert.equal(predictor.isLocalHookReeling(), false);
});

test('advanceHookCharge clamps smoothly to [0, 1]', () => {
  assert.equal(advanceHookCharge('hookPlastic', 0.99, 1.0), 1);
  assert.ok(advanceHookCharge('hookTitanium', 0.1, 0.05) > advanceHookCharge('hookPlastic', 0.1, 0.05));
});

test('server increments castId per throw, latches quick tap inside one tick, and avoids primary yank teleport', () => {
  const sim = new RaftSimulation('HOOK3', 99, 'normal');
  sim.startGame('normal');
  sim.addPlayer('p1', 'Tapper', 0);
  const p = sim.snapshot().players.find((pl) => pl.id === 'p1')!;
  const startCastId = p.hook.castId ?? 0;

  // Press + release within a single 50ms server tick (quick tap throw)
  sim.setInput('p1', {
    seq: 1,
    mx: 0,
    mz: 0,
    dt: 0,
    aimX: p.x + 8,
    aimZ: p.z,
    selectedHotbar: 0,
    buildMode: 'none',
    hookHeld: true,
    interactHeld: false,
    diveHeld: false,
  });
  sim.setInput('p1', {
    seq: 2,
    mx: 0,
    mz: 0,
    dt: 0,
    aimX: p.x + 8,
    aimZ: p.z,
    selectedHotbar: 0,
    buildMode: 'none',
    hookHeld: false,
    interactHeld: false,
    diveHeld: false,
  });

  sim.step(0.05);
  let snapP = sim.snapshot().players.find((pl) => pl.id === 'p1')!;
  assert.equal(snapP.hook.phase, 'flying', 'quick tap within one tick must still launch');
  assert.equal(snapP.hook.castId, startCastId + 1);

  // Advance until reeling
  for (let i = 0; i < 15 && snapP.hook.phase === 'flying'; i++) {
    sim.step(0.05);
    snapP = sim.snapshot().players.find((pl) => pl.id === 'p1')!;
  }
  assert.equal(snapP.hook.phase, 'reeling');

  // Calling primary during reeling must not teleport-snap the hook by 1.65m
  const beforeX = snapP.hook.x;
  sim.handleAction('p1', { type: 'action', action: 'primary', aimX: p.x + 8, aimZ: p.z });
  const afterPrimary = sim.snapshot().players.find((pl) => pl.id === 'p1')!;
  assert.equal(afterPrimary.hook.x, beforeX);

  // Holding LMB through the end of reeling seamlessly auto-chains into castId+2 charging with zero dead tick
  sim.setInput('p1', {
    seq: 3,
    mx: 0,
    mz: 0,
    dt: 0,
    aimX: p.x + 12,
    aimZ: p.z,
    selectedHotbar: 0,
    buildMode: 'none',
    hookHeld: true,
    interactHeld: false,
    diveHeld: false,
  });
  let chained = false;
  for (let i = 0; i < 30; i++) {
    sim.step(0.05);
    snapP = sim.snapshot().players.find((pl) => pl.id === 'p1')!;
    if (snapP.hook.phase === 'charging' && snapP.hook.castId === startCastId + 2) {
      chained = true;
      break;
    }
  }
  assert.equal(chained, true, 'holding LMB through end of reel must immediately start next cast');
});

test('predictor ignores stale cast snapshots on rapid cancel/re-press and seamlessly auto-chains while holding', () => {
  const { snap, me } = makePlayingFixture();
  const predictor = new LocalPlayerPredictor();
  const dt = 1 / 60;
  let now = 2000;

  // Prime predictor
  predictor.stepAndReconcile(
    snap,
    me,
    { mx: 0, mz: 0, aimX: me.x + 10, aimZ: me.z, hookHeld: false, diveHeld: false, blocked: false },
    dt,
    now,
    snap.nav
  );

  // Cast #1: server is reeling with castId=1, client receives it and adopts smoothly
  const serverReelingCast1 = {
    ...me,
    hook: {
      ...me.hook,
      phase: 'reeling' as const,
      castId: 1,
      x: me.x + 4.5,
      y: 0.1,
      z: me.z,
      flightT: 1,
    },
  };
  let pred = predictor.stepAndReconcile(
    { ...snap, tick: snap.tick + 1 },
    serverReelingCast1,
    { mx: 0, mz: 0, aimX: me.x + 10, aimZ: me.z, hookHeld: true, diveHeld: false, blocked: false },
    dt,
    now + 16,
    snap.nav
  );
  assert.equal(pred.hook.phase, 'reeling', 'must adopt server reeling smoothly without raw 20Hz fallback');

  // Player cancels Cast #1 and IMMEDIATELY starts Cast #2 while stale castId=1 reeling snapshot is still arriving
  predictor.cancelLocalHook();
  predictor.startLocalHookCharge('hookPlastic', 0, now + 32);

  for (let i = 1; i <= 10; i++) {
    now += 16;
    pred = predictor.stepAndReconcile(
      { ...snap, tick: snap.tick + 1 + i },
      serverReelingCast1, // stale castId=1!
      { mx: 0, mz: 0, aimX: me.x + 10, aimZ: me.z, hookHeld: true, diveHeld: false, blocked: false },
      dt,
      now,
      snap.nav
    );
    assert.equal(pred.hook.phase, 'charging', `stale castId=1 must never hijack Cast #2 (frame ${i})`);
    assert.ok(pred.hook.charge > 0.08, 'charge must advance smoothly while stale packet arrives');
  }

  // Releasing Cast #2 while stale castId=1 reeling packet is still arriving must still fly smoothly
  assert.equal(predictor.releaseLocalHook(me.x + 10, me.z, now), true);
  now += 16;
  pred = predictor.stepAndReconcile(
    { ...snap, tick: snap.tick + 15 },
    serverReelingCast1,
    { mx: 0, mz: 0, aimX: me.x + 10, aimZ: me.z, hookHeld: false, diveHeld: false, blocked: false },
    dt,
    now,
    snap.nav
  );
  assert.equal(pred.hook.phase, 'flying', 'stale castId=1 reeling must not abort Cast #2 flight');

  // Server emits castId=2 reeling -> client transitions seamlessly into reeling, then finishes while LMB is held
  const serverReelingCast2 = {
    ...me,
    hook: {
      ...me.hook,
      phase: 'reeling' as const,
      castId: 2,
      x: pred.hook.x,
      y: 0.1,
      z: pred.hook.z,
      flightT: 1,
    },
  };
  now += 16;
  pred = predictor.stepAndReconcile(
    { ...snap, tick: snap.tick + 16 },
    serverReelingCast2,
    { mx: 0, mz: 0, aimX: me.x + 10, aimZ: me.z, hookHeld: true, diveHeld: false, blocked: false },
    dt,
    now,
    snap.nav
  );
  assert.equal(pred.hook.phase, 'reeling');

  // Server completes castId=2 (idle) while player is STILL holding LMB -> predictor auto-chains to Cast #3 charging!
  const serverDoneCast2 = {
    ...me,
    hook: { ...me.hook, phase: 'idle' as const, castId: 2, charge: 0 },
  };
  now += 16;
  pred = predictor.stepAndReconcile(
    { ...snap, tick: snap.tick + 17 },
    serverDoneCast2,
    { mx: 0, mz: 0, aimX: me.x + 10, aimZ: me.z, hookHeld: true, diveHeld: false, blocked: false },
    dt,
    now,
    snap.nav
  );
  assert.equal(pred.hook.phase, 'charging', 'holding LMB at end of castId=2 must seamlessly start predicted Cast #3 charge');
  assert.equal(predictor.releaseLocalHook(me.x + 10, me.z, now + 16), true);
});

test('predictor adopts server auto-chained newer castId immediately without 20Hz gap', () => {
  const { snap, me } = makePlayingFixture();
  const predictor = new LocalPlayerPredictor();
  const dt = 1 / 60;
  let now = 5000;

  predictor.stepAndReconcile(
    snap,
    me,
    { mx: 0, mz: 0, aimX: me.x + 10, aimZ: me.z, hookHeld: false, diveHeld: false, blocked: false },
    dt,
    now,
    snap.nav
  );

  // Client is reeling castId=1
  const cast1Reel = {
    ...me,
    hook: { ...me.hook, phase: 'reeling' as const, castId: 1, x: me.x + 2.1, y: 0.1, z: me.z, flightT: 1 },
  };
  let pred = predictor.stepAndReconcile(
    { ...snap, tick: snap.tick + 1 },
    cast1Reel,
    { mx: 0, mz: 0, aimX: me.x + 10, aimZ: me.z, hookHeld: true, diveHeld: false, blocked: false },
    dt,
    now + 16,
    snap.nav
  );
  assert.equal(pred.hook.phase, 'reeling');

  // Server already finished castId=1 and auto-chained castId=2 charging while client still thought it was reeling
  const cast2Charge = {
    ...me,
    hook: { ...me.hook, phase: 'charging' as const, castId: 2, charge: 0.12, x: me.x, y: 0.72, z: me.z },
  };
  pred = predictor.stepAndReconcile(
    { ...snap, tick: snap.tick + 2 },
    cast2Charge,
    { mx: 0, mz: 0, aimX: me.x + 10, aimZ: me.z, hookHeld: true, diveHeld: false, blocked: false },
    dt,
    now + 32,
    snap.nav
  );
  assert.equal(pred.hook.phase, 'charging', 'must adopt newer castId=2 immediately');
  assert.ok(pred.hook.charge > 0.12, 'adopted charge must continue advancing locally at 60fps');
  assert.equal(predictor.releaseLocalHook(me.x + 10, me.z, now + 48), true);
});
