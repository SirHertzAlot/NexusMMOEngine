/**
 * What is summoned over the viewport right now (slice EP1).
 *
 * The reference UI has one viewport that never goes away and summons
 * everything else over it, scoped to what you have selected. That needs
 * somewhere to keep "what is open", and it cannot be React state in the
 * shell: a widget is opened from the strip over the viewport, from a
 * row in the inspector, from the outliner's context menu and from the
 * dock's command line, none of which has the shell as a near parent.
 *
 * So it is a store, like the selection and the tool before it, and the
 * same one both presentations read.
 *
 * It is a stack rather than a single slot because summoning is
 * recursive in practice — open Materials on a selected prop, and the
 * texture picker it offers is itself a widget. Escape closes the top
 * one and reveals what it covered, which is the behaviour a stack gives
 * for free and a single slot gets wrong.
 */

import { createStore } from "../store.js";

export interface OpenWidget {
  /** The contributed panel id (see widget-catalogue.ts). */
  readonly panelId: string;
  readonly title: string;
  readonly icon: string;
  /**
   * What this widget is scoped to, as a person would read it — the
   * selected object's name, the table's name, the world's name. Null
   * when it is scoped to the project as a whole.
   */
  readonly scopeLabel: string | null;
}

const stack = createStore<readonly OpenWidget[]>([]);

/** Summon a widget. Opening one that is already open raises it instead of stacking a second copy. */
export function openWidget(widget: OpenWidget): void {
  stack.set((prev) => {
    const without = prev.filter((w) => w.panelId !== widget.panelId);
    return [...without, widget];
  });
}

/** Dismiss one widget wherever it sits in the stack. */
export function closeWidget(panelId: string): void {
  stack.set((prev) => {
    const next = prev.filter((w) => w.panelId !== panelId);
    return next.length === prev.length ? prev : next;
  });
}

/** Dismiss the top widget. Returns false when there was nothing to dismiss, so a key handler can fall through. */
export function closeTopWidget(): boolean {
  const prev = stack.get();
  if (prev.length === 0) return false;
  stack.set(prev.slice(0, -1));
  return true;
}

/** Dismiss everything. */
export function closeAllWidgets(): void {
  stack.set((prev) => (prev.length === 0 ? prev : []));
}

export function openWidgets(): readonly OpenWidget[] {
  return stack.get();
}

/** The one at the front, which is the one a person is looking at. */
export function topWidget(): OpenWidget | null {
  const open = stack.get();
  return open.length === 0 ? null : open[open.length - 1]!;
}

export function subscribeWidgets(fn: () => void): () => void {
  return stack.subscribe(fn);
}

/** The open stack as React state. */
export function useWidgetStack(): readonly OpenWidget[] {
  return stack.useValue();
}

/** Test and capture seam: put the stack back to empty. */
export function resetWidgetStack(): void {
  stack.set([]);
}
