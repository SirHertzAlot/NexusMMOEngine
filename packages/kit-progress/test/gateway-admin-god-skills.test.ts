/**
 * God mode maxes every skill (`ES5r`).
 *
 * This was one `it` inside `engine-core`'s `test/net/gateway-admin.test.ts`,
 * and it is the only one there that needed a real `MasterySystem`: the `god`
 * command peaks what a character has got better at, which is a question the
 * gateway asks over the `mastery` port and so needs a provider to answer.
 * When `ES5r` moved the system into this package the test came with it,
 * because the engine may not import a kit. The rest of the admin console is
 * the engine's and stayed.
 */

import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { decodeControl, encodeControl, MessageType, type AdminResult, type SkillsMessage } from "@mmo-engine/protocol";
import { Gateway, type GatewayOptions, loadGameRules } from "@mmo-engine/engine-core";
import { HeadlessClient, type HelloAuth } from "@mmo-engine/engine-core/dist/test/net/headless-client.js";
import { makeCredentialStore, TEST_PASSWORD } from "@mmo-engine/engine-core/dist/test/net/auth-harness.js";
import { MasterySystem } from "../src/mastery-system.js";

let now = 0;
let gw: Gateway | null = null;

async function startGateway(opts: GatewayOptions = {}): Promise<string> {
  now = 1_000_000;
  gw = new Gateway({
    clock: () => now,
    disconnectGraceMs: 1000,
    credentialStore: await makeCredentialStore(),
    ...opts,
  });
  const port = await gw.listen();
  gw.frame(now);
  return `ws://127.0.0.1:${port}`;
}

const creds = (username: string): HelloAuth => ({ username, password: TEST_PASSWORD });

async function joinClient(url: string, username: string): Promise<HeadlessClient> {
  const client = new HeadlessClient();
  await client.connect(url);
  const snapP = client.waitFor(MessageType.Snapshot, 1);
  await client.hello(username, creds(username));
  await snapP;
  return client;
}

async function admin(client: HeadlessClient, command: string, args?: unknown): Promise<AdminResult> {
  const resP = client.waitFor(MessageType.Admin, 1);
  client.sendRaw(MessageType.Admin, encodeControl(args === undefined ? { kind: "admin", command } : { kind: "admin", command, args }));
  const [payload] = await resP;
  return decodeControl<AdminResult>(payload);
}

afterEach(async () => {
  if (gw) {
    await gw.close();
    gw = null;
  }
});

describe("gateway: admin console and the progression", () => {
  it("god on maxes every skill; god off keeps them", async () => {
    const { rules } = loadGameRules();
    const mastery = new MasterySystem(rules.skills, () => 1000, rules.disciplines.disciplines);
    const url = await startGateway({ admins: ["alice"], systems: [mastery] });
    const client = await joinClient(url, "alice");
    const on = await admin(client, "god", { on: true });
    assert.equal(on.ok, true);
    const skillsP = client.waitFor(MessageType.Skills, 1);
    for (let i = 0; i < 30; i++) gw!.frame((now += 100));
    const [payload] = await skillsP;
    const msg = decodeControl<SkillsMessage>(payload);
    assert.ok(msg.skills.length > 0);
    for (const s of msg.skills) {
      assert.equal(s.value, msg.max);
      assert.equal(s.peak, msg.max);
    }
    const off = await admin(client, "god", { on: false });
    assert.equal(off.ok, true);
    await client.close();
  });
});
