import test from "node:test";
import assert from "node:assert/strict";
import { wrapVerifiedEnvelope } from "../src/services/syncShards.js";

// Simulate the exact hosted origin before loading the Drive modules.
globalThis.location = new URL("https://cubing.kiranjoshi.dev/");
const { drivePrefix, HttpStatusError } = await import("../src/services/driveProtocol.js");
const drive = await import("../src/services/driveShardStore.js");
delete globalThis.location;

const production = { name: "cubing-sync-manifest.json", id: "prod" };
const manifest = { name: drive.DRIVE_MANIFEST_FILENAME, id: "dev" };

test("Dev scopes all file types and keeps production filenames stable", async () => {
  assert.equal(drivePrefix("www.cubing.cc"), "");
  assert.equal(drivePrefix("cubing.kiranjoshi.com"), "");
  assert.equal(drivePrefix("localhost"), "local-");
  for (const [name, value] of Object.entries(drive)) {
    if (/(_FILENAME|_PREFIX)$/.test(name)) assert.match(value, /^dev-/, name);
  }
  const reads = [];
  const state = await drive.loadRemoteShardedState(async url => {
    reads.push(url);
    return Response.json({ files: [production, { name: "speedcube-trainer-sync.json", id: "legacy" }] });
  }, "test");
  assert.equal(state.mode, "empty");
  assert.equal(reads.length, 1);
});

test("Drive listings include later pages and reject incomplete or repeated pages", async () => {
  const list = url => Response.json(new URL(url).searchParams.has("pageToken")
    ? { files: [manifest] } : { files: [production], nextPageToken: "more" });
  assert.deepEqual(await drive.listAppDataFiles(list, "test"), [manifest]);
  for (const page of [{}, { files: [], incompleteSearch: true }, { files: [], nextPageToken: "cycle" }]) {
    await assert.rejects(drive.listAppDataFiles(() => Response.json(page), "test"), /Incomplete/);
  }
});

test("Dev rejects cross-environment IDs before reading or collecting any shards", async () => {
  const data = await wrapVerifiedEnvelope("manifest", { v: 1, sessions: { one: { deltas: [{fileId:"prod"}] } } });
  const requests = [];
  await assert.rejects(drive.loadRemoteShardedState(async url => {
    requests.push(url);
    if (url.includes("?spaces=")) return Response.json({files:[production, manifest]});
    return Response.json(data.envelope);
  }, "test"), /outside this Drive workspace/);
  assert.equal(requests.length, 2);
  assert.match(requests[1], /files\/dev\?/);
});

test("an expired Drive token while reading a manifest or shard cannot become an empty sync", async () => {
  const shard = { name: "dev-cubing-sync-settings-1.json", id: "settings" };
  const data = await wrapVerifiedEnvelope("manifest", { v: 1, settings: { fileId: shard.id } });
  for (const id of ["dev", "settings"]) {
    await assert.rejects(drive.loadRemoteShardedState(async url => {
      if (url.includes("?spaces=")) return Response.json({files:[manifest, shard]});
      if (url.includes("/"+id+"?")) throw new HttpStatusError(401, "Expired");
      return Response.json(data.envelope);
    }, "test"), {status:401});
  }
});
