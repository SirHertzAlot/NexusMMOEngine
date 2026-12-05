/**
 * The player's skills over the wire (roadmap M4, protocol 0x1b).
 *
 * Joining sends the whole sheet — every skill, the familiarity a character
 * has with particular item families, the disciplines they have unlocked and
 * the ones they are working toward — and it goes out again when any of that
 * moves. The admin console can set one outright.
 *
 * This was a `describe` inside `kit-combat`'s `test/net/gateway-body.test.ts`
 * until `ES5r`. Its subject is `MasterySystem`, which is this package's now,
 * and `kit-combat` is the kit the others are copied from, so it keeps no
 * cross-kit edge: the test came here instead.
 *
 * Everything the gateway does here it does through the `mastery` port
 * (`ES5q`). Where this test used to write the skill sheet's two arrays by
 * index, it calls `set` and `useFamily` — the arrays are exactly what the
 * port exists to stop a host knowing about.
 */

import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { decodeControl, encodeControl, MessageType, type AdminResult, type ErrorMessage, type SkillsMessage } from "@mmo-engine/protocol";
import { Gateway, loadGameRules, SimWorld } from "@mmo-engine/engine-core";
import { HeadlessClient } from "@mmo-engine/engine-core/dist/test/net/headless-client.js";
import { makeCredentialStore, TEST_PASSWORD } from "@mmo-engine/engine-core/dist/test/net/auth-harness.js";
import { MasterySystem } from "../src/mastery-system.js";

let now = 0;
let gw: Gateway | null = null;

afterEach(async () => {
  if (gw) {
    await gw.close();
    gw = null;
  }
});

describe("gateway: skills (M4)", () => {
  it("sends the player's skills, familiarity and disciplines on joining and when they change", async () => {
    const { rules } = loadGameRules();
    const world = new SimWorld();
    const mastery = new MasterySystem(rules.skills, () => 1000, rules.disciplines.disciplines);
    now = 1_000_000;
    gw = new Gateway({ clock: () => now, world, credentialStore: await makeCredentialStore(), systems: [mastery] });
    const port = await gw.listen();
    gw.frame(now);
    const client = new HeadlessClient();
    await client.connect(`ws://127.0.0.1:${port}`);
    const first = client.waitFor(MessageType.Skills, 1);
    const welcome = await client.hello("user-a", { username: "user-a", password: TEST_PASSWORD });
    const joined = decodeControl<SkillsMessage>((await first)[0]);
    assert.equal(joined.max, rules.skills.max);
    assert.deepEqual(joined.skills.map((k) => k.id), rules.skills.skills.map((k) => k.id));
    assert.deepEqual(joined.disciplines, []);
    assert.deepEqual(joined.toward?.map((d) => d.id), rules.disciplines.disciplines.map((d) => d.id), "every discipline is a goal");
    assert.deepEqual(joined.toward?.find((d) => d.id === "bladeMaster")?.requires, [{ skill: "cutting", level: 80 }, { skill: "parrying", level: 70 }]);

    const me = world.resolveWireId(BigInt(welcome.player_entity));
    // Through the `mastery` port, as the admin console does (`ES5q`): this
    // used to write the sheet's two arrays by index, which is the shape the
    // port exists to stop the host knowing.
    for (const [id, level] of Object.entries(rules.disciplines.disciplines.find((d) => d.id === "bladeMaster")!.requires)) {
      assert.equal(mastery.set(me, id, level), null);
    }
    mastery.useFamily(me, "sword", 1000);
    const changed = client.waitFor(MessageType.Skills, 1);
    for (let i = 0; i < 31; i++) {
      now += 1000 / 30;
      gw.frame(now);
    }
    const after = decodeControl<SkillsMessage>((await changed)[0]);
    assert.deepEqual(after.disciplines.map((d) => [d.id, d.active, d.unlocks]), [["bladeMaster", true, ["disarm"]]]);
    assert.deepEqual(after.disciplines[0].requires, [{ skill: "cutting", level: 80 }, { skill: "parrying", level: 70 }]);
    assert.equal(after.toward?.some((d) => d.id === "bladeMaster"), false, "no longer a goal");
    assert.deepEqual(after.familiarity, [{ family: "sword", value: rules.skills.familiarity.perUse }]);
    assert.equal(after.skills.find((k) => k.id === "cutting")!.value, 80);
    await client.close();
  });

  it("the admin console sets a skill, peak with it", async () => {
    const { rules } = loadGameRules();
    const world = new SimWorld();
    const mastery = new MasterySystem(rules.skills, () => 1000, rules.disciplines.disciplines);
    now = 1_000_000;
    gw = new Gateway({ clock: () => now, world, credentialStore: await makeCredentialStore(), systems: [mastery], admins: ["user-a"] });
    const port = await gw.listen();
    gw.frame(now);
    const client = new HeadlessClient();
    await client.connect(`ws://127.0.0.1:${port}`);
    const welcome = await client.hello("user-a", { username: "user-a", password: TEST_PASSWORD });
    const admin = async (args: unknown): Promise<AdminResult> => {
      const p = client.waitFor(MessageType.Admin, 1);
      client.sendRaw(MessageType.Admin, encodeControl({ kind: "admin", command: "skill", args }));
      return decodeControl<AdminResult>((await p)[0]);
    };
    const r = await admin({ id: "medicine", value: 120 });
    assert.deepEqual([r.ok, r.message], [true, `medicine ${rules.skills.max}`]);
    const me = world.resolveWireId(BigInt(welcome.player_entity));
    assert.equal(mastery.sheetOf(me).get("medicine"), rules.skills.max);
    // A refused admin command answers as a 4003 error.
    const badP = client.waitFor(MessageType.Error, 1);
    client.sendRaw(MessageType.Admin, encodeControl({ kind: "admin", command: "skill", args: { id: "juggling", value: 1 } }));
    assert.match(decodeControl<ErrorMessage>((await badP)[0]).message, /no skill "juggling"/);
    await client.close();
  });
});
