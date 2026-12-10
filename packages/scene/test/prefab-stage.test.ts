/**
 * Editing a prefab on its own: the stage (roadmap EU6).
 *
 * The test that matters is the round trip. A prefab opened as a scene
 * and saved back with nothing touched must come back deep-equal — a
 * prefab cannot lose a field by being looked at — and the realistic
 * version of that is a prefab with every field a prefab can have,
 * including a nested prefab among its children.
 *
 * After that, the refusals, each of which is something a scene node can
 * carry that a prefab cannot, and so would otherwise be dropped without
 * the author seeing it happen.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  STAGE_KIND,
  STAGE_ROOT,
  addComponent,
  addNode,
  emptyPrefab,
  expandPrefabs,
  moveNode,
  prefabAsScene,
  prefabFromStage,
  setComponentField,
  setTransform,
  stageProblems,
  validateScene,
  type PrefabDoc,
  type SceneDoc,
} from "../src/index.js";

/** A camp with every field a prefab can carry, including a nested prefab. */
const camp = (): PrefabDoc => ({
  version: 1,
  name: "bandit-camp",
  kind: "group",
  components: { Spawner: { creature: "bandit", respawnSeconds: 90 } },
  children: [
    { id: "lookout", kind: "spawn-point", transform: { position: [6, 0, 2], rotation: [0, 90, 0] }, components: { Spawner: { creature: "bandit" } } },
    { id: "fire", kind: "group", transform: { position: [0, 0, 3] }, children: [{ id: "log", kind: "group", transform: { position: [0.5, 0, 0] } }] },
    { id: "cache", kind: "prefab", prefab: "supply-crate", transform: { position: [-4, 0, 1] } },
  ],
});

describe("a prefab opens as a scene and comes back unchanged", () => {
  it("round trips every field, nested prefab included", () => {
    const p = camp();
    assert.deepEqual(prefabFromStage(prefabAsScene(p), p.name), p);
  });

  it("round trips a prefab that carries nothing but a name", () => {
    const bare: PrefabDoc = { version: 1, name: "marker" };
    assert.deepEqual(prefabFromStage(prefabAsScene(bare), bare.name), bare);
  });

  it("round trips a new, empty prefab", () => {
    const fresh = emptyPrefab("hay-bale");
    assert.deepEqual(prefabFromStage(prefabAsScene(fresh), fresh.name), fresh);
  });

  it("is a real scene document, so every other panel can read it", () => {
    const stage = prefabAsScene(camp());
    assert.deepEqual(validateScene(stage), []);
    assert.equal(stage.kind, STAGE_KIND);
    assert.equal(stage.nodes.length, 1);
    assert.equal(stage.nodes[0].id, STAGE_ROOT);
    // The root is named, because the outliner shows names, not ids.
    assert.equal(stage.nodes[0].name, "bandit-camp");
  });

  it("the stage's children are the prefab's, placed where the prefab puts them", () => {
    const stage = prefabAsScene(camp());
    assert.deepEqual(stage.nodes[0].children?.map((c) => c.id), ["lookout", "fire", "cache"]);
    assert.deepEqual(stage.nodes[0].children?.[0].transform?.position, [6, 0, 2]);
  });

  it("saves under a new name, which is how a prefab is copied", () => {
    const saved = prefabFromStage(prefabAsScene(camp()), "bandit-camp-large");
    assert.equal(saved.name, "bandit-camp-large");
    assert.deepEqual(saved.children?.map((c) => c.id), ["lookout", "fire", "cache"]);
  });
});

describe("the ordinary scene operations edit it", () => {
  it("a moved child moves in the prefab", () => {
    const stage = setTransform(prefabAsScene(camp()), "lookout", { position: [9, 0, 2] });
    const saved = prefabFromStage(stage, "bandit-camp");
    assert.deepEqual(saved.children?.find((c) => c.id === "lookout")?.transform?.position, [9, 0, 2]);
    assert.deepEqual(stageProblems(stage, "bandit-camp"), []);
  });

  it("a component added to the root is the prefab's own, which every instance gets", () => {
    const stage = setComponentField(addComponent(prefabAsScene(camp()), STAGE_ROOT, "QuestGiver"), STAGE_ROOT, "QuestGiver", "quest", "clear-the-camp");
    const saved = prefabFromStage(stage, "bandit-camp");
    assert.deepEqual(saved.components?.QuestGiver, { quest: "clear-the-camp" });
    // The bundle it already had is still there.
    assert.equal(saved.components?.Spawner.creature, "bandit");
    assert.deepEqual(stageProblems(stage, "bandit-camp"), []);
  });

  it("a node added inside the root becomes a child of the prefab", () => {
    const stage = addNode(prefabAsScene(camp()), STAGE_ROOT, { id: "banner", kind: "group", transform: { position: [1, 0, 0] } });
    const saved = prefabFromStage(stage, "bandit-camp");
    assert.deepEqual(saved.children?.map((c) => c.id), ["lookout", "fire", "cache", "banner"]);
    assert.deepEqual(stageProblems(stage, "bandit-camp"), []);
  });

  it("what the stage saves is what a scene placing it expands to", () => {
    const stage = setTransform(prefabAsScene(camp()), "lookout", { position: [9, 0, 2] });
    const saved = prefabFromStage(stage, "bandit-camp");
    const scene: SceneDoc = { version: 1, name: "world", kind: "world", nodes: [{ id: "camp-1", kind: "prefab", prefab: "bandit-camp", transform: { position: [100, 0, 0] } }] };
    const { doc, used, problems } = expandPrefabs(scene, { "bandit-camp": saved });
    assert.deepEqual(problems, []);
    assert.deepEqual(used, ["bandit-camp"]);
    // The moved lookout arrives at the instance, under the instance's own id.
    const lookout = doc.nodes[0].children?.find((c) => c.id === "camp-1.lookout");
    assert.deepEqual(lookout?.transform?.position, [9, 0, 2]);
  });
});

