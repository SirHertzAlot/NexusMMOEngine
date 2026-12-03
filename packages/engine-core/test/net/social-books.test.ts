/**
 * The gateway stops building its social books (roadmap `ES5u`).
 *
 * The last and hardest of the run-ups `ES5e`, `ES5i`–`ES5m`, `ES5o`, `ES5q`
 * and `ES5s` each did before their kit's files moved. The gateway did not
 * merely *name* `GuildBook`, `PartyBook` and `FriendBook` — it
 * **constructed** all three, which is the knot `ES4c`/`ES4d` left behind:
 * you cannot ask for something by name and also be the one who decides how
 * it is built. Thirty-six members across the three, reached through three
 * private fields.
 *
 * What this file holds:
 *
 * 1. The gateway builds none of them, and names none of the three classes.
 * 2. The engine's own books satisfy the declarations, at compile time and at
 *    run time — a source-text gate alone passes on an interface nobody
 *    implements.
 * 3. A gateway given none of them has no guilds, no parties and no friend
 *    lists, and refuses each op with a reason rather than throwing.
 * 4. The three declarations name no class, so a game can implement them.
 *
 * Clause 3 is a stated behaviour change. Before `ES5u` a gateway with no
 * social module silently got books over in-memory stores: guilds worked, and
 * quietly persisted nothing. The engine's rule everywhere else is that an
 * absent module is a feature this server lacks, never an error, and it says
 * so now.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { Gateway } from "../../src/net/gateway.js";
import { GuildBook } from "../../src/guild.js";
import { PartyBook } from "../../src/party.js";
import { FriendBook } from "../../src/friends.js";
import {
  NO_FRIENDS,
  NO_GUILDS,
  NO_PARTIES,
  type FriendBookApi,
  type GuildBookApi,
  type PartyBookApi,
} from "../../src/net/social.js";

/** This test runs from packages/engine-core/dist/test/net. */
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "src");
const read = (rel: string): string => readFileSync(join(SRC, rel), "utf8");

/** Lines that are not comments, which is where a name counts as a reference. */
function code(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((l) => !l.trim().startsWith("//"))
    .join("\n");
}

