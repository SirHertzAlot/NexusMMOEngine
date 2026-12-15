/**
 * The bottom dock's regrouping (docs/EDITOR-UI-2026.md §2.6, slice EU5;
 * trimmed to one design language in EU16).
 *
 * The styling reference folds eight dock tabs into four. What these
 * assertions protect is that the fold loses nothing: every stream the
 * old tabs carried is still reachable, the validator tab the reference
 * does not have is still there, and a layout saved before the fold
 * opens something real instead of an empty pane.
 *
 * Until EU16 these cases ran twice, once per theme. There is one design
 * language now, so what is left to protect is the fold itself and the
 * layouts that predate it.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dockTabs, resolveTab } from "../src/ui/dock-tabs.js";

const ids = (problems = 0): string[] => dockTabs({ problems }).map((t) => t.id);
const tabs = (problems = 0) => dockTabs({ problems });

describe("which tabs the dock shows", () => {
  it("has the reference's grouping", () => {
    assert.deepEqual(ids(), ["console", "problems", "changes", "integrations"]);
  });

  it("folds Output and Bakes into the console rather than dropping them", () => {
    // Both streams are in ui/console-log.ts, so the fold loses no output.
    assert.ok(!ids().includes("output"));
    assert.ok(!ids().includes("bakes"));
    assert.equal(resolveTab(tabs(), "output"), "console");
    assert.equal(resolveTab(tabs(), "bakes"), "console");
  });

  it("keeps Problems, which the reference does not have and we do", () => {
    assert.ok(ids().includes("problems"));
  });

  it("draws no Code tab: the handoff lives where the locations are (EU9)", () => {
    assert.ok(!ids().includes("code"));
  });

  it("counts problems on the label, and says nothing when there are none", () => {
    const label = (n: number) => dockTabs({ problems: n }).find((t) => t.id === "problems")?.label;
    assert.equal(label(0), "Problems");
    assert.equal(label(3), "Problems · 3");
  });
});

describe("a layout saved before the fold", () => {
  it("keeps the tab when it still exists", () => {
    assert.equal(resolveTab(tabs(), "problems"), "problems");
    assert.equal(resolveTab(tabs(), "integrations"), "integrations");
  });

  it("falls back to the first tab for an id from nowhere", () => {
    assert.equal(resolveTab(tabs(), "nonsense"), "console");
  });

  it("never answers with a tab the dock is not showing", () => {
    const shown = tabs();
    for (const id of ["output", "bakes", "console", "changes", "integrations", "problems", "nonsense"]) {
      assert.ok(shown.some((t) => t.id === resolveTab(shown, id)), id);
    }
  });
});
