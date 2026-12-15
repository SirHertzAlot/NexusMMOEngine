/**
 * The mode tabs over the 17 workspaces (EU13).
 *
 * The point of these cases is not that the grouping is correct — that
 * is a judgement, and the owner's. It is that the grouping stays
 * TOTAL: every workspace reachable, each from exactly one tab. A
 * workspace that falls out of the list is a workspace nothing in the
 * chrome can reach, and nothing else in the editor would notice.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  WORKSPACE_GROUPS,
  groupOf,
  groupingProblems,
  landingOf,
} from "../src/ui/workspace-groups.js";

/**
 * The shell's workspaces, in its own order. Kept here rather than
 * imported because `ui/App.tsx` pulls the whole editor in with it; the
 * case below fails loudly the day the two disagree, which is the point.
 */
const WORKSPACES = [
  "design", "world", "scene", "scenes", "flow", "characters", "gameplay",
  "dungeons", "liveops", "network", "debug", "changes", "database", "story",
  "artaudio", "release", "modules",
] as const;

describe("workspace groups (EU13)", () => {
  it("covers every workspace exactly once", () => {
    assert.deepEqual(groupingProblems([...WORKSPACES]), []);
  });

  it("names a workspace that nothing would reach", () => {
    const problems = groupingProblems([...WORKSPACES, "telemetry"]);
    assert.equal(problems.length, 1);
    assert.match(problems[0]!, /telemetry is in no group/);
  });

  it("names a workspace that was grouped and then deleted", () => {
    const problems = groupingProblems(WORKSPACES.filter((w) => w !== "story"));
    assert.equal(problems.length, 1);
    assert.match(problems[0]!, /story is grouped but is not a workspace/);
  });

  it("is fewer tabs than it replaces, which is the whole point", () => {
    assert.ok(
      WORKSPACE_GROUPS.length < WORKSPACES.length / 3,
      `${WORKSPACE_GROUPS.length} tabs for ${WORKSPACES.length} workspaces is not a simplification`,
    );
  });

  it("puts no more than six workspaces behind one tab", () => {
    for (const g of WORKSPACE_GROUPS) {
      assert.ok(g.workspaces.length <= 6, `${g.id} holds ${g.workspaces.length}`);
    }
  });

  it("finds the group a workspace is in", () => {
    assert.equal(groupOf("scenes")?.id, "build");
    assert.equal(groupOf("database")?.id, "content");
    assert.equal(groupOf("nothing-like-this"), null);
  });

  it("lands a tab on its first workspace, and nowhere else", () => {
    for (const g of WORKSPACE_GROUPS) {
      assert.equal(landingOf(g.id), g.workspaces[0]);
    }
    assert.equal(landingOf("not-a-group"), null);
  });

  it("gives every group a hint in the person's terms, not the code's", () => {
    for (const g of WORKSPACE_GROUPS) {
      assert.ok(g.hint.length > 20, `${g.id} has no real hint`);
      assert.ok(!/workspace|panel|component|module id/i.test(g.hint), `${g.id}'s hint talks about the code`);
    }
  });
});