describe("ES5u: the gateway asks for its social books", () => {
  it("builds none of the three", () => {
    const gw = code(read("net/gateway.ts"));
    for (const name of ["GuildBook", "PartyBook", "FriendBook"]) {
      assert.doesNotMatch(gw, new RegExp(`new ${name}\\b`), `gateway.ts still builds a ${name}`);
      assert.doesNotMatch(gw, new RegExp(`\\b${name}\\b`), `gateway.ts still names ${name}`);
    }
  });

  it("takes them as options and falls back to the absent forms", () => {
    const gw = code(read("net/gateway.ts"));
    assert.match(gw, /this\.guilds = opts\.guilds \?\? NO_GUILDS;/);
    assert.match(gw, /this\.parties = opts\.parties \?\? NO_PARTIES;/);
    assert.match(gw, /this\.friends = opts\.friends \?\? NO_FRIENDS;/);
  });

  it("no longer takes the two stores it only built books from", () => {
    // `socialStore` stays: the chat rules' BlockList is built from it here,
    // and blocking is the gateway's own rather than a game's.
    const gw = code(read("net/gateway.ts"));
    assert.doesNotMatch(gw, /\bguildStore\b/, "guildStore is the social module's business now");
    assert.doesNotMatch(gw, /\bpartyStore\b/, "partyStore is the social module's business now");
    assert.match(gw, /socialStore\?: SocialStore;/, "the BlockList is still built here");
  });

  it("the declarations name no implementation, so a game can write its own", () => {
    const decl = code(read("net/social.ts"));
    for (const name of ["GuildBook", "PartyBook", "FriendBook"]) {
      // The interfaces are `GuildBookApi` and friends, so a bare `GuildBook`
      // would be a reference to the class.
      assert.doesNotMatch(decl, new RegExp(`\\b${name}\\b(?!Api)`), `social.ts names ${name}`);
    }
  });

  it("the module builds them, and the host says over which stores", () => {
    const mod = readFileSync(join(SRC, "..", "..", "..", "modules", "social", "server.js"), "utf8");
    assert.match(mod, /ctx\.stores\.socialBooks = \{/, "the social module should publish the factory");
    for (const name of ["GuildBook", "PartyBook", "FriendBook"]) {
      assert.match(mod, new RegExp(`new ${name}\\(`), `the module should build a ${name}`);
    }
    // The host picks the stores, because in fleet mode the world sync's
    // tracked ones stand in front of the module's.
    const server = code(read("server.ts"));
    assert.match(server, /books\.open\(\{/, "server.ts should open the books");
    assert.match(server, /guilds: socialSync\?\.guildStore \?\? guildStore,/);
  });
});

describe("ES5u: the engine's own books answer the declarations", () => {
  // Compile time: the three classes conform. A source-text gate alone would
  // pass happily on an interface nobody implements.
  type Conforms<T extends U, U> = T;
  type _Guilds = Conforms<GuildBook, GuildBookApi>;
  type _Parties = Conforms<PartyBook, PartyBookApi>;
  type _Friends = Conforms<FriendBook, FriendBookApi>;

  it("a guild book still makes, invites into and names a guild", () => {
    let now = 1000;
    const guilds: GuildBookApi = new GuildBook(() => now);
    assert.deepEqual(guilds.create("Ada", "The Wandering Few", "TWF"), { ok: true, notify: ["Ada"] });
    assert.equal(guilds.guildName("Ada"), "The Wandering Few");
    assert.equal(guilds.tagOf("Ada"), "TWF");
    assert.equal(guilds.rankOf("Ada"), "leader");
    assert.deepEqual(guilds.guildOf("Ada"), ["Ada"]);
    assert.equal(guilds.invite("Ada", "Bo").ok, true);
    assert.deepEqual(guilds.pendingInvite("Bo"), { from: "Ada", guild: "The Wandering Few" });
    assert.equal(guilds.accept("Bo").ok, true);
    assert.deepEqual(guilds.guildOf("Bo").sort(), ["Ada", "Bo"]);
    now += 1;
    guilds.sweep();
  });

  it("a party book still invites, accepts and promotes", () => {
    let now = 1000;
    const parties: PartyBookApi = new PartyBook(() => now);
    assert.equal(parties.invite("Ada", "Bo").ok, true);
    assert.deepEqual(parties.pendingInvite("Bo"), { from: "Ada" });
    assert.equal(parties.accept("Bo").ok, true);
    assert.deepEqual(parties.partyOf("Ada").sort(), ["Ada", "Bo"]);
    assert.equal(parties.promote("Ada", "Bo").ok, true);
    assert.equal(parties.leave("Ada").ok, true);
    // One member left is not a party, so Bo is in none — which is why
    // `partyOf` answers a list rather than a party.
    assert.deepEqual(parties.partyOf("Bo"), []);
    now += 1;
    assert.deepEqual(parties.sweep(), []);
  });

  it("a friend book still adds, lists and watches", () => {
    const friends: FriendBookApi = new FriendBook();
    assert.equal(friends.add("Ada", "Bo"), "ok");
    assert.equal(friends.add("Ada", "Bo"), "exists");
    assert.equal(friends.add("Ada", "Ada"), "self");
    assert.deepEqual(friends.list("Ada"), ["Bo"]);
    // Watchers come back as keys, which is how the book indexes them.
    assert.deepEqual(friends.watchers("Bo"), ["ada"]);
    assert.equal(friends.remove("Ada", "Bo"), true);
    assert.deepEqual(friends.list("Ada"), []);
  });
});

describe("ES5u: a server with no social module", () => {
  it("has no guilds, and refuses with a reason rather than throwing", () => {
    assert.deepEqual(NO_GUILDS.create("Ada", "Any", "ANY"), { ok: false, reason: "guilds are not enabled here" });
    assert.deepEqual(NO_GUILDS.invite("Ada", "Bo"), { ok: false, reason: "guilds are not enabled here" });
    assert.equal(NO_GUILDS.tagOf("Ada"), "");
    assert.equal(NO_GUILDS.guildName("Ada"), null);
    assert.deepEqual(NO_GUILDS.guildOf("Ada"), []);
    assert.deepEqual(NO_GUILDS.members("Ada"), []);
    assert.equal(NO_GUILDS.motd("Ada"), "");
    assert.deepEqual(NO_GUILDS.logFor("Ada"), []);
    assert.equal(NO_GUILDS.pendingInvite("Ada"), null);
    // The ones that answer nothing still answer, so no caller needs a guard.
    NO_GUILDS.reload();
    NO_GUILDS.setOnline("Ada", true);
    NO_GUILDS.sweep();
    NO_GUILDS.setRules({ max: 1, inviteSeconds: 1, motdMax: 1, logKeep: 1 });
  });

  it("has no parties", () => {
    assert.deepEqual(NO_PARTIES.invite("Ada", "Bo"), { ok: false, reason: "parties are not enabled here" });
    assert.deepEqual(NO_PARTIES.partyOf("Ada"), []);
    assert.deepEqual(NO_PARTIES.sweep(), []);
    assert.equal(NO_PARTIES.pendingInvite("Ada"), null);
  });

  it("has no friend lists, and says so in the one word the reply understands", () => {
    // `FriendResult` is a string union the gateway switches on, so the
    // refusal is a case of its own rather than a reason string — "off", not
    // a pretend "full".
    assert.equal(NO_FRIENDS.add("Ada", "Bo"), "off");
    assert.equal(NO_FRIENDS.remove("Ada", "Bo"), false);
    assert.deepEqual(NO_FRIENDS.list("Ada"), []);
    assert.deepEqual(NO_FRIENDS.watchers("Ada"), []);
    assert.match(code(read("net/gateway.ts")), /res === "off"/, "the gateway should tell the player");
  });

  it("boots a gateway anyway, which is the keystone rule", () => {
    // ES8's `bare` template has to boot with no kit at all. A gateway built
    // with no social of any kind is that case, and it constructs.
    const gw = new Gateway({ port: 0 });
    assert.ok(gw.world, "a gateway with no social still has a world");
  });
});
