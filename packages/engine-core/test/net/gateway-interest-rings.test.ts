/**
 * Network LOD rings (PR2): a sector sends every `every` ticks by its distance from the viewer, each
 * send carries every change since that session last heard from the sector, so moving from a slow
 * ring to a fast one loses nothing, and a gap past the kept history resends the sector whole.
 */
import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { decodeControl, decodeDelta, decodeDeltaSet, DeltaSetKind, encodeControl, MessageType, type AdminResult, type DeltaSetEntry } from "@mmo-engine/protocol";
import { MirrorState } from "@mmo-engine/mirror";
import { Gateway } from "../../src/net/gateway.js";
import { RATE_HISTORY, ringEvery, sectorSendPlan } from "../../src/net/interest.js";
import { applyTeleport } from "../../src/admin/player.js";
import * as C from "../../src/components.js";
import { HeadlessClient } from "./headless-client.js";
import { makeCredentialStore, TEST_PASSWORD } from "./auth-harness.js";

const STEP_MS = 1000 / 30;
const RINGS = [
  { beyondM: 32, every: 2 },
  { beyondM: 64, every: 4 },
  { beyondM: 96, every: 8 },
];
let now = 0;
let gw: Gateway | null = null;

afterEach(async () => {
  await gw?.close();
  gw = null;
});

async function join(url: string, name: string) {
  const client = new HeadlessClient();
  await client.connect(url);
  const welcome = await client.hello(name, { username: name, password: TEST_PASSWORD });
  return { client, entity: BigInt(welcome.player_entity), mirror: new MirrorState() };
}
type Joined = Awaited<ReturnType<typeof join>>;

async function tick(c: Joined): Promise<DeltaSetEntry[]> {
  const wait = c.client.waitFor(MessageType.DeltaSet, 1);
  now += STEP_MS;
  gw!.frame(now);
  const [payload] = await wait;
  const set = decodeDeltaSet(payload);
  c.mirror.applyDeltaSet(set.tick, set.replace, set.entries.map((e) => ({
    sector: e.sector,
    leave: e.kind === DeltaSetKind.Leave,
    delta: e.kind === DeltaSetKind.Leave ? null : decodeDelta(e.bytes),
  })));
  return set.entries;
}

/** Alice at `ax` watching bob's sector (2,0: x 128..192) while bob moves every tick: the sector's sends over `n` ticks. */
async function sendsOver(alice: Joined, bob: Joined, ax: number, n: number): Promise<number> {
  assert.equal(applyTeleport(gw!.world, alice.entity, ax, 0, null).ok, true);
  let bx = 150;
  for (let i = 0; i < RATE_HISTORY; i++) {
    assert.equal(applyTeleport(gw!.world, bob.entity, (bx += 0.25), 0, null).ok, true);
    await tick(alice);
  }
  let sent = 0;
  for (let i = 0; i < n; i++) {
    assert.equal(applyTeleport(gw!.world, bob.entity, (bx += 0.25), 0, null).ok, true);
    sent += (await tick(alice)).filter((e) => e.sector === "2,0" && e.kind !== DeltaSetKind.Leave).length;
  }
  return sent;
}

async function start(): Promise<{ alice: Joined; bob: Joined }> {
  now = 1_000_000;
  gw = new Gateway({ clock: () => now, credentialStore: await makeCredentialStore(), interest: { enterM: 200, leaveM: 256, rings: RINGS } });
  const url = `ws://127.0.0.1:${await gw.listen()}`;
  gw.frame(now);
  const alice = await join(url, "alice");
  const bob = await join(url, "user-a");
  assert.equal(applyTeleport(gw.world, bob.entity, 150, 0, null).ok, true);
  assert.equal(applyTeleport(gw.world, alice.entity, 140, 0, null).ok, true);
  for (let i = 0; i < 3; i++) await tick(alice);
  assert.ok(alice.mirror.entities.get(bob.entity)?.transform, "bob is in view");
  return { alice, bob };
}

describe("interest rings", () => {
  it("a sector sends by its ring: every tick, every 2, every 4, every 8", async () => {
    const { alice, bob } = await start();
    assert.equal(await sendsOver(alice, bob, 100, 16), 16, "28 m from the sector: every tick");
    assert.equal(await sendsOver(alice, bob, 90, 16), 8, "38 m: every 2");
    assert.equal(await sendsOver(alice, bob, 50, 16), 4, "78 m: every 4");
    assert.equal(await sendsOver(alice, bob, 20, 16), 2, "108 m: every 8");
    alice.client.close();
    bob.client.close();
  });

  it("a move made while the sector was in a slow ring reaches the viewer when it comes near", async () => {
    const { alice, bob } = await start();
    assert.equal(applyTeleport(gw!.world, alice.entity, 20, 0, null).ok, true);
    // Wait for the slow ring's send, so the next one is up to 7 ticks away.
    let waited = 0;
    while (!(await tick(alice)).some((e) => e.sector === "2,0" && e.kind === DeltaSetKind.Delta)) {
      assert.ok(++waited <= RATE_HISTORY * 2, "the every-8 ring sends");
    }
    assert.equal(applyTeleport(gw!.world, bob.entity, 160, 0, null).ok, true);
    await tick(alice);
    // Alice walks up: bob's sector is in the every-tick ring now. Bob has not moved since.
    assert.equal(applyTeleport(gw!.world, alice.entity, 140, 0, null).ok, true);
    for (let i = 0; i < 3; i++) await tick(alice);
    const px = alice.mirror.entities.get(bob.entity)?.transform?.px ?? NaN;
    assert.ok(Math.abs(px - 160) < 1e-3, `the mirror has bob's move (px ${px})`);
    alice.client.close();
    bob.client.close();
  });
});

