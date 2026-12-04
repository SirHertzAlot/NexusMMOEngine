/**
 * Admin console (roadmap A1, protocol 0x10): real Gateway + WebSocket
 * clients. An admin runs help/whoami and lands in the command log; a
 * non-admin, a malformed or unknown command, and a pre-welcome sender
 * are all answered 4003 and logged as rejected.
 */

import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  decodeControl,
  encodeControl,
  MessageType,
  type AdminResult,
  type ErrorMessage,
  type SkillsMessage,
} from "@mmo-engine/protocol";
import { Gateway, type GatewayOptions } from "../../src/net/gateway.js";
import type { AdminCommandContext, AdminExtension } from "../../src/net/extension.js";
import { HeadlessClient, type HelloAuth } from "./headless-client.js";
import { makeCredentialStore, TEST_PASSWORD } from "./auth-harness.js";
import { MasterySystem } from "../../src/stats/mastery-system.js";
import { loadGameRules } from "../../src/rules/boot.js";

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

const creds = (username: string): HelloAuth => ({
  username,
  password: TEST_PASSWORD,
});

async function join(url: string, username: string): Promise<{ client: HeadlessClient; entity: bigint }> {
  const client = new HeadlessClient();
  await client.connect(url);
  const snapP = client.waitFor(MessageType.Snapshot, 1);
  const welcome = await client.hello(username, creds(username));
  await snapP;
  return { client, entity: BigInt(welcome.player_entity) };
}

