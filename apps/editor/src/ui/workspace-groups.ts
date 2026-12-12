/**
 * Workspace groups — the mockups' mode tabs over our 17 workspaces
 * (roadmap EU13, the editor port).
 *
 * The functionality reference puts two mode tabs at the top of the
 * window ("Scene Editor", "UI SDK") and the styling reference five. We
 * have **seventeen** workspaces in one scrolling strip, which is more
 * capability than either mockup and a worse way to find any of it: a
 * strip of seventeen is a list, and a list is read, not recognised.
 *
 * So the strip becomes two levels. The top level is this file: four
 * groups, each answering a different question. The second level is the
 * group's own workspaces, which is the strip we already had with the
 * other fourteen taken out of the way. Nothing is removed and nothing
 * moves more than one extra click away.
 *
 * Four rather than the reference's five because one of the five is the
 * UI SDK tab, and that was ruled out of the editor on purpose — it is
 * the client's kit (docs/EDITOR-UI-2026.md §5.1).
 *
 * The grouping is the one decision in this port that changes where a
 * person looks for something, so it is data in one place, it is tested,
 * and it goes in front of the owner rather than being buried in a
 * render. If a workspace belongs somewhere else, this list is the only
 * edit.
 */

/**
 * A group of workspaces: what a person is doing, not what the code is
 * organised as.
 */
export interface WorkspaceGroup {
  id: string;
  label: string;
  icon: string;
  /** Why this group exists, in the person's terms. Shown as its title. */
  hint: string;
  /** Workspace ids, in the order the second-level strip shows them. */
  workspaces: readonly string[];
}

export const WORKSPACE_GROUPS: readonly WorkspaceGroup[] = [
  {
    id: "build",
    label: "Build",
    icon: "landscape",
    hint: "The world itself — terrain, scenes, what is placed in them",
    workspaces: ["design", "world", "scene", "scenes", "dungeons"],
  },
  {
    id: "content",
    label: "Content",
    icon: "table_view",
    hint: "What the game is made of — rules, characters, stories, art, data",
    workspaces: ["gameplay", "characters", "story", "flow", "database", "artaudio"],
  },
  {
    id: "run",
    label: "Run",
    icon: "monitoring",
    hint: "The game running — sessions, traffic, players",
    workspaces: ["debug", "network", "liveops"],
  },
  {
    id: "project",
    label: "Project",
    icon: "inventory_2",
    hint: "The project around the game — modules, changes, shipping",
    workspaces: ["modules", "changes", "release"],
  },
];

/** The group a workspace belongs to, or null if nothing claims it. */
export function groupOf(workspace: string): WorkspaceGroup | null {
  return WORKSPACE_GROUPS.find((g) => g.workspaces.includes(workspace)) ?? null;
}

/**
 * Where a mode tab takes you: the group's first workspace.
 *
 * Deliberately not "the last one you were on in this group". A tab that
 * remembers is a tab you cannot predict, and the second-level strip is
 * right there — the shell is free to keep its own history, but the
 * grouping does not.
 */
export function landingOf(group: string): string | null {
  return WORKSPACE_GROUPS.find((g) => g.id === group)?.workspaces[0] ?? null;
}

/**
 * Every workspace is in exactly one group — the check that keeps a new
 * workspace from quietly becoming unreachable.
 *
 * Returns what is wrong, empty when nothing is. `all` is the shell's own
 * workspace list, which is the only place that knows what exists.
 */
export function groupingProblems(all: readonly string[]): string[] {
  const problems: string[] = [];
  const seen = new Map<string, string[]>();
  for (const g of WORKSPACE_GROUPS) {
    for (const w of g.workspaces) {
      seen.set(w, [...(seen.get(w) ?? []), g.id]);
    }
  }
  for (const w of all) {
    const groups = seen.get(w) ?? [];
    if (groups.length === 0) problems.push(`${w} is in no group, so nothing in the chrome reaches it`);
    else if (groups.length > 1) problems.push(`${w} is in ${groups.length} groups (${groups.join(", ")})`);
  }
  for (const w of seen.keys()) {
    if (!all.includes(w)) problems.push(`${w} is grouped but is not a workspace`);
  }
  return problems;
}
