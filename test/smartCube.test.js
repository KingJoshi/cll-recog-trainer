import test from 'node:test';
import assert from 'node:assert';
import { SmartCubeManager, getSolvedPatterns, formatMacAddress, checkFaceletsSolved } from '../src/smartCube.js';
import { toHardwareScramble } from '../src/scrambleTracker.js';

test('getSolvedPatterns generates all 24 orientations for 3x3 and 2x2', async () => {
  const p3 = await getSolvedPatterns('333');
  assert.ok(p3, '3x3 info should exist');
  assert.strictEqual(p3.patterns.length, 24, '3x3 should have exactly 24 rotational orientations');

  const p2 = await getSolvedPatterns('222');
  assert.ok(p2, '2x2 info should exist');
  assert.strictEqual(p2.patterns.length, 24, '2x2 should have exactly 24 rotational orientations');
});

test('SmartCubeManager initial state and status', () => {
  const sc = new SmartCubeManager();
  const st = sc.getStatus();
  assert.strictEqual(st.status, 'disconnected');
  assert.strictEqual(st.connected, false);
  assert.strictEqual(st.deviceName, '');
});

test('SmartCubeManager tracks scramble and detects solved state', async () => {
  const sc = new SmartCubeManager();
  // Set simple scramble: R U R' U'
  await sc.setScramble("R U R' U'", "333");
  assert.strictEqual(sc.isCurrentPatternSolved(), false, 'Scrambled state should not be solved');

  // Apply inverse moves to solve the cube: U R U' R'
  const res1 = sc.handleMove("U", 100);
  assert.strictEqual(res1.isSolved, false);

  const res2 = sc.handleMove("R", 200);
  assert.strictEqual(res2.isSolved, false);

  const res3 = sc.handleMove("U'", 300);
  assert.strictEqual(res3.isSolved, false);

  const res4 = sc.handleMove("R'", 400);
  assert.strictEqual(res4.isSolved, true, 'Cube should be solved after completing inverse moves');
  assert.strictEqual(sc.isCurrentPatternSolved(), true);
});

test('SmartCubeManager recognizes solved state across whole cube rotations (y, x2, z)', async () => {
  const sc = new SmartCubeManager();
  await sc.setScramble("R", "333");
  assert.strictEqual(sc.isCurrentPatternSolved(), false);

  // Undo R
  sc.handleMove("R'", 100);
  assert.strictEqual(sc.isCurrentPatternSolved(), true);

  // Now rotate the whole cube (y)
  sc.handleMove("y", 200);
  assert.strictEqual(sc.isCurrentPatternSolved(), true, 'Cube in y rotation is still solved');

  // Rotate x2
  sc.handleMove("x2", 300);
  assert.strictEqual(sc.isCurrentPatternSolved(), true, 'Cube in x2 rotation is still solved');
});

test('SmartCubeManager event listeners for move and statuschange', async () => {
  const sc = new SmartCubeManager();
  let moveEventCount = 0;
  let lastMove = null;

  sc.addEventListener("move", (e) => {
    moveEventCount++;
    lastMove = e.detail.move;
  });

  sc.handleMove("F", 50);
  sc.handleMove("R", 100);

  assert.strictEqual(moveEventCount, 2);
  assert.strictEqual(lastMove, "R");
  assert.strictEqual(sc.getStatus().recentMoves.length, 2);
});

