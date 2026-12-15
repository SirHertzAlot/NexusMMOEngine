/**
 * The colours the editor *draws* rather than styles (slice EU17).
 *
 * `EU12`-`EU18` put the whole editor on forge.css tokens, with one set
 * of colours left over: the ones a stylesheet cannot reach. A canvas
 * takes `ctx.fillStyle = "#f59e0b"`, not `var(--fg-warn)`, and an SVG
 * fill chosen per row of data is picked in TypeScript long before CSS
 * sees it. So 35 colours stayed written by hand in the drawing code —
 * district fills, resource markers, the world map's marks, a chart's
 * ink — and they were the only things left on screen that would not
 * follow the language if it changed.
 *
 * This is the seam. Every one of those colours is **declared in
 * forge.css** like any other token and **read here once** through
 * `getComputedStyle`, so the stylesheet stays the single place a colour
 * is chosen and the drawing code names what it wants instead of
 * spelling a hex.
 *
 * Two things this deliberately does not do:
 *
 * - It does not fall back to a hex when a token is missing. A fallback
 *   would hide exactly the failure this exists to prevent: a token
 *   deleted or misspelled, drawing on in a colour nobody chose. A name
 *   that comes back empty is reported by `paletteProblems`, the same
 *   shape as `groupingProblems` (EU13) and `mappingProblems` (EU15).
 * - It does not invent colours for categories it does not know. An
 *   unknown district or node draws in `--fg-cat-unknown`, which is a
 *   token like the rest, because "we have no colour for this" is itself
 *   a thing worth saying in the language.
 *
 * EU17 kept every value exactly as it was, so the editor is
 * pixel-identical across this change and the diff is purely about where
 * a colour is allowed to live.
 */

/** A colour the editor draws, and the forge.css name that holds it. */
export interface DataColour {
  /** What the drawing code asks for. */
  readonly id: string;
  /** The custom property that holds it, declared in forge.css. */
  readonly token: string;
  /** What it marks, for the legend and for whoever changes it next. */
  readonly what: string;
}

export const DATA_COLOURS: readonly DataColour[] = [
  // Settlement districts (ui/settlement-panel.tsx, an SVG town plan).
  { id: "district-housing", token: "--fg-cat-housing", what: "housing parcels" },
  { id: "district-agriculture", token: "--fg-cat-agriculture", what: "farmland" },
  { id: "district-shopping", token: "--fg-cat-shopping", what: "shops and markets" },
  { id: "district-manufacturing", token: "--fg-cat-manufacturing", what: "workshops" },
  { id: "district-civic", token: "--fg-cat-civic", what: "civic buildings" },
  { id: "district-entertainment", token: "--fg-cat-entertainment", what: "inns and entertainment" },
  { id: "district-education", token: "--fg-cat-education", what: "schools and libraries" },
  // Resource nodes on the same plan.
  { id: "node-tree_stand", token: "--fg-node-tree", what: "tree stands" },
  { id: "node-ore_vein", token: "--fg-node-ore", what: "ore veins" },
  { id: "node-fishing_spot", token: "--fg-node-fishing", what: "fishing spots" },
  // The world map (ui/world-map.tsx, a 2D canvas).
  { id: "mark-highlight", token: "--fg-mark-highlight", what: "the region regenerate would replace" },
  { id: "mark-highlight-fill", token: "--fg-mark-highlight-fill", what: "that region's wash" },
  { id: "mark-area", token: "--fg-mark-area", what: "the loaded area" },
  { id: "mark-area-fill", token: "--fg-mark-area-fill", what: "the loaded area's wash" },
  { id: "mark-spawn", token: "--fg-mark-spawn", what: "the world spawn" },
  { id: "mark-camera", token: "--fg-mark-camera", what: "where the camera is" },
  { id: "mark-grid", token: "--fg-mark-grid", what: "the region grid" },
  { id: "mark-outline", token: "--fg-mark-outline", what: "the hairline around a mark" },
  { id: "mark-chunk-on", token: "--fg-mark-chunk-on", what: "a loaded chunk on the debugger's grid" },
  { id: "mark-chunk-off", token: "--fg-mark-chunk-off", what: "a chunk that is not loaded" },
  // Charts drawn as SVG (ui/playtests-live.tsx and friends).
  { id: "plot-bg", token: "--fg-plot-bg", what: "a plot's ground" },
  { id: "plot-line", token: "--fg-plot-line", what: "a plotted series" },
  { id: "plot-ink", token: "--fg-plot-ink", what: "a plot's labels" },
  // The curve editor (vfx/bezier-editor.tsx, vendored MIT). Its own
  // defaults are a light-theme widget — white ground, black curve, red
  // handles — so the caller passes these rather than the vendored file
  // being edited, which would make the next update from upstream harder.
  { id: "curve-bg", token: "--fg-curve-bg", what: "a curve editor's ground" },
  { id: "curve-ink", token: "--fg-curve-ink", what: "the curve itself" },
  { id: "curve-handle", token: "--fg-curve-handle", what: "a curve's end handles" },
  { id: "curve-control", token: "--fg-curve-control", what: "a curve's control handles" },
  { id: "curve-grid", token: "--fg-curve-grid", what: "a curve editor's grid" },
  // What the renderer draws onto, and what a row looks like when picked.
  { id: "viewport-bg", token: "--fg-viewport-bg", what: "the ground behind a 3D view" },
  { id: "row-picked", token: "--fg-row-picked", what: "a picked table row" },
  // The detached play window, which is a document of its own and so has
  // none of this stylesheet: its ground is read here and written in.
  { id: "popup-bg", token: "--fg-popup-bg", what: "the detached play window's ground" },
  // The one colour that says there is no colour for this.
  { id: "cat-unknown", token: "--fg-cat-unknown", what: "a category with no colour of its own" },
] as const;

