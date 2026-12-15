/**
 * The editor's design language (docs/EDITOR-UI-2026.md §4).
 *
 * There is one. `forge` is not a theme the editor can be put into any
 * more, it is what the editor looks like: slice EU12 made it the
 * default, and EU16 deleted the other one. `forge.css` no longer asks
 * for an attribute at all — its selectors are plain now — so what is
 * left here is `data-theme` on the root, which a handful of panels and
 * captures still read, and the store that lets a component ask. Both
 * stay so that the day a second language genuinely exists there is a
 * seam to put it in, rather than a hunt.
 *
 * What went with `m3`: its 31 token values in `app.css`, which
 * `forge.css` redefined on top of anyway; `?theme=m3`, which existed
 * from EU12 only so a suspected regression could be held against the
 * old look; the stored-theme rules, including the special case that
 * refused a stored `m3`; and `dock-tabs.ts`'s question about which
 * theme was on.
 *
 * The lesson from EU12 is why there is no stored choice here at all:
 * the old code wrote the resolved theme back into localStorage on every
 * load, so practically every install carried `m3` without anyone having
 * chosen it. **A default that writes itself into storage stops being a
 * default and becomes a decision taken on the user's behalf, and it
 * outlives the code that made it.** Nothing in this module writes
 * storage now, and nothing reads it.
 */

import { createStore } from "./store.js";

/** The editor has one design language. The type is the promise. */
export type ThemeId = "forge";

export const DEFAULT_THEME: ThemeId = "forge";

const themeStore = createStore<ThemeId>(DEFAULT_THEME);

/** The design language in force. One value, and a seam for a second. */
export const currentTheme = themeStore.get;

/** The design language as React state. */
export const useTheme = themeStore.useValue;

/**
 * Write the language onto the document root, which is what the
 * stylesheet reads. Returns what it set.
 */
export function setTheme(theme: ThemeId = DEFAULT_THEME): ThemeId {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = theme;
  }
  themeStore.set(theme);
  return theme;
}

/** Apply it at startup. Safe to call before React mounts. */
export function applyStoredTheme(): ThemeId {
  return setTheme(DEFAULT_THEME);
}
