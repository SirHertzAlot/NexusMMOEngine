/**
 * The Scene / Game / Prefab segment and the stage it opens (roadmap EU6).
 *
 * The conversions and the refusals are the scene package's
 * (`prefab-stage.ts`, tested there over the round trip). What is worth
 * holding here is the editor's half:
 *
 *   - the segment draws the three and says which is active, and Game is
 *     never one of them, because picking it leaves this workspace;
 *   - Game asks the shell rather than navigating itself, and a request
 *     made before the shell is listening is not lost;
 *   - the stage names the prefab being edited and what saving it does,
 *     and says so before one is opened too.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import * as React from "react";
import { STAGE_ROOT, prefabAsScene, prefabFromStage, stageProblems, type PrefabDoc } from "@mmo-engine/scene";
import { StageModeBar, StagePlaceholder } from "../src/ui/stage-mode-bar.js";
import { isGoPlayPending, onGoPlayRequest, requestGoPlay } from "../src/ui/go-play.js";
import { prefabOf, prefabTableContent } from "../src/scene-prefab.js";

const camp: PrefabDoc = {
  version: 1,
  name: "bandit-camp",
  components: { Spawner: { creature: "bandit", respawnSeconds: 90 } },
  children: [{ id: "lookout", transform: { position: [6, 0, 2] } }],
};

const table = { prefabs: { "bandit-camp": { components: camp.components, children: camp.children }, "supply-crate": {} } };

const bar = (props: Partial<React.ComponentProps<typeof StageModeBar>> = {}): string =>
  renderToStaticMarkup(
    React.createElement(StageModeBar, {
      mode: "scene",
      prefabs: ["bandit-camp", "supply-crate"],
      prefab: null,
      dirty: false,
      onScene: () => {},
      onGame: () => {},
      onPrefabMode: () => {},
      onOpenPrefab: () => {},
      onNewPrefab: () => {},
      ...props,
    }),
  );

describe("the Scene / Game / Prefab segment", () => {
  it("draws all three", () => {
    const html = bar();
    for (const id of ["scene", "game", "prefab"]) assert.match(html, new RegExp(`data-testid="stage-mode-${id}"`));
  });

  it("marks the open document's mode, and never Game", () => {
    const scene = bar({ mode: "scene" });
    // aria-pressed is on exactly one segment, and it is Scene.
    assert.equal((scene.match(/aria-pressed="true"/g) ?? []).length, 1);
    assert.match(scene, /data-testid="stage-mode-scene"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*data-testid="stage-mode-scene"/);
    const stage = bar({ mode: "prefab", prefab: "bandit-camp" });
    assert.equal((stage.match(/aria-pressed="true"/g) ?? []).length, 1);
    assert.match(stage, /aria-pressed="true"[^>]*data-testid="stage-mode-prefab"|data-testid="stage-mode-prefab"[^>]*aria-pressed="true"/);
  });

  it("says what Game does, since it is the toolbar's Play and not a document", () => {
    assert.match(bar(), /the same as the toolbar/);
  });

  it("offers the prefabs only in prefab mode", () => {
    assert.ok(!bar({ mode: "scene" }).includes("Open prefab"), "the scene's bar does not offer a prefab to open");
    const stage = bar({ mode: "prefab" });
    assert.match(stage, /Open prefab/);
    assert.match(stage, /New prefab/);
    assert.match(stage, /bandit-camp/);
  });

  it("names the prefab on the stage, its unsaved state, and what a save reaches", () => {
    const html = bar({ mode: "prefab", prefab: "bandit-camp", dirty: true });
    assert.match(html, /editing prefab &quot;bandit-camp&quot; \*/);
    assert.match(html, /every scene that places it changes with it/);
  });

  it("says nothing about a stage before one is opened", () => {
    assert.ok(!bar({ mode: "prefab", prefab: null }).includes("stage-name"));
  });

  it("tells a project with no prefabs how to get one", () => {
    const html = renderToStaticMarkup(React.createElement(StagePlaceholder, { prefabs: [] }));
    assert.match(html, /New prefab starts an empty one/);
    assert.match(html, /Make prefab/);
  });

  it("tells a project with prefabs to open one", () => {
    const html = renderToStaticMarkup(React.createElement(StagePlaceholder, { prefabs: ["bandit-camp"] }));
    assert.match(html, /Open a prefab above to edit it on its own/);
  });
});

describe("Game asks the shell", () => {
  it("runs the shell's handler", () => {
    let went = 0;
    const off = onGoPlayRequest(() => void went++);
    requestGoPlay();
    assert.equal(went, 1);
    off();
  });

  it("waits for the shell rather than dropping the request", () => {
    requestGoPlay();
    assert.equal(isGoPlayPending(), true, "nothing is listening yet");
    let went = 0;
    const off = onGoPlayRequest(() => void went++);
    assert.equal(went, 1, "the waiting request runs as soon as the shell listens");
    assert.equal(isGoPlayPending(), false);
    off();
  });

  it("stops at the shell it was registered for", () => {
    let went = 0;
    const off = onGoPlayRequest(() => void went++);
    off();
    requestGoPlay();
    assert.equal(went, 0);
    // Leave the slot clean for whatever runs next.
    onGoPlayRequest(() => {})();
  });
});

describe("the stage, as the panel uses it", () => {
  it("opens the prefab the table holds, under the stage's own root", () => {
    const prefab = prefabOf(table, "bandit-camp");
    assert.ok(prefab);
    const doc = prefabAsScene(prefab);
    assert.equal(doc.nodes[0].id, STAGE_ROOT);
    assert.deepEqual(doc.nodes[0].children?.map((c) => c.id), ["lookout"]);
    assert.deepEqual(stageProblems(doc, "bandit-camp"), []);
  });

  it("saves back as one row of the table, leaving the other prefabs alone", () => {
    const doc = prefabAsScene(prefabOf(table, "bandit-camp")!);
    const content = prefabTableContent(table, prefabFromStage(doc, "bandit-camp"));
    assert.deepEqual(Object.keys(content.prefabs).sort(), ["bandit-camp", "supply-crate"]);
    // The row is the prefab without its version and name, as the table holds it.
    assert.deepEqual(content.prefabs["bandit-camp"], { components: camp.components, children: camp.children });
  });

  it("saves a stage opened from a new prefab as a new row", () => {
    const doc = prefabAsScene({ version: 1, name: "hay-bale", kind: "group" });
    const content = prefabTableContent(table, prefabFromStage(doc, "hay-bale"));
    assert.deepEqual(Object.keys(content.prefabs).sort(), ["bandit-camp", "hay-bale", "supply-crate"]);
    assert.deepEqual(content.prefabs["hay-bale"], { kind: "group" });
  });
});