async function joinClient(url: string, username: string): Promise<HeadlessClient> {
  return (await join(url, username)).client;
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

describe("gateway: admin console", () => {
  it("a named admin runs help and whoami", async () => {
    const url = await startGateway({ admins: ["alice"] });
    const client = await joinClient(url, "alice");
    const help = await admin(client, "help");
    assert.equal(help.ok, true);
    assert.match(help.message, /whoami/);
    const who = await admin(client, "whoami");
    assert.equal(who.ok, true);
    assert.match(who.message, /alice/);
    const log = gw!.adminLogEntries();
    assert.deepEqual(
      log.map((e) => [e.username, e.command, e.ok]),
      [["alice", "help", true], ["alice", "whoami", true]],
    );
    await client.close();
  });

  it("runs a command an extension registered, and lists it in help (ES6a)", async () => {
    // Until `ES6a` the console had a `civic` branch of its own: the gateway
    // imported `runCivicAdminCommand`, cast the registered extension to
    // `CivicService`, and had `civic` written into this help line. An
    // extension says its word now and the gateway knows nothing else about
    // it — which is what lets a game add a GM command without a fork.
    const seen: Array<{ args: unknown; actor: string; gold: boolean; tick: number }> = [];
    const url = await startGateway({
      admins: ["alice"],
      extensions: [
        {
          kind: "prodding",
          onMessage: () => undefined,
          adminCommand: "prod",
          runAdminCommand: (args: unknown, actor: string, ctx: AdminCommandContext) => {
            seen.push({ args, actor, gold: ctx.grantGold(1, 5), tick: ctx.tick });
            return { ok: true, message: "prodded" };
          },
        } satisfies AdminExtension,
      ],
    });
    const client = await joinClient(url, "alice");

    const help = await admin(client, "help");
    assert.match(help.message, /\bprod\b/, "help should list what an extension registered");
    assert.doesNotMatch(help.message, /\bcivic\b/, "and no longer name one game's command");

    const r = await admin(client, "prod", { how: "gently" });
    assert.deepEqual([r.ok, r.message], [true, "prodded"]);
    assert.deepEqual(seen, [{ args: { how: "gently" }, actor: "alice", gold: false, tick: gw!.serverTick }]);
    // `grantGold` answered false rather than throwing: this server has no
    // wallet port, and an absent port is a feature it lacks.
    assert.deepEqual(gw!.adminLogEntries().map((e) => [e.command, e.ok]), [["help", true], ["prod", true]]);
    await client.close();
  });

  it("a refused extension command is answered 4003 and logged (ES6a)", async () => {
    const url = await startGateway({
      admins: ["alice"],
      extensions: [
        {
          kind: "prodding",
          onMessage: () => undefined,
          adminCommand: "prod",
          runAdminCommand: () => ({ ok: false, message: "not here" }),
        } satisfies AdminExtension,
      ],
    });
    const client = await joinClient(url, "alice");
    const errP = client.waitFor(MessageType.Error, 1);
    client.sendRaw(MessageType.Admin, encodeControl({ kind: "admin", command: "prod" }));
    const [payload] = await errP;
    assert.equal(decodeControl<ErrorMessage>(payload).code, 4003);
    assert.deepEqual(gw!.adminLogEntries().map((e) => [e.command, e.ok]), [["prod", false]]);
    await client.close();
  });

  it("an extension cannot take over one of the engine's own commands (ES6a)", async () => {
    // The lookup skips the fixed list, so `whoami` stays the engine's
    // however an extension names itself. A game that could shadow `help`
    // or `pause` would be a game that can lock an operator out.
    let called = false;
    const url = await startGateway({
      admins: ["alice"],
      extensions: [
        {
          kind: "shadowing",
          onMessage: () => undefined,
          adminCommand: "whoami",
          runAdminCommand: () => {
            called = true;
            return { ok: true, message: "mine" };
          },
        } satisfies AdminExtension,
      ],
    });
    const client = await joinClient(url, "alice");
    const who = await admin(client, "whoami");
    assert.equal(who.ok, true);
    assert.match(who.message, /alice/);
    assert.equal(called, false, "the engine's command ran, not the extension's");
    await client.close();
  });

  it("an admin command is not also handled as chat (no stray 4003)", async () => {
    // Regression: the 0x10 case fell through into the 0x11 chat handler,
    // so every admin command was also parsed as chat and answered with a
    // "malformed chat" error after its result.
    const url = await startGateway({ admins: ["alice"] });
    const client = await joinClient(url, "alice");
    const before = client.payloads(MessageType.Error).length;
    const who = await admin(client, "whoami");
    assert.equal(who.ok, true);
    // A ping round trip orders us after anything the gateway sent for the command.
    const pong = client.waitFor(MessageType.Pong, 1);
    client.sendPing();
    await pong;
    const errors = client.payloads(MessageType.Error).slice(before).map((p) => decodeControl<ErrorMessage>(p));
    assert.deepEqual(errors, []);
  });

  it("a non-admin is rejected and logged", async () => {
    const url = await startGateway({ admins: ["alice"] });
    const client = await joinClient(url, "user-a");
    const errP = client.waitFor(MessageType.Error, 1);
    client.sendRaw(MessageType.Admin, encodeControl({ kind: "admin", command: "whoami" }));
    const [payload] = await errP;
    assert.equal(decodeControl<ErrorMessage>(payload).code, 4003);
    assert.deepEqual(
      gw!.adminLogEntries().map((e) => [e.username, e.command, e.ok]),
      [["user-a", "whoami", false]],
    );
    await client.close();
  });

  it("unknown and malformed commands are rejected", async () => {
    const url = await startGateway({ admins: ["alice"] });
    const client = await joinClient(url, "alice");
    const errP = client.waitFor(MessageType.Error, 2);
    client.sendRaw(MessageType.Admin, encodeControl({ kind: "admin", command: "nuke" }));
    client.sendRaw(MessageType.Admin, encodeControl({ kind: "admin" }));
    const errs = await errP;
    for (const payload of errs) assert.equal(decodeControl<ErrorMessage>(payload).code, 4003);
    await client.close();
  });

  it("pre-welcome senders are rejected", async () => {
    const url = await startGateway({ admins: ["alice"] });
    const client = new HeadlessClient();
    await client.connect(url);
    const errP = client.waitFor(MessageType.Error, 1);
    client.sendRaw(MessageType.Admin, encodeControl({ kind: "admin", command: "whoami" }));
    const [payload] = await errP;
    assert.equal(decodeControl<ErrorMessage>(payload).code, 4003);
    await client.close();
  });

  it("a dev server treats every account as admin", async () => {
    const url = await startGateway({ devServer: true });
    const client = await joinClient(url, "user-b");
    const who = await admin(client, "whoami");
    assert.equal(who.ok, true);
    assert.match(who.message, /dev server/);
    await client.close();
  });

  it("inspect dumps the caller's own avatar as me", async () => {
    const url = await startGateway({ admins: ["alice"] });
    const client = await joinClient(url, "alice");
    const res = await admin(client, "inspect", { entity: "me" });
    assert.equal(res.ok, true);
    assert.match(res.message, /Transform: pos /);
    assert.match(res.message, /Health: /);
    assert.match(res.message, /Locomotion: /);
    await client.close();
  });

  it("inspect reads an arbitrary entity id and rejects unknown ones", async () => {
    const url = await startGateway({ admins: ["alice"] });
    const { client, entity } = await join(url, "alice");
    const res = await admin(client, "inspect", { entity: entity.toString() });
    assert.equal(res.ok, true);
    assert.match(res.message, new RegExp(`entity ${entity}`));
    const errP = client.waitFor(MessageType.Error, 1);
    client.sendRaw(MessageType.Admin, encodeControl({ kind: "admin", command: "inspect", args: { entity: "999999999999" } }));
    const [payload] = await errP;
    assert.equal(decodeControl<ErrorMessage>(payload).code, 4003);
    await client.close();
  });

  it("set changes a field and inspect shows it; bad writes are rejected", async () => {    const url = await startGateway({ admins: ["alice"] });
    const { client, entity } = await join(url, "alice");
    const set = await admin(client, "set", { entity: entity.toString(), component: "Health", field: "current", value: 33 });
    assert.equal(set.ok, true);
    assert.match(set.message, /Health\.current = 33/);
    const after = await admin(client, "inspect", { entity: entity.toString() });
    assert.match(after.message, /Health: 33\//);
    const bad = [
      { entity: entity.toString(), component: "Nope", field: "current", value: 1 },
      { entity: entity.toString(), component: "Health", field: "nope", value: 1 },
      { entity: entity.toString(), component: "Locomotion", field: "mode", value: 1.5 },
      { entity: "999999999999", component: "Health", field: "current", value: 1 },
    ];
    for (const args of bad) {
      const errP = client.waitFor(MessageType.Error, 1);
      client.sendRaw(MessageType.Admin, encodeControl({ kind: "admin", command: "set", args }));
      const [payload] = await errP;
      assert.equal(decodeControl<ErrorMessage>(payload).code, 4003, JSON.stringify(args));
    }
    // The pool still reads through the sim: a rejected write changed nothing.
    const same = await admin(client, "inspect", { entity: entity.toString() });
    assert.match(same.message, /Health: 33\//);
    await client.close();
  });

  it("find locates the avatar by its id or by a component it carries", async () => {
    const url = await startGateway({ admins: ["alice"] });
    const { client, entity } = await join(url, "alice");
    const byId = await admin(client, "find", { query: entity.toString() });
    assert.equal(byId.ok, true);
    assert.ok(byId.message.includes(entity.toString()), byId.message);
    const byComp = await admin(client, "find", { query: "Health" });
    assert.ok(byComp.message.includes(entity.toString()), byComp.message);
    const none = await admin(client, "find", { query: "zz-no-such-thing" });
    assert.equal(none.ok, true);
    assert.match(none.message, /no entity matches/);
    await client.close();
  });

  it("teleport moves the avatar with ground snap; heal fills; fly flips the bit", async () => {
    const url = await startGateway({ admins: ["alice"], groundHeightAt: () => 42 });
    const { client, entity } = await join(url, "alice");
    const tp = await admin(client, "teleport", { x: 100, z: 200 });
    assert.equal(tp.ok, true);
    assert.match(tp.message, /teleported .* to 100 200/);
    const at = await admin(client, "inspect", { entity: entity.toString() });
    assert.match(at.message, /Transform: pos 100 42 200/);
    const hurt = await admin(client, "set", { entity: entity.toString(), component: "Health", field: "current", value: 5 });
    assert.equal(hurt.ok, true);
    const healed = await admin(client, "heal", {});
    assert.equal(healed.ok, true);
    assert.match(healed.message, /healed .* to 100/);
    const fly = await admin(client, "fly", { on: true });
    assert.equal(fly.ok, true);
    const flying = await admin(client, "inspect", { entity: entity.toString() });
    assert.match(flying.message, /Locomotion: mode 0 abilities 3 breath/);
    const grounded = await admin(client, "fly", { on: false });
    assert.equal(grounded.ok, true);
    await client.close();
  });

  it("time shows the clock and sets it by the hour", async () => {
    const url = await startGateway({ admins: ["alice"], dayClock: { seconds: 600, offset: 0 } });
    const client = await joinClient(url, "alice");
    const show = await admin(client, "time", {});
    assert.equal(show.ok, true);
    assert.match(show.message, /([01]\d|2[0-3]):[0-5]\d/);
    const set = await admin(client, "time", { hour: 6, minute: 30 });
    assert.equal(set.ok, true);
    const again = await admin(client, "time", {});
    assert.match(again.message, /06:30/);
    await client.close();
  });

  it("setting the time tells every live client the new day", async () => {
    const url = await startGateway({ admins: ["alice"], dayClock: { seconds: 600, offset: 0 } });
    const alice = await joinClient(url, "alice");
    const other = await joinClient(url, "user-a");
    const gotP = other.waitFor(MessageType.Chat, 1);
    const set = await admin(alice, "time", { hour: 12 });
    assert.equal(set.ok, true);
    const [payload] = await gotP;
    const msg = decodeControl<{ kind: string; day: { seconds: number; offset: number } }>(payload);
    assert.equal(msg.kind, "time");
    assert.equal(msg.day.seconds, 600);
    assert.ok(msg.day.offset >= 0 && msg.day.offset < 1);
    await alice.close();
    await other.close();
  });

  it("weather shows the override and forcing one tells every live client", async () => {
    const url = await startGateway({ admins: ["alice"] });
    const alice = await joinClient(url, "alice");
    const other = await joinClient(url, "user-a");
    const show = await admin(alice, "weather", {});
    assert.equal(show.ok, true);
    assert.match(show.message, /auto/);
    const gotP = other.waitFor(MessageType.Chat, 1);
    const set = await admin(alice, "weather", { weather: "rain" });
    assert.equal(set.ok, true);
    const [payload] = await gotP;
    const msg = decodeControl<{ kind: string; weather: string }>(payload);
    assert.deepEqual(msg, { kind: "weather", weather: "rain" });
    const again = await admin(alice, "weather", {});
    assert.match(again.message, /rain/);
    const errP = alice.waitFor(MessageType.Error, 1);
    alice.sendRaw(MessageType.Admin, encodeControl({ kind: "admin", command: "weather", args: { weather: "storm" } }));
    const [err] = await errP;
    assert.equal(decodeControl<ErrorMessage>(err).code, 4003);
    await alice.close();
    await other.close();
  });

  it("god toggles invulnerability on the avatar", async () => {
    const url = await startGateway({ admins: ["alice"] });
    const client = await joinClient(url, "alice");
    const on = await admin(client, "god", { on: true });
    assert.equal(on.ok, true);
    assert.match(on.message, /god-mode on for/);
    const off = await admin(client, "god", { on: false });
    assert.equal(off.ok, true);
    assert.match(off.message, /god-mode off for/);
    await client.close();
  });

  it("noclip toggles free flight on the avatar", async () => {
    const url = await startGateway({ admins: ["alice"] });
    const client = await joinClient(url, "alice");
    const on = await admin(client, "noclip", { on: true });
    assert.equal(on.ok, true);
    assert.match(on.message, /no-clip on for/);
    const off = await admin(client, "noclip", { on: false });
    assert.equal(off.ok, true);
    assert.match(off.message, /no-clip off for/);
    await client.close();
  });

  it("god on maxes every skill; god off keeps them", async () => {
    const { rules } = loadGameRules();
    const mastery = new MasterySystem(rules.skills, () => 1000, rules.disciplines.disciplines);
    const url = await startGateway({ admins: ["alice"], mastery, systems: [mastery] });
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

  it("spawnlist names the table; spawn plants at me; despawn removes", async () => {
    const url = await startGateway({
      admins: ["alice"],
      spawnTable: { version: 1, archetypes: { "test-tree": { asset: "test-tree" } } },
    });
    const { client } = await join(url, "alice");
    const list = await admin(client, "spawnlist");
    assert.equal(list.ok, true);
    assert.match(list.message, /test-tree/);
    const spawned = await admin(client, "spawn", { asset: "test-tree" });
    assert.equal(spawned.ok, true);
    const id = spawned.message.split(" ").at(-1)!;
    const seen = await admin(client, "inspect", { entity: id });
    assert.equal(seen.ok, true);
    assert.match(seen.message, /AssetRef: hash \d+ variant 0/);
    const gone = await admin(client, "despawn", { entity: id });
    assert.equal(gone.ok, true);
    const errP = client.waitFor(MessageType.Error, 1);
    client.sendRaw(MessageType.Admin, encodeControl({ kind: "admin", command: "inspect", args: { entity: id } }));
    const [payload] = await errP;
    assert.equal(decodeControl<ErrorMessage>(payload).code, 4003, "despawned reads as unknown");
    await client.close();
  });

  it("spawnlist names creature kinds too, and spawn routes a creature kind to the shared spawner", async () => {
    const packs: string[] = [];
    const url = await startGateway({
      admins: ["alice"],
      creatures: {
        has: (k: string) => k === "wolf",
        kinds: () => ["wolf"],
        spawnPack: (_sim: unknown, kind: string) => {
          packs.push(kind);
          return [];
        },
      },
    });
    const { client } = await join(url, "alice");
    const list = await admin(client, "spawnlist");
    assert.equal(list.ok, true);
    assert.ok(list.message.split(" ").includes("wolf"), list.message);
    const spawned = await admin(client, "spawn", { asset: "wolf" });
    assert.equal(spawned.ok, true);
    assert.match(spawned.message, /spawned a pack of 0 wolf/);
    assert.deepEqual(packs, ["wolf"]);
    await client.close();
  });

  it("spawn rejects unknown assets; despawn refuses live avatars", async () => {
    const url = await startGateway({
      admins: ["alice"],
      spawnTable: { version: 1, archetypes: { "test-tree": { asset: "test-tree" } } },
    });
    const { client, entity } = await join(url, "alice");
    for (const args of [{ asset: "nope" }, { entity: entity.toString() }]) {
      const errP = client.waitFor(MessageType.Error, 1);
      client.sendRaw(
        MessageType.Admin,
        encodeControl({ kind: "admin", command: args.asset ? "spawn" : "despawn", args }),
      );
      const [payload] = await errP;
      assert.equal(decodeControl<ErrorMessage>(payload).code, 4003, JSON.stringify(args));
    }
    await client.close();
  });
});
