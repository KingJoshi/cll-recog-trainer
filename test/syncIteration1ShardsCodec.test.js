import test from "node:test";
import assert from "node:assert/strict";

import {
  SHARD_ENVELOPE_FORMAT,
  SHARD_ENVELOPE_VERSION,
  ShardCorruptionError,
  isGzipBytes,
  sha256Hex,
  gzipJson,
  gunzipJson,
  wrapVerifiedEnvelope,
  unwrapVerifiedEnvelope,
  sanitizeSessionFileKey,
  splitPayloadIntoShards,
  reassembleShardsToPayload,
  diffManifestShards
} from "../src/services/syncShards.js";

function makeSamplePayload() {
  const solvesA = Array.from({ length: 120 }, (_, i) => ({
    uid: `a-${i}`,
    id: i % 2 === 0 ? "T" : "Y",
    ms: 1400 + i * 7,
    rawMs: 1400 + i * 7,
    scramble: "R U R' U' R' F R2 U' R' U' R U R' F'",
    at: 1700000000000 + i * 1000,
    moves: [{ m: "R", t: 10 }, { m: "U", t: 60 }, { m: "R'", t: 110 }],
    cfop: { totalMs: 1400, stages: {} }
  }));

  return {
    schemaVersion: 1,
    updatedAt: 1700000500000,
    hasLocalSettings: true,
    settings: { currentPuzzle: "333", darkMode: true, inspectionAudioMode: "beep" },
    sessions: [
      { id: "sess-333", name: "3x3 Main", puzzle: "333", target: "full", solves: solvesA, updatedAt: 1700000120000 },
      { id: "sess-222", name: "2x2 CLL", puzzle: "222", target: "cll", solves: [{ uid: "b-1", id: "H1", ms: 900, rawMs: 900, scramble: "F R", at: 1700000200000 }], updatedAt: 1700000200000 }
    ],
    stats: { "222": { cll: { H1: { shown: 10, correct: 9 } } }, H1: { shown: 10, correct: 9 } },
    caseTags: { "333:pll:T": "mastered" },
    customCllLabels: { H1: "Anti-Sune Alt" },
    pblSettings: { "Adj": { selectedAlgId: "pbl-1" } },
    preferredAlgs: { "333:T": "t-1" },
    savedSmartCubes: [{ name: "GAN-1", mac: "AA:BB:CC:DD:EE:FF" }],
    deletedSmartCubes: ["OLD-CUBE"],
    tombstones: { solves: { "deleted-1": 1700000001000 } },
    timestamps: { settings: { darkMode: 1700000500000 } }
  };
}

test("gzipJson and gunzipJson compress payloads with magic header and support plain JSON fallback", async () => {
  const payload = makeSamplePayload();
  const gz = await gzipJson(payload);

  assert.equal(gz.compressed, true);
  assert.equal(gz.mimeType, "application/gzip");
  assert.equal(isGzipBytes(gz.bytes), true);
  assert.ok(gz.bytes.byteLength < gz.rawByteLength * 0.4, `Expected strong compression (${gz.bytes.byteLength} vs ${gz.rawByteLength})`);

  const decoded = await gunzipJson(gz.bytes);
  assert.deepEqual(decoded, payload);

  // Plain JSON string & UTF-8 bytes fallback also decode cleanly
  const plainJson = JSON.stringify({ hello: "world", n: 42 });
  assert.deepEqual(await gunzipJson(plainJson), { hello: "world", n: 42 });
  assert.deepEqual(await gunzipJson(new TextEncoder().encode(plainJson)), { hello: "world", n: 42 });

  // Corrupted gzip stream throws ShardCorruptionError
  const corruptedGzip = new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0xff, 0xff, 0xde, 0xad]);
  await assert.rejects(
    () => gunzipJson(corruptedGzip),
    (err) => err instanceof ShardCorruptionError && err.code === "gzip_corrupt"
  );

  // Corrupted JSON throws ShardCorruptionError
  await assert.rejects(
    () => gunzipJson("{not valid json"),
    (err) => err instanceof ShardCorruptionError && err.code === "json_corrupt"
  );
});

test("wrapVerifiedEnvelope & unwrapVerifiedEnvelope detect data mutation, kind mismatch, and checksum mismatch", async () => {
  const sample = { b: 2, a: [1, { z: true, y: false }] };
  const { envelope, sha256 } = await wrapVerifiedEnvelope("session", sample, 123456);

  assert.equal(envelope.format, SHARD_ENVELOPE_FORMAT);
  assert.equal(envelope.v, SHARD_ENVELOPE_VERSION);
  assert.equal(envelope.kind, "session");
  assert.match(sha256, /^[0-9a-f]{64}$/);

  const unwrapped = await unwrapVerifiedEnvelope(envelope, "session", sha256);
  assert.deepEqual(unwrapped, sample);

  // Key order invariance due to canonicalStringify
  const reordered = await wrapVerifiedEnvelope("session", { a: [1, { y: false, z: true }], b: 2 }, 999);
  assert.equal(reordered.sha256, sha256);

  // Tampering with data triggers checksum_mismatch
  const tampered = structuredClone(envelope);
  tampered.data.b = 99;
  await assert.rejects(
    () => unwrapVerifiedEnvelope(tampered, "session", sha256),
    (err) => err instanceof ShardCorruptionError && err.code === "checksum_mismatch"
  );

  // Wrong expectedKind triggers kind_mismatch
  await assert.rejects(
    () => unwrapVerifiedEnvelope(envelope, "settings"),
    (err) => err instanceof ShardCorruptionError && err.code === "kind_mismatch"
  );

  // Wrong manifest expectedSha256 triggers manifest_checksum_mismatch
  await assert.rejects(
    () => unwrapVerifiedEnvelope(envelope, "session", "0".repeat(64)),
    (err) => err instanceof ShardCorruptionError && err.code === "manifest_checksum_mismatch"
  );
});

