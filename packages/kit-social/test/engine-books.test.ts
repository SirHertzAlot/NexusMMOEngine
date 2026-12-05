/**
 * The engine's own books answer the engine's declarations (`ES5u`, `ES5v`).
 *
 * This is the half of `ES5u`'s proof that had to move here with the code.
 * `engine-core/test/net/social-books.test.ts` holds the other half — that
 * the gateway builds none of the three books and names none of the three
 * classes — and it can hold no more than that, because a source-text gate
 * alone passes happily on an interface nobody implements. Something has to
 * show that *something* implements `GuildBookApi`, `PartyBookApi` and
 * `FriendBookApi`, and after `ES5v` the only things that do live in this
 * package. The engine may not import a kit; a kit may import the engine.
 *
 * Two ways, because either alone is weak. `Conforms` fails the build if a
 * class drifts from its declaration; the three run-time cases fail if a
 * class satisfies its declaration and does nothing useful.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FriendBookApi, GuildBookApi, PartyBookApi } from "@mmo-engine/engine-core";
import { GuildBook } from "../src/guild.js";
import { PartyBook } from "../src/party.js";
import { FriendBook } from "../src/friends.js";

describe("ES5v: this kit's books answer the engine's declarations", () => {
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
