/**
 * Where every item of the old menu bar went (slice EU15).
 *
 * The mockups have no `File / Edit / View / Window / Help` bar, and the
 * owner asked for the old editor's UI to be removed rather than left
 * beside the new one. The risk in that is not the deletion — it is the
 * quiet loss: thirty-odd items, most of them the only way to reach
 * something, disappearing one commit at a time with nobody able to say
 * what used to be there.
 *
 * So the mapping is the deliverable and this file is it: one row per
 * item, naming where it lives now, in the words a person would use.
 * `mappingProblems` compares the map against the menus it replaces and
 * names anything on one side and not the other, which is what the test
 * asserts. **A deletion that cannot list what it removed is not a port,
 * it is a loss**, and this is how that is kept honest.
 *
 * It is data, not behaviour: nothing here runs a command. The homes it
 * names are real places in the new chrome, and `HOMES` says what each
 * one is so a row cannot invent one.
 */

/** The places in the new chrome an old menu item can live. */
export const HOMES = {
  transport: "the transport (EU14)",
  modes: "the mode tabs (EU13)",
  toolbar: "the toolbar's own buttons",
  palette: "the command palette, Ctrl K",
  layout: "the layout menu, on the right of the toolbar",
  viewport: "the viewport's own controls",
  dock: "a dock tab",
  modal: "a dialog",
  keys: "a keyboard shortcut, and nothing else — it acts on what has focus",
} as const;

export type Home = keyof typeof HOMES;

export interface MenuItem {
  /** Which old menu it was under. */
  menu: "File" | "Edit" | "View" | "Window" | "Help";
  /** Stable id, and what the test matches on. */
  id: string;
  /** How the old menu spelled it, without the parts that varied. */
  label: string;
  home: Home;
  /** The exact place, in a person's words. Shown in the palette's help. */
  where: string;
  /** The shortcut, where the item has one. It keeps working. */
  keys?: string;
}

export const MENU_MAP: readonly MenuItem[] = [
  // ---------------------------------------------------------------- File
  { menu: "File", id: "new-scene", label: "New Scene…", home: "palette", where: "“New scene” in the palette, or the Scenes workspace's own + button" },
  { menu: "File", id: "open-scene", label: "Open Scene…", home: "palette", where: "“Open scene” in the palette, which goes to the Scenes workspace" },
  { menu: "File", id: "save", label: "Save", home: "toolbar", where: "the save button on the toolbar, left of undo", keys: "Ctrl S" },
  { menu: "File", id: "save-all", label: "Save All", home: "palette", where: "“Save all” in the palette" },
  { menu: "File", id: "revert", label: "Revert", home: "palette", where: "“Revert” in the palette" },
  { menu: "File", id: "import", label: "Import…", home: "palette", where: "“Import” in the palette" },
  { menu: "File", id: "export", label: "Export…", home: "palette", where: "“Export” in the palette" },

  // ---------------------------------------------------------------- Edit
  { menu: "Edit", id: "undo", label: "Undo", home: "toolbar", where: "the undo button on the toolbar", keys: "Ctrl Z" },
  { menu: "Edit", id: "redo", label: "Redo", home: "toolbar", where: "the redo button on the toolbar", keys: "Ctrl Y" },
  { menu: "Edit", id: "cut", label: "Cut", home: "keys", where: "Ctrl X on the panel that holds the selection", keys: "Ctrl X" },
  { menu: "Edit", id: "copy", label: "Copy", home: "keys", where: "Ctrl C on the panel that holds the selection", keys: "Ctrl C" },
  { menu: "Edit", id: "paste", label: "Paste", home: "keys", where: "Ctrl V on the panel that holds the selection", keys: "Ctrl V" },
  { menu: "Edit", id: "duplicate", label: "Duplicate", home: "palette", where: "“Duplicate” in the palette, or Ctrl D", keys: "Ctrl D" },
  { menu: "Edit", id: "delete", label: "Delete", home: "keys", where: "Del on the panel that holds the selection", keys: "Del" },
  { menu: "Edit", id: "select-all", label: "Select All", home: "keys", where: "Ctrl A on the panel that holds the selection", keys: "Ctrl A" },

  // ---------------------------------------------------------------- View
  { menu: "View", id: "dock-left", label: "Left dock", home: "palette", where: "“Show/hide the left dock” in the palette; the dock's own tabs toggle it too" },
  { menu: "View", id: "dock-right", label: "Right dock", home: "palette", where: "“Show/hide the right dock” in the palette" },
  { menu: "View", id: "dock-bottom", label: "Bottom dock", home: "palette", where: "“Show/hide the bottom dock” in the palette" },
  { menu: "View", id: "zoom-in", label: "Zoom In", home: "viewport", where: "the viewport's own zoom, and Ctrl +", keys: "Ctrl +" },
  { menu: "View", id: "zoom-out", label: "Zoom Out", home: "viewport", where: "the viewport's own zoom, and Ctrl -", keys: "Ctrl -" },
  { menu: "View", id: "reset-viewport", label: "Reset Viewport", home: "viewport", where: "the viewport's own reset, and Ctrl 0", keys: "Ctrl 0" },
  { menu: "View", id: "screenshot", label: "Screenshot Viewport", home: "palette", where: "“Screenshot the viewport” in the palette" },
  { menu: "View", id: "fullscreen", label: "Fullscreen", home: "palette", where: "“Toggle fullscreen” in the palette, and F11", keys: "F11" },

  // -------------------------------------------------------------- Window
  { menu: "Window", id: "workspace", label: "Workspace: …", home: "modes", where: "the mode tabs: a mode, then its workspace. Every workspace is also in the palette" },
  { menu: "Window", id: "pop-out", label: "Pop panel into a window", home: "layout", where: "the layout menu, on the right of the toolbar" },
  { menu: "Window", id: "reset-layout", label: "Reset layout", home: "palette", where: "“Reset layout” in the palette, and in the layout menu" },

  // ---------------------------------------------------------------- Help
  { menu: "Help", id: "shortcuts", label: "Keyboard Shortcuts", home: "modal", where: "“Keyboard shortcuts” in the palette, and ?", keys: "?" },
  { menu: "Help", id: "about", label: "About MMO Engine Editor", home: "modal", where: "“About the editor” in the palette" },
];

/** Every item that lands in the palette, which is what the shell builds from. */
export function paletteItems(): MenuItem[] {
  return MENU_MAP.filter((m) => m.home === "palette");
}

/**
 * Everything wrong with the mapping, in the person's terms, over the
 * item ids the old menus actually had. An empty list is the whole
 * promise of this slice: nothing on screen before is unreachable now.
 */
export function mappingProblems(oldMenuItemIds: readonly string[]): string[] {
  const out: string[] = [];
  const mapped = new Set(MENU_MAP.map((m) => m.id));
  const seen = new Set<string>();
  for (const m of MENU_MAP) {
    if (seen.has(m.id)) out.push(`${m.id} is in the map twice`);
    seen.add(m.id);
    if (!(m.home in HOMES)) out.push(`${m.id} lands in "${m.home}", which is not a place in the editor`);
    if (m.where.trim() === "") out.push(`${m.id} says nothing about where it went`);
  }
  for (const id of oldMenuItemIds) {
    if (!mapped.has(id)) out.push(`${id} was in the menus and is in no place now`);
  }
  for (const m of MENU_MAP) {
    if (!oldMenuItemIds.includes(m.id)) out.push(`${m.id} is mapped but was never in the menus`);
  }
  return out;
}