describe("noise floor through the gateway", () => {
  it("a sub-millimetre move is not sent; once the drift passes 1 mm it is", async () => {
    now = 1_000_000;
    gw = new Gateway({ clock: () => now, credentialStore: await makeCredentialStore(), interest: { enterM: 96, leaveM: 128, noiseFloorM: 0.001, noiseFloorQuat: 0.001 } });
    const url = `ws://127.0.0.1:${await gw.listen()}`;
    gw.frame(now);
    const alice = await join(url, "alice");
    const bob = await join(url, "user-a");
    assert.equal(applyTeleport(gw.world, bob.entity, 40, 0, null).ok, true);
    assert.equal(applyTeleport(gw.world, alice.entity, 20, 0, null).ok, true);
    for (let i = 0; i < 3; i++) await tick(alice);
    const bobEid = gw.world.resolveWireId(bob.entity);
    const sends = async (): Promise<number> => (await tick(alice)).filter((e) => e.sector === "0,0" && e.kind === DeltaSetKind.Delta).length;
    await sends();
    C.Transform.px[bobEid] += 0.0004;
    assert.equal(await sends(), 0, "0.4 mm: nothing sent");
    C.Transform.px[bobEid] += 0.0004;
    assert.equal(await sends(), 0, "0.8 mm since the last send: nothing");
    C.Transform.px[bobEid] += 0.0004;
    assert.equal(await sends(), 1, "1.2 mm: sent");
    alice.client.close();
    bob.client.close();
  });
});

describe("the lod report (admin interest {mode: lod})", () => {
  it("counts sends by ring, skips and rows the floor held back, per tick since the last report", async () => {
    now = 1_000_000;
    gw = new Gateway({ clock: () => now, credentialStore: await makeCredentialStore(), admins: ["alice"], interest: { enterM: 200, leaveM: 256, rings: RINGS, noiseFloorM: 0.001, noiseFloorQuat: 0.001 } });
    const url = `ws://127.0.0.1:${await gw.listen()}`;
    gw.frame(now);
    const alice = await join(url, "alice");
    const bob = await join(url, "user-a");
    assert.equal(applyTeleport(gw.world, bob.entity, 150, 0, null).ok, true);
    assert.equal(applyTeleport(gw.world, alice.entity, 20, 0, null).ok, true);
    const report = async (): Promise<string> => {
      const p = alice.client.waitFor(MessageType.Admin, 1);
      alice.client.sendRaw(MessageType.Admin, encodeControl({ kind: "admin", command: "interest", args: { mode: "lod" } }));
      const r = decodeControl<AdminResult>((await p)[0]!);
      assert.equal(r.ok, true);
      return r.message;
    };
    for (let i = 0; i < 4; i++) await tick(alice);
    await report(); // reset the window
    const bobEid = gw.world.resolveWireId(bob.entity);
    const base = C.Transform.px[bobEid];
    for (let i = 0; i < 16; i++) {
      // 0.2 or 0.4 mm off the last position sent, every tick: held back every tick.
      C.Transform.px[bobEid] = base + (i % 2 === 0 ? 0.0004 : 0.0002);
      await tick(alice);
    }
    const m = await report();
    assert.match(m, /16 tick/, m);
    assert.match(m, /every 8: [0-9.]+ sends/, m);
    assert.match(m, /held back by the floor: 1(\.0+)? row/, m);
    alice.client.close();
    bob.client.close();
  });
});

describe("ringEvery and sectorSendPlan", () => {
  it("ringEvery: the last ring the distance is beyond, else every tick", () => {
    assert.equal(ringEvery(RINGS, 0), 1);
    assert.equal(ringEvery(RINGS, 32), 1, "on the boundary is inside");
    assert.equal(ringEvery(RINGS, 32.5), 2);
    assert.equal(ringEvery(RINGS, 70), 4);
    assert.equal(ringEvery(RINGS, 500), 8);
    assert.equal(ringEvery([], 500), 1);
  });

  it("sectorSendPlan: skip until due, then the window since the last send; past the history, whole", () => {
    assert.equal(sectorSendPlan(17, 16, 1, 8), 1, "every tick: a window of one");
    assert.equal(sectorSendPlan(17, 16, 4, 8), "skip", "not aligned, not yet every ticks");
    assert.equal(sectorSendPlan(20, 16, 4, 8), 4, "aligned: the four ticks since");
    assert.equal(sectorSendPlan(16, 14, 8, 8), 2, "aligned after a faster ring: only the two ticks since");
    assert.equal(sectorSendPlan(21, 13, 8, 8), 8, "a whole period since, off alignment: send now");
    assert.equal(sectorSendPlan(30, 20, 8, 8), "full", "ten ticks since and eight kept: resend whole");
    assert.equal(sectorSendPlan(24, 20, 8, 3), "full", "only three frames kept yet (a new server)");
    assert.equal(sectorSendPlan(20, 20, 1, 8), "skip", "already sent this tick");
  });
});
