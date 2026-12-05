/** Social limits from content/rules/social.json (EG9), engine side: chat and character slots follow the rules, defaults unchanged. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SocialSchema } from "@mmo-engine/rules";
import { BLOCK_LIMIT, BlockList, CHAT_COOLDOWN_MS, SAY_RANGE_M } from "../src/chat.js";
import { DEFAULT_MAX_CHARACTERS } from "../src/characters/index.js";

const social = (over: object = {}) => SocialSchema.parse(over);

/**
 * The guild and party halves of this file are `kit-social/test/social-rules.test.ts`
 * since `ES5v`: the constants they check against left with the books. The
 * schema is still one file and still the engine's, so both halves read the
 * same `SocialSchema` — a game that forks the kit keeps its guild numbers
 * answerable to the same rules file.
 */
describe("social rules (EG9)", () => {
  it("the schema's defaults are the old constants", () => {
    const d = social();
    assert.equal(d.chat.sayRangeM, SAY_RANGE_M);
    assert.equal(d.chat.blockLimit, BLOCK_LIMIT);
    for (const [k, ms] of Object.entries(CHAT_COOLDOWN_MS)) assert.equal(d.chat.cooldownSeconds[k as keyof typeof CHAT_COOLDOWN_MS] * 1000, ms, k);
    assert.equal(d.characters.slots, DEFAULT_MAX_CHARACTERS);
  });

  it("refuses a chat line longer than the client can send", () => {
    assert.equal(SocialSchema.safeParse({ chat: { textMax: 501 } }).success, false);
    assert.equal(SocialSchema.safeParse({ party: { max: 1 } }).success, false);
  });

  it("the block list stops at its limit", () => {
    const blocks = new BlockList();
    blocks.limit = 1;
    assert.ok(blocks.add("ann", "bob"));
    assert.equal(blocks.add("ann", "cid"), false);
  });
});