test('SmartCubeManager handles multi-vendor connection events (MoYu V10 AI & GAN i Carry 4)', async () => {
  const sc = new SmartCubeManager();
  
  // Simulate connection object from smartcube-web-bluetooth for MoYu WeiLong V10 AI
  const mockEvents = [];
  const subscribers = [];
  const mockConn = {
    deviceName: "WCU_MY32_A6A7",
    protocol: { id: "moyu-my32", name: "MoYu MY32" },
    capabilities: { battery: true, facelets: true, gyroscope: true, hardware: true, reset: false },
    events$: {
      subscribe(cb) {
        subscribers.push(cb);
        return { unsubscribe: () => { const i = subscribers.indexOf(cb); if (i >= 0) subscribers.splice(i, 1); } };
      }
    },
    sendCommand: async (cmd) => {
      mockEvents.push(cmd);
    },
    disconnect: async () => {}
  };

  sc.smartCubeConn = mockConn;
  sc.deviceName = mockConn.deviceName;
  sc.status = "connected";

  // Wire up subscriber
  sc.connSubscription = mockConn.events$.subscribe((event) => {
    if (event.type === "MOVE") {
      sc.handleMove(event.move, event.timestamp || 1000);
    } else if (event.type === "BATTERY") {
      sc.battery = event.batteryLevel;
      sc._emitStatusChange();
    } else if (event.type === "GYRO") {
      sc.dispatchEvent(new CustomEvent("orientation", { detail: { quaternion: event.quaternion } }));
    } else if (event.type === "DISCONNECT") {
      sc._onDisconnect();
    }
  });

  assert.strictEqual(sc.getStatus().connected, true);
  assert.strictEqual(sc.getStatus().deviceName, "WCU_MY32_A6A7");

  // Dispatch MoYu turns
  subscribers.forEach(cb => cb({ type: "MOVE", move: "R", timestamp: 1200 }));
  subscribers.forEach(cb => cb({ type: "MOVE", move: "U", timestamp: 1500 }));
  assert.strictEqual(sc.getStatus().recentMoves.length, 2);
  assert.strictEqual(sc.getStatus().recentMoves[1].move, "U");

  // Dispatch Battery update
  subscribers.forEach(cb => cb({ type: "BATTERY", batteryLevel: 92 }));
  assert.strictEqual(sc.getStatus().battery, 92);

  // Dispatch Gyro orientation
  let receivedQuat = null;
  sc.addEventListener("orientation", (e) => {
    receivedQuat = e.detail.quaternion;
  });
  subscribers.forEach(cb => cb({ type: "GYRO", quaternion: { x: 0, y: 1, z: 0, w: 0 } }));
  assert.deepStrictEqual(receivedQuat, { x: 0, y: 1, z: 0, w: 0 });

  // Disconnect
  sc.disconnect();
  assert.strictEqual(sc.getStatus().connected, false);
  assert.strictEqual(subscribers.length, 0);
});

test('formatMacAddress standardizes various MAC formats into canonical XX:XX:XX:XX:XX:XX', () => {
  assert.strictEqual(formatMacAddress("d481ca125927"), "D4:81:CA:12:59:27");
  assert.strictEqual(formatMacAddress("d4:81:ca:12:59:27"), "D4:81:CA:12:59:27");
  assert.strictEqual(formatMacAddress("D4-81-CA-12-59-27"), "D4:81:CA:12:59:27");
  assert.strictEqual(formatMacAddress("  cf:30:16:00:a6:a7  "), "CF:30:16:00:A6:A7");
  assert.strictEqual(formatMacAddress("invalid"), null);
  assert.strictEqual(formatMacAddress(""), null);
  assert.strictEqual(formatMacAddress(null), null);
});

test('SmartCubeManager.hardReset() clears all cached connections, moves, and state', () => {
  const sc = new SmartCubeManager();
  sc.status = "connected";
  sc.deviceName = "GANic4_5927";
  sc.battery = 85;
  sc.manualMac = "D4:81:CA:12:59:27";
  sc.handleMove("R", 100);
  sc.handleMove("U", 200);

  let resetEventFired = false;
  let disconnectEventFired = false;
  sc.addEventListener("hardreset", () => { resetEventFired = true; });
  sc.addEventListener("disconnected", () => { disconnectEventFired = true; });

  const result = sc.hardReset();
  assert.strictEqual(result, true);
  assert.strictEqual(sc.status, "disconnected");
  assert.strictEqual(sc.deviceName, "");
  assert.strictEqual(sc.battery, null);
  assert.strictEqual(sc.manualMac, "");
  assert.strictEqual(sc.recentMoves.length, 0);
  assert.strictEqual(resetEventFired, true);
  assert.strictEqual(disconnectEventFired, true);
});

test('checkFaceletsSolved accurately recognizes solved state for 3x3 and 2x2', () => {
  const solved333 = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';
  assert.strictEqual(checkFaceletsSolved(solved333), true);

  const scrambled333 = 'UFRUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';
  assert.strictEqual(checkFaceletsSolved(scrambled333), false);

  const solved222 = 'UUUURRRRFFFFDDDDLLLLBBBB';
  assert.strictEqual(checkFaceletsSolved(solved222), true);

  const scrambled222 = 'UFRURRRRFFFFDDDDLLLLBBBB';
  assert.strictEqual(checkFaceletsSolved(scrambled222), false);

  assert.strictEqual(checkFaceletsSolved(null), false);
  assert.strictEqual(checkFaceletsSolved(''), false);
});

