/**
 * Shared editor selection model.
 *
 * Every surface that can select an object writes here; inspector panes only
 * read it. Keeping this outside React state lets the viewport, outliner, and
 * entity list stay synchronized without prop-drilling through the shell.
 */

import * as React from "react";
import { createStore } from "../store.js";

export type SelectionSource = "viewport" | "outliner" | "entity-list";

export interface SelectionField {
  key: string;
  value: string;
}

export interface SelectionComponent {
  name: string;
  fields: readonly SelectionField[];
}

export interface EditorSelection {
  source: SelectionSource;
  kind: string;
  id: string;
  label: string;
  components: readonly SelectionComponent[];
}

export class EditorSelectionModel {
  // Every select counts as a change, even of an equal value: panels re-read on it.
  private readonly store = createStore<EditorSelection | null>(null, () => false);

  get(): EditorSelection | null {
    return this.store.get();
  }

  select(next: EditorSelection): void {
    this.store.set(next);
  }

  /** Clear the selection, but only if `source` still owns it (a panel does not clear another's pick). */
  clear(source?: SelectionSource): void {
    const cur = this.store.get();
    if (cur === null || (source !== undefined && cur.source !== source)) return;
    this.store.set(null);
  }

  subscribe(listener: () => void): () => void {
    return this.store.subscribe(listener);
  }
}

export const editorSelection = new EditorSelectionModel();

export function useEditorSelection(): EditorSelection | null {
  return React.useSyncExternalStore(
    (listener) => editorSelection.subscribe(listener),
    () => editorSelection.get(),
    // Same value server-side: the model is module state, not request state.
    () => editorSelection.get(),
  );
}
