/**
 * Players' updates carry no PlayerIntent rows (PF11): the player client never
 * reads another entity's intent, and they were about a third of the rows in
 * every player's stream. The editor asks for one entity's intent on demand
 * (`inspect` with `format: "json"`) instead.
 */
import { afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { hasComponent } from "bitecs";
import { decodeDelta, decodeDeltaSet, DeltaSetKind, MessageType } from "@mmo-engine/protocol";
import { MirrorState } from "@mmo-engine/mirror";
import * as C from "../../src/components.js";
import { Gateway } from "../../src/net/gateway.js";
import type { QueuedIntent } from "../../src/world.js";
import { HeadlessClient } from "./headless-client.js";
import { makeCredentialStore, TEST_PASSWORD } from "./auth-harness.js";

const STEP_MS = 1000 / 30;
let now = 0;
let gw: Gateway | null = null;

afterEach(async () => {
  await gw?.close();
  gw = null;
});

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 50));
const move = (mx: number, mz: number): QueuedIntent => ({ mx, my: 0, mz, lookYaw: 0.5, lookPitch: 0, jump: false, buttons: 0 });

async function join(url: string, name: string) {
  const client = new HeadlessClient();
  await client.connect(url);
  const welcome = await client.hello(name, { username: name, password: TEST_PASSWORD });
  return { client, entity: BigInt(welcome.player_entity), mirror: new MirrorState(), intentRows: 0 };
}

async function step(n: number, ...cs: Array<Awaited<ReturnType<typeof join>>>): Promise<void> {
  const waits = cs.map((c) => c.client.waitFor(MessageType.DeltaSet, n));
  for (let i = 0; i < n; i++) {
    now += STEP_MS;
    gw!.frame(now);
  }
  const got = await Promise.all(waits);
  cs.forEach((c, i) => {
    for (const p of got[i]) {
      const set = decodeDeltaSet(p);
      const entries = set.entries.map((e) => {
        const delta = e.kind === DeltaSetKind.Leave ? null : decodeDelta(e.bytes);
        if (delta) c.intentRows += delta.intents.length;
        return { sector: e.sector, leave: e.kind === DeltaSetKind.Leave, delta };
      });
      c.mirror.applyDeltaSet(set.tick, set.replace, entries);
    }
  });
}

it("players near a walking player get its movement but no intent rows", async () => {
  now = 1_000_000;
  gw = new Gateway({ clock: () => now, credentialStore: await makeCredentialStore(), interest: { enterM: 96, leaveM: 128 } });
  const url = `ws://127.0.0.1:${await gw.listen()}`;
  gw.frame(now);
  const alice = await join(url, "alice");
  const bob = await join(url, "user-a");
  await step(3, alice, bob);
  const bobSlot = gw.world.resolveWireId(bob.entity);
  assert.ok(hasComponent(gw.world.ecs, C.PlayerIntent, bobSlot), "bob has an intent on the server");

  const before = alice.mirror.entities.get(bob.entity)?.transform;
  assert.ok(before, "alice sees bob");
  bob.client.sendIntent(1n, bob.entity, move(1, 0));
  await settle();
  await step(10, alice, bob);

  assert.equal(C.PlayerIntent.mx[bobSlot], 1, "the server applied bob's intent");
  const after = alice.mirror.entities.get(bob.entity)?.transform;
  assert.ok(after && after.px !== before.px, "bob's movement still reaches alice");
  assert.equal(alice.intentRows, 0, "no intent rows in alice's updates");
  assert.equal(bob.intentRows, 0, "none in bob's own either");
  assert.equal(alice.mirror.entities.get(bob.entity)?.intent, undefined);
  alice.client.close();
  bob.client.close();
});