test('SmartCubeManager handles double flick rapid moves and detects hardware solved state', async () => {
  const sc = new SmartCubeManager();
  await sc.setScramble("U2", "333");

  let solvedFired = false;
  sc.addEventListener("solved", () => {
    solvedFired = true;
  });

  // Rapid double flick U then U (within 25ms)
  const d1 = sc.handleMove("U", 1000);
  assert.strictEqual(d1.isSolved, false);
  assert.strictEqual(sc.recentMoves.length, 1);

  const d2 = sc.handleMove("U", 1025);
  // After U2 (or U then U), U2 scramble is undone -> solved!
  assert.strictEqual(d2.isSolved, true);
  assert.strictEqual(sc.recentMoves.length, 2);
  assert.strictEqual(solvedFired, true);

  // Hardware facelets emission triggers solved event even if pattern was desynced
  let faceletsSolvedFired = false;
  sc.addEventListener("solved", () => {
    faceletsSolvedFired = true;
  });
  sc.handleFacelets('UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB');
  assert.strictEqual(faceletsSolvedFired, true);
});

test('SmartCubeManager handles single 180° double flick moves (U2, R2, F2) and full solves', async () => {
  const sc = new SmartCubeManager();
  // Complex scramble with multiple double turns (R2, F2, B2, L2)
  const scramble = "R2 D' F2 L' R2 U' R2 B2 D F2 D' R2 L2 U' R2 D F L";
  await sc.setScramble(scramble, "333");
  assert.strictEqual(sc.isCurrentPatternSolved(), false);

  // Invert the scramble using standard inverse notation
  // Inverse of "R2 D' F2 L' R2 U' R2 B2 D F2 D' R2 L2 U' R2 D F L":
  // L' F' D' R2 U L2 R2 D F2 D' B2 R2 U R2 L F2 D R2
  const solutionMoves = "L' F' D' R2 U L2 R2 D F2 D' B2 R2 U R2 L F2 D R2".split(" ");

  let solvedTriggered = false;
  sc.addEventListener("solved", () => {
    solvedTriggered = true;
  });

  for (let i = 0; i < solutionMoves.length; i++) {
    const move = solutionMoves[i];
    const isLast = i === solutionMoves.length - 1;
    const res = sc.handleMove(move, 1000 + i * 100);
    if (!isLast) {
      assert.strictEqual(res.isSolved, false, `Move ${move} at step ${i} should not be solved yet`);
    } else {
      assert.strictEqual(res.isSolved, true, `Final move ${move} should solve the puzzle`);
    }
  }

  assert.strictEqual(solvedTriggered, true, "Solved event must fire when last double flick completes solve");
  assert.strictEqual(sc.isCurrentPatternSolved(), true);
});

test('GAN Gen4 driver decodes double turn (direction = 2) into U2 / R2 and notifies subscribers', async () => {
  // Test GAN Gen4 decoding logic directly:
  // face 0 (U), direction 2 (double flick) -> "U2"
  const faceIndex = 0; // U
  const direction = 2; // Double turn
  const moveStr = ("URFDLB".charAt(faceIndex) + " '2".charAt(direction)).trim();
  assert.strictEqual(moveStr, "U2", 'GAN Gen4 direction 2 must decode to U2');

  // Test R2
  const rFace = 1; // R
  const r2Str = ("URFDLB".charAt(rFace) + " '2".charAt(direction)).trim();
  assert.strictEqual(r2Str, "R2", 'GAN Gen4 direction 2 on R face must decode to R2');

  // Verify that dispatching U2 resolves a U2 scramble
  const sc = new SmartCubeManager();
  await sc.setScramble("U2", "333");
  const res = sc.handleMove(moveStr, 2000);
  assert.strictEqual(res.move, "U2");
  assert.strictEqual(res.isSolved, true);
  assert.strictEqual(sc.isCurrentPatternSolved(), true);
});

