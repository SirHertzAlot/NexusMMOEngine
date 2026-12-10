/**
 * Box-select in the scene viewport (roadmap EB2b).
 *
 * `EB2` left one gap on purpose: dragging a rectangle over the viewport to
 * take everything under it "needs a drag that does not orbit", and that is
 * a viewport-input change rather than a selection one. This is the
 * selection half of it, kept pure so the rules can be tested without a
 * canvas: the rectangle's arithmetic, what it catches, and what the
 * modifier keys make of the result.
 *
 * Two decisions, both taken from the editors this one is meant to feel
 * like (Unity, Blender):
 *
 * - **Touch, not enclose.** A node counts as caught when the rectangle
 *   overlaps the box it draws on screen, not only when it swallows it
 *   whole. Dragging a small rectangle through a row of trees takes the
 *   row, which is what the hand expects; demanding containment means
 *   framing the whole tree to select its trunk.
 * - **Shift adds, ctrl or cmd takes away.** A plain drag replaces the
 *   selection, so an empty patch of ground clears it, exactly as an empty
 *   click does. Alt is deliberately not a selection modifier: the viewport
 *   gives it to the camera, so that orbiting is still one gesture away
 *   while the marquee owns the left button.
 */

import { NO_SELECTION, type SceneSelection } from "./scene-selection.js";

/** A rectangle in canvas pixels, x/y at its top-left corner. */
export interface ScreenRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What the modifier keys make of a finished marquee. */
export interface MarqueeMods {
  /** Shift: keep what was selected and add what the rectangle caught. */
  additive?: boolean;
  /** Ctrl or cmd: drop what the rectangle caught from the selection. */
  subtractive?: boolean;
}

/**
 * The rectangle between the press point and the pointer, normalised, so a
 * drag up and to the left is the same rectangle as a drag down and right.
 */
export function marqueeRect(ax: number, ay: number, bx: number, by: number): ScreenRect {
  return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
}

/** Whether two rectangles share any area. Touching edges count. */
export function rectsOverlap(a: ScreenRect, b: ScreenRect): boolean {
  return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
}

/**
 * The nodes the rectangle caught, in the order they were given — the
 * document's own order, so the primary a marquee leaves behind is stable
 * and does not depend on which way the drag went.
 */
export function marqueeHits(
  rect: ScreenRect,
  boxes: ReadonlyArray<{ id: string; box: ScreenRect }>,
): string[] {
  return boxes.filter((b) => rectsOverlap(rect, b.box)).map((b) => b.id);
}

/**
 * The selection a finished marquee leaves. `hits` is in document order, so
 * the last of them becomes the primary — the node the gizmo rides and the
 * Details pane shows.
 */
export function applyMarquee(
  sel: SceneSelection,
  hits: readonly string[],
  mods: MarqueeMods = {},
): SceneSelection {
  if (mods.subtractive) {
    const drop = new Set(hits);
    const ids = sel.ids.filter((id) => !drop.has(id));
    if (ids.length === sel.ids.length) return sel;
    return {
      ids,
      primary: sel.primary !== null && ids.includes(sel.primary) ? sel.primary : (ids[ids.length - 1] ?? null),
    };
  }
  if (mods.additive) {
    const add = hits.filter((id) => !sel.ids.includes(id));
    if (add.length === 0) return sel;
    return { ids: [...sel.ids, ...add], primary: add[add.length - 1] };
  }
  // A plain drag replaces, so a rectangle over empty ground clears the
  // selection the way a click on empty ground does.
  if (hits.length === 0) return NO_SELECTION;
  return { ids: [...hits], primary: hits[hits.length - 1] };
}
