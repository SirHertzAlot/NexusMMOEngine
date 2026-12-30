/**
 * Terrain chunks travel by distance (PF11): a chunk entity lives in the sector
 * its ground lies in, not the global one, so only players near it receive it.
 * The client draws distant ground from the welcome's coarse map, and fetches
 * nearby tiles itself.
 */
import { afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { addComponent } from "bitecs";
import { decodeDelta, decodeDeltaSet, DeltaSetKind, MessageType } from "@mmo-engine/protocol";
import { MirrorState } from "@mmo-engine/mirror";
import * as C from "../../src/components.js";
import { Gateway } from "../../src/net/gateway.js";
import { homeSector } from "../../src/net/interest.js";
import { chunkIdFor } from "../../src/procgen/chunk-source.js";
import { splitU64 } from "../../src/components.js";
import type { SimWorld } from "../../src/world.js";
import { HeadlessClient } from "./headless-client.js";
import { makeCredentialStore, TEST_PASSWORD } from "./auth-harness.js";

const STEP_MS = 1000 / 30;
let now = 0;
let gw: Gateway | null = null;

afterEach(async () => {
  await gw?.close();
  gw = null;
});

function chunkAt(world: SimWorld, cx: number, cz: number): bigint {
  const eid = world.spawn();
  addComponent(world.ecs, C.Chunk, eid);
  const id = splitU64(chunkIdFor(cx, cz));
  C.Chunk.chunkIdHi[eid] = id.hi;
  C.Chunk.chunkIdLo[eid] = id.lo;
  return world.wireId(eid);
}

it("a chunk entity's home sector is the sector its ground lies in", () => {
  now = 1_000_000;
  gw = new Gateway({ clock: () => now, interest: { enterM: 96, leaveM: 128 } });
  const w = gw.world;
  const slot = (cx: number, cz: number): number => w.resolveWireId(chunkAt(w, cx, cz));
  // 16 m chunks, 64 m sectors: chunk (5, -1) spans x 80..96, z -16..0.
  assert.equal(homeSector(w, slot(5, -1)), "1,-1");
  assert.equal(homeSector(w, slot(0, 0)), "0,0");
  assert.equal(homeSector(w, slot(-1, -5)), "-1,-2");
  assert.equal(homeSector(w, slot(40, 40)), "10,10");
});

it("players receive the chunks near them, not those far away", async () => {
  now = 1_000_000;
  gw = new Gateway({ clock: () => now, credentialStore: await makeCredentialStore(), interest: { enterM: 96, leaveM: 128 } });
  const url = `ws://127.0.0.1:${await gw.listen()}`;
  const near = chunkAt(gw.world, 1, 1);
  const far = chunkAt(gw.world, 40, 40);
  gw.frame(now);
  const client = new HeadlessClient();
  await client.connect(url);
  await client.hello("alice", { username: "alice", password: TEST_PASSWORD });
  const mirror = new MirrorState();
  const waits = client.waitFor(MessageType.DeltaSet, 3);
  for (let i = 0; i < 3; i++) {
    now += STEP_MS;
    gw.frame(now);
  }
  for (const p of await waits) {
    const set = decodeDeltaSet(p);
    mirror.applyDeltaSet(set.tick, set.replace, set.entries.map((e) => ({
      sector: e.sector,
      leave: e.kind === DeltaSetKind.Leave,
      delta: e.kind === DeltaSetKind.Leave ? null : decodeDelta(e.bytes),
    })));
  }
  assert.ok(mirror.entities.get(near)?.chunk, "the chunk beside the player arrives");
  assert.equal(mirror.entities.get(far), undefined, "the chunk 640 m away does not");
  client.close();
});