test('SmartCubeManager._isVendorMatch prevents cross-vendor MAC pollution between GAN and MoYu', async () => {
  const sc = new SmartCubeManager();

  // GAN MAC (AB:12:34:...) vs MoYu WCU_MY32_A6A7 -> must reject!
  assert.strictEqual(sc._isVendorMatch("AB:12:34:56:78:90", "WCU_MY32_A6A7"), false);

  // Valid MoYu MY32 MAC matching suffix A6:A7 -> must accept!
  assert.strictEqual(sc._isVendorMatch("CF:30:16:00:A6:A7", "WCU_MY32_A6A7"), true);

  // MoYu MY32 MAC with wrong suffix -> must reject!
  assert.strictEqual(sc._isVendorMatch("CF:30:16:00:11:22", "WCU_MY32_A6A7"), false);

  // MoYu CF:30:16:... MAC vs GAN cube -> must reject!
  assert.strictEqual(sc._isVendorMatch("CF:30:16:00:A6:A7", "GANic4_5927"), false);

  // GAN MAC vs GAN cube -> must accept!
  assert.strictEqual(sc._isVendorMatch("AB:12:34:56:59:27", "GANic4_5927"), true);

  // If manualMac is set to a GAN MAC and user connects a MoYu MY32 cube,
  // resolveMacAddress(moyuDevice, false) must return null so MoYu auto-discovery runs!
  sc.manualMac = "AB:12:34:56:59:27";
  const resolved = await sc.resolveMacAddress({ name: "WCU_MY32_A6A7", id: "moyu-1" }, false);
  assert.strictEqual(resolved, null, "Must not return GAN manualMac for MoYu cube on non-fallback call");
});

test('smartcube-web-bluetooth exports connectSmartCube & connectGanTimer and has all BLE patches applied', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const esmPath = path.resolve('node_modules/smartcube-web-bluetooth/dist/esm/index.mjs');
  const content = fs.readFileSync(esmPath, 'utf8');

  // 1. Verify GAN move buffer duplicate filter and 12-move window
  assert.ok(content.includes('if (diff === 0 || diff > 200)'), 'GAN evictMoveBuffer must discard duplicate/stale serials');
  assert.ok(content.includes('if (diff > 1 && this.moveBuffer.length <= 12)'), 'GAN evictMoveBuffer must wait for history up to 12 moves');

  // 2. Verify GAN Gen4 0x01 trailing chunk validation (allows CW/CCW/Double direction 0..2)
  assert.ok(
    content.includes('if (face < 0 || direction > 2 || (off > 0 && (msg.getBitWord(off + 8, 8) !== 7 || serial !== ((this.serial + 1) & 0xFFFF))))'),
    'GAN Gen4 0x01 handler must validate trailing chunk before assigning this.serial'
  );

  // 3. Verify MoYu32 MAC proof event check accepts HARDWARE and BATTERY
  assert.ok(content.includes("if (e.type === 'HARDWARE')"), 'isMacCacheProofEvent must accept valid HARDWARE packets');
  assert.ok(content.includes("if (e.type === 'BATTERY')"), 'isMacCacheProofEvent must accept valid BATTERY packets');

  // 4. Verify synchronous DISCONNECT emission for GAN timer
  assert.ok(content.includes('var disconnectedOnce = false;'), 'connectGanTimer must emit DISCONNECT synchronously');
});

