/**
 * Social limits from content/rules/social.json (EG9), this kit's side: a
 * party and a guild follow the numbers the rules file gives them.
 *
 * The chat and character halves stayed in `engine-core` at `ES5v`, with the
 * block list and the slot count. Both halves read the same `SocialSchema`,
 * which is the point: these books are swappable, and the rules file they
 * answer to is not this kit's to redefine.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SocialSchema } from "@mmo-engine/rules";
import { GUILD_MOTD_MAX } from "@mmo-engine/engine-core";
import { GUILD_INVITE_TTL_MS, GUILD_LOG_KEEP, GUILD_MAX, GuildBook } from "../src/guild.js";
import { INVITE_TTL_MS, OFFLINE_TTL_MS, PARTY_MAX, PartyBook } from "../src/party.js";

const social = (over: object = {}) => SocialSchema.parse(over);

describe("social rules (EG9), guilds and parties", () => {
  it("the schema's defaults are this kit's constants", () => {
    const d = social();
    assert.equal(d.party.max, PARTY_MAX);
    assert.equal(d.party.inviteSeconds * 1000, INVITE_TTL_MS);
    assert.equal(d.party.offlineMinutes * 60_000, OFFLINE_TTL_MS);
    assert.equal(d.guild.max, GUILD_MAX);
    assert.equal(d.guild.inviteSeconds * 1000, GUILD_INVITE_TTL_MS);
    assert.equal(d.guild.motdMax, GUILD_MOTD_MAX);
    assert.equal(d.guild.logKeep, GUILD_LOG_KEEP);
  });

  it("a party follows its size and timeouts", () => {
    let now = 0;
    const book = new PartyBook(() => now);
    book.setRules(social({ party: { max: 3, inviteSeconds: 10, offlineMinutes: 1 } }).party);
    for (const o of ["B", "C"]) {
      assert.ok(book.invite("A", o).ok);
      assert.ok(book.accept(o).ok);
    }
    assert.deepEqual(book.invite("A", "D"), { ok: false, reason: "party is full" });
    book.leave("C");
    assert.ok(book.invite("A", "D").ok);
    now += 10_000;
    assert.equal(book.accept("D").ok, false, "the invite lapsed after 10 s");
    book.setOnline("B", false);
    now += 60_000;
    book.sweep();
    assert.deepEqual(book.partyOf("A"), [], "B left after a minute offline, and a party of one disbands");
  });

  it("a guild follows its size, invite timeout, message length and log length", () => {
    let now = 0;
    const book = new GuildBook(() => now);
    book.setRules(social({ guild: { max: 2, inviteSeconds: 5, motdMax: 10, logKeep: 2 } }).guild);
    assert.ok(book.create("Ann", "Wardens", "WRD").ok);
    assert.ok(book.invite("Ann", "Bob").ok);
    now += 5_000;
    assert.equal(book.accept("Bob").ok, false, "the invite lapsed after 5 s");
    assert.ok(book.invite("Ann", "Bob").ok);
    assert.ok(book.accept("Bob").ok);
    assert.deepEqual(book.invite("Ann", "Cid"), { ok: false, reason: "guild is full" });
    assert.ok(book.setMotd("Ann", "Raid at dusk, bring torches").ok);
    assert.equal(book.motd("Ann"), "Raid at du");
    assert.equal(book.logFor("Ann").length, 2);
  });
});
