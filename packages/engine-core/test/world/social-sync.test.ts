/**
 * `SocialWorldSync` works with no kit installed (`ES5v`).
 *
 * The sync stays in the engine: a region's guilds and parties are a hot cache
 * of the world server's copy, and keeping the two in step is infrastructure
 * rather than a game's rules. It is also why the engine still names
 * `GuildRecord`, `GuildStore`, `PartyRecord` and `PartyStore` after the
 * guilds themselves left for `@mmo-engine/kit-social`.
 *
 * Which raises the question this file answers. The full round trip — a real
 * `WorldCoreImpl`, two regions, SQLite stores and real books — moved to
 * `kit-social/test/world-social.test.ts`, because it needs a `GuildBook` and
 * the engine may not import a kit. That left nothing in the engine's own
 * suite covering a file the engine keeps, and "the kit's tests cover it" is
 * the answer that quietly makes a kit mandatory.
 *
 * So this drives the sync through the store interfaces alone: no book, no
 * SQLite, no kit, one fake world. If the engine ever comes to need more than
 * a record and a store to keep social state in step, this file stops
 * compiling, which is the point of it.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SOCIAL_ID_BASE, type SocialKind, type SocialRecord } from "@mmo-engine/world-server";
import type { GuildRecord, GuildStore } from "../../src/guild.js";
import type { PartyRecord, PartyStore } from "../../src/party.js";
import { memorySocialStore } from "../../src/social-store.js";
import { WorldTransportError } from "../../src/world/client.js";
import { SocialWorldSync, type SocialWorldClient } from "../../src/world/social-sync.js";

/**
 * The smallest `GuildStore` there is. `memoryGuildStore` is the kit's now, so
 * the engine's own test writes the five lines rather than reaching for it —
 * which is the honest measure of what the interface asks.
 */
function guildStore(): GuildStore & { map: Map<number, GuildRecord> } {
  const map = new Map<number, GuildRecord>();
  const log: Array<{ guild: number; at: number; text: string }> = [];
  return {
    map,
    loadAll: () => ({ guilds: [...map.values()], log: [...log] }),
    saveGuild: (g) => void map.set(g.id, g),
    deleteGuild: (id) => void map.delete(id),
    appendLog: (guild, at, text) => void log.push({ guild, at, text }),
  };
}

function partyStore(): PartyStore & { map: Map<number, PartyRecord> } {
  const map = new Map<number, PartyRecord>();
  return {
    map,
    loadAll: () => [...map.values()],
    saveParty: (p) => void map.set(p.id, p),
    deleteParty: (id) => void map.delete(id),
  };
}

/** A world server that keeps records in a Map and counts versions as the real one does. */
class FakeWorld implements SocialWorldClient {
  readonly records = new Map<string, SocialRecord>();
  readonly puts: Array<{ kind: SocialKind; key: string; expectedVersion: number }> = [];
  private nextId = SOCIAL_ID_BASE + 1;

  async putSocialRecord(kind: SocialKind, key: string, doc: unknown, expectedVersion: number): Promise<SocialRecord> {
    this.puts.push({ kind, key, expectedVersion });
    const at = `${kind}:${key}`;
    const stored = this.records.get(at)?.version ?? 0;
    if (stored !== expectedVersion) {
      throw new WorldTransportError(409, `${kind} ${key} is at version ${stored}, not ${expectedVersion}`);
    }
    const record: SocialRecord = { kind, key, doc, version: stored + 1, regionId: "a", updatedAt: 1 };
    this.records.set(at, record);
    return record;
  }

  async getSocialRecords(kind: SocialKind): Promise<SocialRecord[]> {
    return [...this.records.values()].filter((r) => r.kind === kind);
  }

  async allocateSocialIds(_kind: "guild" | "party", count: number): Promise<number[]> {
    return Array.from({ length: count }, () => this.nextId++);
  }

  /** A record written by "another region", at a version this one has not seen. */
  seed(kind: SocialKind, key: string, doc: unknown, version = 1): void {
    this.records.set(`${kind}:${key}`, { kind, key, doc, version, regionId: "b", updatedAt: 1 });
  }
}

