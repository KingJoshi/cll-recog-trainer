import test from "node:test";
import assert from "node:assert/strict";

import {
  findCrossSolutionsAsync,
  findLayerSolutionsAsync,
  findFaceSolutionsAsync,
  terminateSolverWorker,
  __setSolverWorkerFactoryForTest
} from "../src/workers/solverWorkerClient.js";
import { StackmatTimerManager } from "../src/stackmatTimer.js";

test("solverWorkerClient falls back seamlessly in Node and resolves cross/layer/face solutions", async () => {
  terminateSolverWorker();
  __setSolverWorkerFactoryForTest(null);

  const cross = await findCrossSolutionsAsync("R U R' F'", ["white"], 6);
  assert.ok(Array.isArray(cross));
  assert.ok(cross.length >= 1);

  const layer = await findLayerSolutionsAsync("R U R'", ["white"], 5);
  assert.ok(Array.isArray(layer));
  assert.ok(layer.length >= 1);

  const face = await findFaceSolutionsAsync("R U2", ["white"], 4);
  assert.ok(Array.isArray(face));
  assert.ok(face.length >= 1);
});

test("solverWorkerClient routes mocked Worker messages and falls back on worker onerror", async () => {
  terminateSolverWorker();
  const posted = [];
  let terminated = false;
  let workerRef = null;

  __setSolverWorkerFactoryForTest(() => {
    workerRef = {
      onmessage: null,
      onerror: null,
      postMessage(msg) {
        posted.push(msg);
        if (msg.fn === "findCrossSolutions") {
          queueMicrotask(() => {
            workerRef.onmessage?.({ data: { id: msg.id, ok: true, result: [{ face: "white", moves: "F R'", moveCount: 2 }] } });
          });
        } else if (msg.fn === "findLayerSolutions") {
          // Simulate sudden worker crash on second request
          queueMicrotask(() => {
            workerRef.onerror?.(new Error("worker crashed"));
          });
        }
      },
      terminate() {
        terminated = true;
      }
    };
    return workerRef;
  });

  try {
    const res1 = await findCrossSolutionsAsync("R F'", ["white"], 6);
    assert.deepEqual(res1, [{ face: "white", moves: "F R'", moveCount: 2 }]);
    assert.equal(posted.length, 1);

    // Worker crashes on findLayerSolutions -> must fall back to main-thread solver and resolve valid layer solutions
    const res2 = await findLayerSolutionsAsync("R U R'", ["white"], 5);
    assert.ok(Array.isArray(res2) && res2.length >= 1);
    assert.equal(terminated, true);
  } finally {
    terminateSolverWorker();
    __setSolverWorkerFactoryForTest(null);
  }
});

test("StackmatTimerManager prefers AudioWorkletNode, processes PCM, and cleans up port on disconnect", async () => {
  let addedModuleUrl = "";
  let revokedUrl = "";
  let workletPortClosed = false;
  let workletDisconnected = false;
  let scriptProcCalled = false;
  let capturedPort = null;

  const prevCreateObjUrl = URL.createObjectURL;
  const prevRevokeObjUrl = URL.revokeObjectURL;
  URL.createObjectURL = () => {
    addedModuleUrl = "blob:stackmat-test";
    return addedModuleUrl;
  };
  URL.revokeObjectURL = (u) => { revokedUrl = u; };

  try {
    const stream = {
      getAudioTracks: () => [{ getSettings: () => ({ deviceId: "mic-1" }), label: "USB Audio", stop() {}, addEventListener() {} }],
      getTracks: () => [{ stop() {} }]
    };
    const mgr = new StackmatTimerManager({
      navigatorObj: { mediaDevices: { getUserMedia: async () => stream } },
      audioContextFactory: async () => ({
        sampleRate: 48000,
        state: "running",
        destination: {},
        audioWorklet: { addModule: async () => {} },
        createMediaStreamSource: () => ({ connect() {}, disconnect() {} }),
        createGain: () => ({ gain: { value: 0 }, connect() {}, disconnect() {} }),
        createScriptProcessor: () => {
          scriptProcCalled = true;
          return { connect() {}, disconnect() {}, onaudioprocess: null };
        },
        close: async () => {}
      }),
      audioWorkletNodeFactory: function MockWorkletNode() {
        capturedPort = {
          onmessage: null,
          close() { workletPortClosed = true; }
        };
        return {
          port: capturedPort,
          connect() {},
          disconnect() { workletDisconnected = true; }
        };
      }
    });

    await mgr.connect();
    assert.equal(mgr.isConnected(), true);
    assert.equal(scriptProcCalled, false, "Should not create ScriptProcessorNode when AudioWorklet succeeds");
    assert.equal(revokedUrl, "blob:stackmat-test");

    // Feed PCM via worklet port and ensure signalPeak updates
    capturedPort.onmessage({ data: new Float32Array([0.5, -0.5, 0.25, -0.25]) });
    assert.ok(mgr.getStatus().signalPeak >= 0.49);

    mgr.disconnect({ manual: true });
    assert.equal(workletPortClosed, true);
    assert.equal(workletDisconnected, true);
  } finally {
    URL.createObjectURL = prevCreateObjUrl;
    URL.revokeObjectURL = prevRevokeObjUrl;
  }
});

test("StackmatTimerManager falls back to ScriptProcessorNode when AudioWorklet addModule fails", async () => {
  let scriptProcConnected = false;
  const stream = {
    getAudioTracks: () => [{ getSettings: () => ({}), label: "Line In", addEventListener() {} }],
    getTracks: () => [{ stop() {} }]
  };
  const mgr = new StackmatTimerManager({
    navigatorObj: { mediaDevices: { getUserMedia: async () => stream } },
    audioContextFactory: async () => ({
      sampleRate: 48000,
      state: "running",
      destination: {},
      audioWorklet: { addModule: async () => { throw new Error("CSP blocked blob"); } },
      createMediaStreamSource: () => ({ connect() {}, disconnect() {} }),
      createGain: () => ({ gain: { value: 0 }, connect() {}, disconnect() {} }),
      createScriptProcessor: () => ({
        connect() { scriptProcConnected = true; },
        disconnect() {},
        onaudioprocess: null
      }),
      close: async () => {}
    }),
    audioWorkletNodeFactory: function MockWorkletNode() {
      return { port: { close() {} }, connect() {}, disconnect() {} };
    }
  });

  await mgr.connect();
  assert.equal(mgr.isConnected(), true);
  assert.equal(scriptProcConnected, true);
  mgr.disconnect({ manual: true });
});