export type DataColourId = (typeof DATA_COLOURS)[number]["id"];

/** The palette as the browser resolved it, plus whatever it could not find. */
export interface Palette {
  /** The colour for `id`, or the unknown-category colour if there is none. */
  get: (id: string) => string;
  /** Names that forge.css did not declare. Empty is the only good answer. */
  readonly problems: readonly string[];
}

let cached: Palette | null = null;

/**
 * Read every data colour out of the stylesheet, once.
 *
 * The values are read from the document element because that is where
 * forge.css declares them; a caller can pass another element in a test.
 * The result is cached, since these change only when the stylesheet
 * does — which, in a dev server, means a reload.
 */
export function readPalette(root?: Element): Palette {
  if (cached !== null && root === undefined) return cached;
  const el = root ?? document.documentElement;
  const style = getComputedStyle(el);
  const values = new Map<string, string>();
  const problems: string[] = [];
  for (const c of DATA_COLOURS) {
    const value = style.getPropertyValue(c.token).trim();
    if (value === "") problems.push(`${c.token} is not declared, so ${c.what} have no colour`);
    else values.set(c.id, value);
  }
  const unknown = values.get("cat-unknown") ?? "";
  const palette: Palette = {
    get: (id) => values.get(id) ?? unknown,
    problems,
  };
  if (root === undefined) cached = palette;
  return palette;
}

/** Forget the cached read. For a test, or a stylesheet swapped at runtime. */
export function forgetPalette(): void {
  cached = null;
}

/**
 * What a stylesheet fails to declare.
 *
 * Takes the text of forge.css rather than a live document, so the check
 * runs in a test without a browser. It is half the gate: the other half
 * is `readPalette().problems` in the running editor, which is what the
 * capture harness asserts — a declaration can exist and still be
 * unreadable from the element the drawing code asks.
 */
export function paletteProblems(css: string): string[] {
  const out: string[] = [];
  for (const c of DATA_COLOURS) {
    if (!new RegExp(`^\\s*${c.token}\\s*:`, "m").test(css)) {
      out.push(`${c.token} (${c.what}) is never declared`);
    }
  }
  for (const [, token] of css.matchAll(/^\s*(--fg-(?:cat|node|mark|plot)-[\w-]+)\s*:/gm)) {
    if (!DATA_COLOURS.some((c) => c.token === token)) {
      out.push(`${token} is declared but nothing draws with it`);
    }
  }
  return out;
}