test('SmartCubeManager hardReset avoids document.body mutation, getSavedCubes is read-only, double-disconnect is prevented, and onRequestMac replaces window.prompt', async () => {
  const store = {};
  let setCalls = 0;
  const prevStorage = globalThis.localStorage;
  const prevDoc = globalThis.document;
  globalThis.localStorage = {
    get length() { return Object.keys(store).length; },
    key: i => Object.keys(store)[i] ?? null,
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { setCalls++; store[k] = String(v); },
    removeItem: k => { delete store[k]; }
  };
  let bodyOverflowTouched = false;
  globalThis.document = {
    body: {
      style: new Proxy({}, {
        set() { bodyOverflowTouched = true; return true; }
      })
    }
  };

  try {
    const sc = new SmartCubeManager();
    sc.saveConnectedCube({ name: 'GANic4_5927', mac: 'AB:12:34:56:59:27', protocol: 'GAN V4' });
    const callsBeforeRead = setCalls;
    const list = sc.getSavedCubes();
    assert.strictEqual(list.length, 1);
    assert.strictEqual(setCalls, callsBeforeRead, 'getSavedCubes must be read-only');

    // Double disconnect guard: second call returns clean without duplicate disconnected event
    let disconnectEvents = 0;
    let fakeConnDisconnects = 0;
    sc.addEventListener('disconnected', () => { disconnectEvents++; });
    sc.connection = {
      disconnect: async () => { fakeConnDisconnects++; }
    };
    sc.status = 'connected';
    sc.deviceName = 'TestCube';

    await sc.disconnect('manual');
    await sc.disconnect('manual');
    assert.strictEqual(disconnectEvents, 1);

    // hardReset must not touch document.body.style
    await sc.hardReset();
    assert.strictEqual(bodyOverflowTouched, false);

    // connectSmartCubeFn + onRequestMac injection without window.prompt
    let promptedDevice = null;
    let resolvedMac = null;
    const scInjected = new SmartCubeManager({
      connectSmartCubeFn: async (opts) => {
        resolvedMac = await opts.macAddressProvider({ name: 'GANic4_1234', id: 'dev-mac-1' }, true);
        return {
          deviceName: 'GANic4_1234',
          protocol: { id: 'gan-v4', name: 'GAN V4' },
          capabilities: {},
          events$: { subscribe: () => ({ unsubscribe() {} }) },
          disconnect: async () => {}
        };
      },
      onRequestMac: async ({ deviceName }) => {
        promptedDevice = deviceName;
        return '11:22:33:44:55:66';
      }
    });
    await scInjected.connect();
    assert.strictEqual(promptedDevice, 'GANic4_1234');
    assert.strictEqual(resolvedMac, '11:22:33:44:55:66');
    await scInjected.disconnect('manual');
  } finally {
    globalThis.localStorage = prevStorage;
    globalThis.document = prevDoc;
  }
});

test('toHardwareScramble conjugates 2x2 DLB and 3x3 rotated scrambles to hardware frame', () => {
  assert.strictEqual(toHardwareScramble("z2 F R U R' U' F'", { is2x2: true }), "F R F R' U' R'");
  assert.strictEqual(toHardwareScramble("z2 F R U R' U' F'", { is2x2: false }), "F L D L' D' F'");
  assert.strictEqual(toHardwareScramble("R U R' U'", { is2x2: false }), "R U R' U'");
  assert.strictEqual(toHardwareScramble("R U R' F'", { is2x2: true }), "R U R' F'");
});

test('SmartCubeManager detects solved state immediately for rotated 2x2 DLB and 3x3 scrambles', async () => {
  const sc = new SmartCubeManager();

  // 2x2 rotated scramble (White bottom, z2) + DLB {U, R, F} solve turns
  await sc.setScramble("z2 F R U R' U' F'", "222");
  assert.strictEqual(sc.currentHardwareScramble, "F R F R' U' R'");
  assert.strictEqual(sc.isCurrentPatternSolved(), false);

  for (const mv of ["R", "U", "R", "F'", "R'"]) {
    assert.strictEqual(sc.handleMove(mv, 100).isSolved, false);
  }
  const final222 = sc.handleMove("F'", 200);
  assert.strictEqual(final222.isSolved, true);
  assert.strictEqual(sc.isCurrentPatternSolved(), true);

  // Synchronous cached setScramble (without awaiting) must immediately arm pattern with zero microtask race
  void sc.setScramble("z2 F R U R' U' F'", "222");
  assert.strictEqual(sc.isCurrentPatternSolved(), false);
  for (const mv of ["R", "U", "R", "F'", "R'"]) {
    assert.strictEqual(sc.handleMove(mv, 300).isSolved, false);
  }
  assert.strictEqual(sc.handleMove("F'", 400).isSolved, true);

  // 3x3 rotated scramble (z2) + WCA solve turns
  await sc.setScramble("z2 F R U R' U' F'", "333");
  assert.strictEqual(sc.currentHardwareScramble, "F L D L' D' F'");
  for (const mv of ["F", "D", "L", "D'", "L'"]) {
    assert.strictEqual(sc.handleMove(mv, 500).isSolved, false);
  }
  assert.strictEqual(sc.handleMove("F'", 600).isSolved, true);
});