test("splitPayloadIntoShards & reassembleShardsToPayload preserve all fields lossless without derived analysis", () => {
  const payload = makeSamplePayload();
  const { settingsShard, statsShard, sessionShards } = splitPayloadIntoShards(payload);

  // Derived cfop/twoByTwo analysis stripped
  assert.equal(sessionShards["sess-333"].solves[0].cfop, undefined);
  assert.equal(sessionShards["sess-333"].solves.length, 120);

  const reassembled = reassembleShardsToPayload({ settingsShard, statsShard, sessionShards });

  // Strip derived analysis from input for exact deep equality
  assert.equal(reassembled.sessions.length, 2);
  assert.equal(reassembled.sessions[0].id, "sess-333");
  assert.equal(reassembled.sessions[1].id, "sess-222");
  assert.deepEqual(reassembled.settings, payload.settings);
  assert.deepEqual(reassembled.stats, payload.stats);
  assert.deepEqual(reassembled.caseTags, payload.caseTags);
  assert.deepEqual(reassembled.customCllLabels, payload.customCllLabels);
  assert.deepEqual(reassembled.pblSettings, payload.pblSettings);
  assert.deepEqual(reassembled.preferredAlgs, payload.preferredAlgs);
  assert.deepEqual(reassembled.savedSmartCubes, payload.savedSmartCubes);
  assert.deepEqual(reassembled.deletedSmartCubes, payload.deletedSmartCubes);
  assert.deepEqual(reassembled.tombstones, payload.tombstones);
  assert.deepEqual(reassembled.timestamps, payload.timestamps);
  assert.equal("sessionOrder" in reassembled, false);
});

test("diffManifestShards isolates dirty sessions/settings and sanitizeSessionFileKey prevents collisions", async () => {
  assert.equal(sanitizeSessionFileKey("default"), "default");
  const k1 = sanitizeSessionFileKey("foo/bar");
  const k2 = sanitizeSessionFileKey("foo:bar");
  assert.notEqual(k1, k2);
  assert.match(k1, /^[a-zA-Z0-9_-]+$/);

  const payload = makeSamplePayload();
  const shards1 = splitPayloadIntoShards(payload);
  const { sha256: sSha1 } = await wrapVerifiedEnvelope("settings", shards1.settingsShard);
  const { sha256: stSha1 } = await wrapVerifiedEnvelope("stats", shards1.statsShard);
  const { sha256: aSha1 } = await wrapVerifiedEnvelope("session", shards1.sessionShards["sess-333"]);
  const { sha256: bSha1 } = await wrapVerifiedEnvelope("session", shards1.sessionShards["sess-222"]);

  const manifest = {
    settings: { fileId: "f-set", sha256: sSha1 },
    stats: { fileId: "f-stat", sha256: stSha1 },
    sessions: {
      "sess-333": { fileId: "f-a", sha256: aSha1 },
      "sess-222": { fileId: "f-b", sha256: bSha1 }
    }
  };

  // No changes -> empty diff
  const noDiff = diffManifestShards(manifest, {
    settingsSha256: sSha1,
    statsSha256: stSha1,
    sessionHashes: { "sess-333": aSha1, "sess-222": bSha1 }
  });
  assert.equal(noDiff.hasAnyChange, false);

  // Adding 1 solve to sess-222 marks ONLY sess-222 dirty
  const nextPayload = structuredClone(payload);
  nextPayload.sessions[1].solves.push({ uid: "b-2", id: "H2", ms: 850, rawMs: 850, scramble: "U R", at: 1700000300000 });
  const shards2 = splitPayloadIntoShards(nextPayload);
  const { sha256: sSha2 } = await wrapVerifiedEnvelope("settings", shards2.settingsShard);
  const { sha256: stSha2 } = await wrapVerifiedEnvelope("stats", shards2.statsShard);
  const { sha256: aSha2 } = await wrapVerifiedEnvelope("session", shards2.sessionShards["sess-333"]);
  const { sha256: bSha2 } = await wrapVerifiedEnvelope("session", shards2.sessionShards["sess-222"]);

  const solveDiff = diffManifestShards(manifest, {
    settingsSha256: sSha2,
    statsSha256: stSha2,
    sessionHashes: { "sess-333": aSha2, "sess-222": bSha2 }
  });
  assert.equal(solveDiff.settingsDirty, false);
  assert.equal(solveDiff.statsDirty, false);
  assert.deepEqual(solveDiff.dirtySessionIds, ["sess-222"]);
  assert.deepEqual(solveDiff.removedSessionIds, []);

  // Deleting sess-222 surfaces in removedSessionIds
  const delDiff = diffManifestShards(manifest, {
    settingsSha256: await sha256Hex("changed"),
    statsSha256: stSha1,
    sessionHashes: { "sess-333": aSha1 }
  });
  assert.equal(delDiff.settingsDirty, true);
  assert.equal(delDiff.statsDirty, false);
  assert.deepEqual(delDiff.dirtySessionIds, []);
  assert.deepEqual(delDiff.removedSessionIds, ["sess-222"]);
});
