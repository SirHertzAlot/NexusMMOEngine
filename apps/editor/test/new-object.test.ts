/**
 * What the Create button writes (slice EP3).
 *
 * The owner asked for a button that "lets you just make a game object
 * and define it's core properties via entities to further incorporate it
 * into the game engine as a whole". The incorporation is the part worth
 * testing: a node the engine can spawn, with components at the defaults
 * the engine's own registry states, written into the document the scene
 * route saves. A form that collected properties and wrote a node the
 * validator refuses would look finished and ship nothing.
 *
 * So every case here checks the draft against the real registry and the
 * real document operations, never a copy of either.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { COMPONENTS, addNode, emptyScene, findNode, validateScene } from "@mmo-engine/scene";
import {
  EMPTY_DRAFT,
  componentChoices,
  createdLine,
  draftProblems,
  freeNodeId,
  kindChoices,
  nodeFromDraft,
  slugify,
  type NewObjectDraft,
} from "../src/ui/new-object.js";

const draft = (over: Partial<NewObjectDraft> = {}): NewObjectDraft => ({ ...EMPTY_DRAFT, name: "Arena Brazier", ...over });

describe("the create draft", () => {
  it("refuses an unnamed object, and says so in words a person can act on", () => {
    assert.deepEqual(draftProblems(EMPTY_DRAFT), ["Give the object a name."]);
  });

  it("refuses a name with nothing to build an id from", () => {
    assert.deepEqual(draftProblems(draft({ name: "***" })), ["The name needs a letter or a number in it."]);
  });

  it("accepts a plain named object", () => {
    assert.deepEqual(draftProblems(draft()), []);
  });

  it("refuses a node kind the document does not allow", () => {
    assert.deepEqual(draftProblems(draft({ kind: "sprite" })), ['"sprite" is not a node kind.']);
  });

  it("holds a prefab node to naming its prefab, and only a prefab node to it", () => {
    assert.deepEqual(draftProblems(draft({ kind: "prefab" })), ["A prefab node needs a prefab to instance."]);
    assert.deepEqual(draftProblems(draft({ kind: "prefab", prefab: "camps/goblin" })), []);
    assert.deepEqual(draftProblems(draft({ prefab: "camps/goblin" })), ["Only a prefab node instances a prefab."]);
  });

  it("refuses a component no module has registered", () => {
    assert.deepEqual(draftProblems(draft({ components: ["Teleporter"] })), ['No component is registered as "Teleporter".']);
  });

  it("offers every registered component, with the registry's own label", () => {
    const choices = componentChoices();
    assert.equal(choices.length, Object.keys(COMPONENTS).length);
    const light = choices.find((c) => c.name === "Light");
    assert.equal(light?.label, COMPONENTS.Light?.label);
  });

  it("offers the document's own node kinds", () => {
    assert.deepEqual([...kindChoices()], ["group", "spawn-point", "prefab"]);
  });
});

describe("the id a draft takes", () => {
  it("is an ascii slug of the name", () => {
    assert.equal(slugify("Arena Brazier"), "arena-brazier");
    assert.equal(slugify("  Spire of Æther  "), "spire-of-ther");
    assert.equal(slugify("!!!"), "");
  });

  it("steps aside rather than colliding with a node that exists", () => {
    const doc = addNode(emptyScene("arena", "arena"), null, { id: "torch", kind: "group" });
    assert.equal(freeNodeId(doc, "Torch"), "torch-2");
    const two = addNode(doc, null, { id: "torch-2", kind: "group" });
    assert.equal(freeNodeId(two, "Torch"), "torch-3");
  });

  it("falls back to a usable id when the name slugs to nothing", () => {
    assert.equal(freeNodeId(emptyScene("arena", "arena"), ""), "object");
  });
});

describe("the node a draft writes", () => {
  it("carries the name, the kind and the position it was given", () => {
    const node = nodeFromDraft(emptyScene("arena", "arena"), draft({ position: [1, 2, 3] }));
    assert.equal(node.id, "arena-brazier");
    assert.equal(node.name, "Arena Brazier");
    assert.equal(node.kind, "group");
    assert.deepEqual(node.transform?.position, [1, 2, 3]);
  });

  it("adds each component at the registry's defaults, not an empty bag", () => {
    const node = nodeFromDraft(emptyScene("arena", "arena"), draft({ components: ["Light"] }));
    assert.deepEqual(node.components?.Light, COMPONENTS.Light?.defaults());
  });

  it("writes no components key at all when none were chosen", () => {
    const node = nodeFromDraft(emptyScene("arena", "arena"), draft());
    assert.equal(node.components, undefined);
  });

  it("instances the prefab a prefab node names", () => {
    const node = nodeFromDraft(emptyScene("arena", "arena"), draft({ kind: "prefab", prefab: "camps/goblin" }));
    assert.equal(node.prefab, "camps/goblin");
    assert.equal(node.kind, "prefab");
  });

  it("lands in the document as a node the validator accepts", () => {
    // The point of the slice: what the button makes is a game object the
    // engine spawns, not a draft the document refuses.
    const doc = addNode(emptyScene("arena", "arena"), null, nodeFromDraft(emptyScene("arena", "arena"), draft({ components: ["Light", "Collider"] })));
    assert.deepEqual(validateScene(doc), []);
    assert.equal(findNode(doc, "arena-brazier")?.name, "Arena Brazier");
  });

  it("says what it made, components and all", () => {
    const node = nodeFromDraft(emptyScene("arena", "arena"), draft({ components: ["Light"] }));
    assert.equal(createdLine(node), "Arena Brazier created — kind group — Light");
    const bare = nodeFromDraft(emptyScene("arena", "arena"), draft());
    assert.match(createdLine(bare), /no components/);
  });
});
