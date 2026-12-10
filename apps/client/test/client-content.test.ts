/**
 * What the dev server serves at /content/* (apps/client/vite-content.ts).
 *
 * This is a list, and a list is a thing a URL can fall off. `EB7` added
 * `content/character-creation.json` and the client fetched it; the plugin
 * served folders only, so the request 404'd and `fetchCreationRules`
 * quietly returned the engine's defaults — a character screen offering
 * what the game's own file had removed, and what the server then refused
 * with a 4005. Nothing failed, which is why it was not noticed: the
 * client's own tests inject a fetcher, so the URL never meets the rule.
 *
 * So the rule and the URLs the client reads are held against each other
 * here, and the refusals that keep the rest of content/ private are
 * pinned with them.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { servesContent, SERVED_CONTENT, SERVED_CONTENT_FILES } from "../vite-content.js";
import { CREATION_RULES_URL } from "../src/creation-rules.js";

/** Every /content/ URL the client fetches at run time. */
const CLIENT_URLS = [
  CREATION_RULES_URL,
  "/content/ui/hud.json",
  "/content/animation/clips.json",
  "/content/combat/abilities.json",
];

const rel = (url: string): string => url.slice("/content/".length);

describe("the dev content route", () => {
  it("serves every URL the client reads", () => {
    for (const url of CLIENT_URLS) {
      assert.ok(url.startsWith("/content/"), `${url} is not a /content/ URL`);
      assert.equal(servesContent(rel(url)), true, `${url} would 404, and the client would use its fallback instead`);
    }
  });

  it("keeps the rest of content/ private", () => {
    for (const path of [
      "quests/daily.json", // a game's quests
      "rules/creatures.json", // the rules the server validates against
      "dungeons/pool.json",
      "prefabs/goblin-camp.prefab.json",
    ]) {
      assert.equal(servesContent(path), false, `${path} must not be served`);
    }
  });

  it("serves .json only, and nothing outside content/", () => {
    assert.equal(servesContent("ui/hud.png"), false);
    assert.equal(servesContent("ui/notes.md"), false);
    assert.equal(servesContent("../package.json"), false);
    assert.equal(servesContent("../../assets/catalog.json"), false, "the licensed art is never served here");
  });

  it("serves a top-level file only when it is named", () => {
    // A file at the top of content/ belongs to no folder, so the folder
    // list cannot cover it and the file list has to.
    for (const name of SERVED_CONTENT_FILES) assert.equal(servesContent(name), true, name);
    assert.equal(servesContent("modules.json"), false, "the module set is not the client's business");
    assert.equal(servesContent("scale.json"), false);
  });

  it("serves a folder only when it is named", () => {
    for (const dir of SERVED_CONTENT) assert.equal(servesContent(`${dir}/any.json`), true, dir);
  });
});
