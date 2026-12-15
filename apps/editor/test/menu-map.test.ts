/**
 * Nothing was dropped when the menu bar went (EU15).
 *
 * The owner asked for the old editor's UI to be removed, not hidden, and
 * the risk in that is the quiet loss: an item that was the only way to
 * reach something disappears with the menu that held it and nobody can
 * say what used to be there. So this suite holds `MENU_MAP` against the
 * list of what the five menus actually carried, in both directions.
 *
 * The list below is that inventory, taken from `App.tsx` before the
 * menus were deleted. It is written out here rather than imported
 * because importing `App.tsx` pulls the whole editor into a unit test —
 * the same reason `widget-catalogue.test.ts` reads the modules' source
 * rather than loading them.
 */

import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { HOMES, MENU_MAP, mappingProblems, paletteItems } from "../src/ui/menu-map.js";

/** Every item the File / Edit / View / Window / Help menus had. */
const WAS_IN_THE_MENUS = [
  "new-scene", "open-scene", "save", "save-all", "revert", "import", "export",
  "undo", "redo", "cut", "copy", "paste", "duplicate", "delete", "select-all",
  "dock-left", "dock-right", "dock-bottom", "zoom-in", "zoom-out", "reset-viewport", "screenshot", "fullscreen",
  "workspace", "pop-out", "reset-layout",
  "shortcuts", "about",
];

describe("the old menu bar's items (EU15)", () => {
  it("every one of them has somewhere to be, and nothing is mapped that never existed", () => {
    assert.deepEqual(mappingProblems(WAS_IN_THE_MENUS), []);
  });

  it("names an item that was dropped rather than letting it go quietly", () => {
    const problems = mappingProblems([...WAS_IN_THE_MENUS, "bake-terrain"]);
    assert.deepEqual(problems, ["bake-terrain was in the menus and is in no place now"]);
  });

  it("names a mapping for something the menus never had", () => {
    const problems = mappingProblems(WAS_IN_THE_MENUS.filter((id) => id !== "about"));
    assert.deepEqual(problems, ["about is mapped but was never in the menus"]);
  });

  it("sends every item somewhere that exists in the editor", () => {
    for (const item of MENU_MAP) {
      assert.ok(item.home in HOMES, `${item.id} lands nowhere real`);
    }
  });

  it("says where in a person's words, not a file name", () => {
    for (const item of MENU_MAP) {
      assert.ok(item.where.trim().length > 10, `${item.id} says too little about where it went`);
      assert.ok(!/\.tsx?\b/.test(item.where), `${item.id} answers with a file: ${item.where}`);
    }
  });

  it("covers all five menus", () => {
    assert.deepEqual(
      [...new Set(MENU_MAP.map((m) => m.menu))].sort(),
      ["Edit", "File", "Help", "View", "Window"],
    );
  });

  it("keeps every shortcut the menus advertised", () => {
    // A hint that lies is worse than no hint: these keys were printed
    // beside the items, so they have to survive the menu.
    const keys = new Map(MENU_MAP.filter((m) => m.keys).map((m) => [m.id, m.keys]));
    for (const [id, key] of [
      ["save", "Ctrl S"], ["undo", "Ctrl Z"], ["redo", "Ctrl Y"],
      ["cut", "Ctrl X"], ["copy", "Ctrl C"], ["paste", "Ctrl V"],
      ["duplicate", "Ctrl D"], ["delete", "Del"], ["select-all", "Ctrl A"],
      ["zoom-in", "Ctrl +"], ["zoom-out", "Ctrl -"], ["reset-viewport", "Ctrl 0"],
      ["fullscreen", "F11"], ["shortcuts", "?"],
    ] as Array<[string, string]>) {
      assert.equal(keys.get(id), key, `${id} lost its shortcut`);
    }
  });

  it("does not put everything in the palette, which would be a list, not a port", () => {
    // The point of the mockups' chrome is that the common things are on
    // screen. If every item ended up behind Ctrl K, nothing was ported.
    const inPalette = paletteItems().length;
    assert.ok(inPalette < MENU_MAP.length / 2, `${inPalette} of ${MENU_MAP.length} items went to the palette`);
    assert.ok(
      MENU_MAP.some((m) => m.home === "toolbar") &&
        MENU_MAP.some((m) => m.home === "modes") &&
        MENU_MAP.some((m) => m.home === "viewport"),
      "the chrome itself took none of them",
    );
  });

  it("gives save, undo and redo to the toolbar, where they are one press away", () => {
    for (const id of ["save", "undo", "redo"]) {
      assert.equal(MENU_MAP.find((m) => m.id === id)?.home, "toolbar", id);
    }
  });

  it("sends the seventeen Workspace: items to the mode tabs", () => {
    assert.equal(MENU_MAP.find((m) => m.id === "workspace")?.home, "modes");
  });
});