const ADA_GUILD = (id: number): GuildRecord => ({
  id,
  name: "The Wandering Few",
  tag: "TWF",
  motd: "",
  members: [{ name: "Ada", rank: "leader", joinedAt: 0 }],
});

function sync(world: FakeWorld) {
  const guilds = guildStore();
  const parties = partyStore();
  const social = memorySocialStore();
  const lines: string[] = [];
  return {
    guilds,
    parties,
    social,
    lines,
    s: new SocialWorldSync({ client: world, guilds, parties, social, log: (l) => lines.push(l) }),
  };
}

describe("ES5v: the world sync needs a record and a store, not a book", () => {
  it("renumbers a guild only this region had onto a world id", async () => {
    const world = new FakeWorld();
    const r = sync(world);
    r.guilds.map.set(7, ADA_GUILD(7));

    await r.s.boot();

    assert.equal(r.guilds.map.has(7), false, "the pre-fleet id is gone");
    const ids = [...r.guilds.map.keys()];
    assert.deepEqual(ids, [SOCIAL_ID_BASE + 1], "and the guild is back under a world id");
    assert.equal(r.guilds.map.get(ids[0] as number)?.name, "The Wandering Few");
    assert.ok(
      r.lines.some((l) => l.includes("renumbered to world id")),
      `expected a renumber line, got ${JSON.stringify(r.lines)}`,
    );
  });

  it("a write through the tracked store goes uphill, version-guarded", async () => {
    const world = new FakeWorld();
    const r = sync(world);
    await r.s.boot();

    const id = SOCIAL_ID_BASE + 50;
    r.s.guildStore.saveGuild(ADA_GUILD(id));
    await r.s.push();

    assert.deepEqual(world.puts, [{ kind: "guild", key: String(id), expectedVersion: 0 }]);
    assert.equal((world.records.get(`guild:${id}`)?.doc as GuildRecord).tag, "TWF");

    // A second edit is guarded by the version this region now knows about.
    r.s.guildStore.appendLog(id, 1, "Bo joined");
    await r.s.push();
    assert.deepEqual(world.puts.at(-1), { kind: "guild", key: String(id), expectedVersion: 1 });
  });

  it("refresh writes a newer world record into the local store", async () => {
    const world = new FakeWorld();
    const r = sync(world);
    await r.s.boot();

    const id = SOCIAL_ID_BASE + 9;
    world.seed("guild", String(id), { ...ADA_GUILD(id), motd: "Raid at dusk" });
    world.seed("friends", "ada", ["Bo"]);
    await r.s.refresh();

    assert.equal(r.guilds.map.get(id)?.motd, "Raid at dusk");
    assert.deepEqual(r.social.loadFriends(), [{ owner: "ada", friend: "Bo" }]);
  });

  it("a 409 drops the local edit and takes the world's copy", async () => {
    const world = new FakeWorld();
    const r = sync(world);
    const id = SOCIAL_ID_BASE + 3;
    world.seed("guild", String(id), ADA_GUILD(id), 4);
    await r.s.boot();

    // Another region writes while this one is editing.
    world.seed("guild", String(id), { ...ADA_GUILD(id), motd: "theirs" }, 5);
    r.s.guildStore.saveGuild({ ...ADA_GUILD(id), motd: "mine" });
    await r.s.push();

    assert.equal(r.guilds.map.get(id)?.motd, "theirs", "the loser rereads rather than overwriting");
    assert.ok(
      r.lines.some((l) => l.includes("changed on another region first")),
      `expected the clash to be logged, got ${JSON.stringify(r.lines)}`,
    );
  });

  it("a world outage leaves the local stores as they are", async () => {
    const world = new FakeWorld();
    const r = sync(world);
    r.guilds.map.set(7, ADA_GUILD(7));
    world.getSocialRecords = async () => {
      throw new WorldTransportError(503, "world is down");
    };

    await r.s.boot();

    assert.deepEqual([...r.guilds.map.keys()], [7], "nothing was renumbered or dropped");
    assert.ok(r.lines.some((l) => l.includes("the local stores stand")));
  });
});