describe("what a scene node can carry and a prefab cannot is refused, not dropped", () => {
  const problems = (doc: SceneDoc, name = "bandit-camp"): string[] => stageProblems(doc, name).map((i) => `${i.path}: ${i.message}`);

  it("accepts the prefab it opened with", () => {
    assert.deepEqual(stageProblems(prefabAsScene(camp()), "bandit-camp"), []);
  });

  it("refuses a moved root, because a prefab has no transform of its own", () => {
    const moved = setTransform(prefabAsScene(camp()), STAGE_ROOT, { position: [0, 4, 0] });
    const found = problems(moved);
    assert.equal(found.length, 1);
    assert.match(found[0], /^nodes\[0\]\.transform: a prefab has no transform of its own/);
    assert.match(found[0], /move its children instead/);
  });

  it("refuses a second root, and names the drag that fixes it", () => {
    const beside = addNode(prefabAsScene(camp()), null, { id: "stray", kind: "group" });
    const found = problems(beside);
    assert.equal(found.length, 1);
    assert.match(found[0], /a prefab has one root, and the stage has 2: drag "stray" inside "prefab"/);
  });

  it("takes the second root back once it is dragged inside", () => {
    const beside = addNode(prefabAsScene(camp()), null, { id: "stray", kind: "group" });
    const inside = moveNode(beside, "stray", STAGE_ROOT);
    assert.deepEqual(stageProblems(inside, "bandit-camp"), []);
    assert.deepEqual(prefabFromStage(inside, "bandit-camp").children?.map((c) => c.id), ["lookout", "fire", "cache", "stray"]);
  });

  it("names every stray root when there are several", () => {
    let doc = prefabAsScene(camp());
    doc = addNode(doc, null, { id: "stray-a", kind: "group" });
    doc = addNode(doc, null, { id: "stray-b", kind: "group" });
    const found = problems(doc);
    assert.equal(found.length, 1);
    assert.match(found[0], /the stage has 3: drag "stray-a", "stray-b" inside "prefab" to make them part/);
  });

  it("refuses a root that places another prefab", () => {
    const stage = prefabAsScene(camp());
    const aliased: SceneDoc = { ...stage, nodes: [{ ...stage.nodes[0], prefab: "supply-crate" }] };
    const found = problems(aliased);
    assert.equal(found.length, 1);
    assert.match(found[0], /^nodes\[0\]\.prefab: the root cannot place another prefab \("supply-crate"\)/);
  });

  it("refuses a child that places the prefab being edited", () => {
    const stage = addNode(prefabAsScene(camp()), STAGE_ROOT, { id: "inner", kind: "prefab", prefab: "bandit-camp" });
    const found = problems(stage);
    assert.equal(found.length, 1);
    assert.match(found[0], /"inner" places "bandit-camp", the prefab being edited: a prefab cannot place itself/);
  });

  it("catches the same self-reference written as a path, and however deep it sits", () => {
    const stage = addNode(prefabAsScene(camp()), "fire", { id: "inner", kind: "prefab", prefab: "camps/bandit-camp" });
    assert.match(problems(stage)[0], /"inner" places "bandit-camp"/);
  });

  it("lets a child place a different prefab, which is what nesting is", () => {
    assert.deepEqual(stageProblems(prefabAsScene(camp()), "bandit-camp"), []);
  });

  it("refuses a name a prefab file cannot have", () => {
    const found = problems(prefabAsScene(camp()), "Bandit Camp");
    assert.equal(found.length, 1);
    assert.match(found[0], /^nodes\[0\]\.name: must be lowercase letters, digits and dashes/);
  });

  it("passes the host's own validator's findings on, by path", () => {
    const stage = prefabAsScene(camp());
    const broken: SceneDoc = { ...stage, nodes: [{ ...stage.nodes[0], components: { Spawner: { creature: 7 } } as never }] };
    const found = problems(broken);
    assert.equal(found.length, 1);
    assert.match(found[0], /^nodes\[0\]\.components\.Spawner\.creature: /);
  });

  it("refuses an empty stage rather than writing a prefab with no root", () => {
    const found = problems({ version: 1, name: "bandit-camp", kind: STAGE_KIND, nodes: [] });
    assert.deepEqual(found, ["nodes: the stage is empty: a prefab needs its root node"]);
  });
});
