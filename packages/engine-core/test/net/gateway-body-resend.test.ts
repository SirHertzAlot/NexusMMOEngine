/**
 * The owner's body message (0x1b `body`) goes out when its display values change:
 * hp to a hundredth, blood to a tenth, a part's state or bleeding. A check that finds
 * nothing changed at display precision sends nothing (PF10: the check no longer
 * builds and stringifies the message to find that out).
 */

import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { decodeControl, MessageType, type BodyMessage } from "@mmo-engine/protocol";
import { Gateway } from "../../src/net/gateway.js";
import type { BodyPort } from "../../src/net/ports.js";
import { HeadlessClient } from "./headless-client.js";
import { SimWorld } from "../../src/world.js";
import { makeCredentialStore, TEST_PASSWORD } from "./auth-harness.js";

let gw: Gateway | null = null;
afterEach(async () => {
  if (gw) {
    await gw.close();
    gw = null;
  }
});

type Part = { id: string; name: string; hp: number; state: "healthy" | "maimed" | "dismembered"; bleeding: boolean };

function fakeBody(): { port: BodyPort; parts: Part[]; blood: { v: number; max: number } } {
  const parts: Part[] = [
    { id: "head", name: "Head", hp: 40, state: "healthy", bleeding: false },
    { id: "torso", name: "Torso", hp: 80, state: "healthy", bleeding: false },
  ];
  const blood = { v: 500, max: 500 };
  const port = {
    has: () => true,
    view: () => ({ parts: parts.map((p) => ({ ...p })), blood: blood.v, bloodMax: blood.max }),
    parts: parts.map((p) => p.id),
    armFactor: () => 1,
    lostSlots: () => [],
    drainDropped: () => [],
    drainLooks: () => [],
    drainTreatments: () => [],
  } as unknown as BodyPort;
  return { port, parts, blood };
}

const TICK_MS = 1000 / 30;

describe("gateway: body message resend", () => {
  it("resends on a display-precision change only", async () => {
    let now = 1_000_000;
    const body = fakeBody();
    gw = new Gateway({ clock: () => now, disconnectGraceMs: 1000, credentialStore: await makeCredentialStore(), world: new SimWorld(), body: body.port, spawnPoint: { x: 0, z: 0 } });
    const port = await gw.listen();
    gw.frame(now);
    const alice = new HeadlessClient();
    await alice.connect(`ws://127.0.0.1:${port}`);
    const snapP = alice.waitFor(MessageType.Snapshot, 1);
    await alice.hello("alice", { username: "alice", password: TEST_PASSWORD });
    await snapP;

    /** Run 12 ticks (two body checks), let the socket drain, return the body messages seen so far. */
    const run = async (): Promise<BodyMessage[]> => {
      for (let i = 0; i < 12; i++) gw!.frame((now += TICK_MS));
      await new Promise((r) => setTimeout(r, 50));
      return alice.payloads(MessageType.Body).map((p) => decodeControl<BodyMessage>(p));
    };

    const base = (await run()).length;
    assert.ok(base >= 1, "the first check (or the join) sends the body");
    assert.equal((await run()).length, base, "nothing changed: nothing sent");

    body.parts[0].hp = 40.001;
    body.blood.v = 500.04;
    assert.equal((await run()).length, base, "below display precision: nothing sent");

    body.parts[0].hp = 39.5;
    let seen = await run();
    assert.equal(seen.length, base + 1, "hp moved a hundredth or more: sent once");
    assert.equal(seen.at(-1)!.parts[0].hp, 39.5);

    body.blood.v = 480;
    seen = await run();
    assert.equal(seen.length, base + 2, "blood moved a tenth or more");
    assert.equal(seen.at(-1)!.blood, 480);

    body.parts[1].bleeding = true;
    seen = await run();
    assert.equal(seen.length, base + 3, "bleeding started");
    assert.equal(seen.at(-1)!.parts[1].bleeding, true);

    body.parts[1].state = "maimed";
    seen = await run();
    assert.equal(seen.length, base + 4, "a part's state changed");
    assert.equal(seen.at(-1)!.parts[1].state, "maimed");

    body.blood.max = 450;
    seen = await run();
    assert.equal(seen.length, base + 5, "bloodMax changed");
    assert.equal(seen.at(-1)!.bloodMax, 450);
    assert.equal((await run()).length, base + 5, "settled: nothing more");
    await alice.close();
  });
});
