/**
 * The widget layer and the strip that summons it (slice EP1).
 *
 * This is the shape the reference UI is built on and the one piece of
 * it the editor did not already have in some form. Everything that is
 * not the viewport arrives here: scoped to a context, over the scene,
 * dismissed when it is done. The data grids and the customization panes
 * that used to be full-screen workspaces with their own navigation are
 * the first things through it.
 *
 * Two components, and the split matters:
 *
 *   - `WidgetStrip` is the contextual bar that floats over the
 *     viewport. It lists the widgets whose scope is live — select a
 *     prop and the ones that edit a prop appear — so it is short, and
 *     it says what it is reacting to rather than listing all
 *     forty-eight panels at once.
 *   - `WidgetLayer` draws what is open. It renders the panel the module
 *     contributed, untouched, inside a frame that states the scope. No
 *     panel was rewritten for this: a panel is a React element, and
 *     this is somewhere else to put it.
 *
 * Both take a `panels` reader rather than reaching for the module
 * registry themselves, which is how the capture harness and the tests
 * render them with no modules loaded.
 */

import * as React from "react";
import { Button, IconButton, MIcon } from "./components.js";
import {
  closeTopWidget, closeWidget, openWidget, useWidgetStack, type OpenWidget,
} from "./widget-stack.js";
import { homeFor, widgetsFor, type ForgeWorkspace, type WidgetScope } from "./widget-catalogue.js";

/** A panel as the shell knows it: what a module contributed. */
export interface WidgetPanel {
  id: string;
  title: string;
  icon: string;
  render: () => React.ReactNode;
}

export interface WidgetContext {
  workspace: ForgeWorkspace;
  /** The scopes that are live right now. `project` is always among them. */
  scopes: ReadonlySet<WidgetScope>;
  /** What the live scopes are, named for a person: "Player_Avatar", "creatures". */
  label: string | null;
}

/**
 * The strip over the viewport.
 *
 * It is deliberately not a menu of everything: a widget appears when
 * its scope is live. That is the difference between this and the
 * workspace nav it replaces — the nav asked you to know where a thing
 * lived, and this offers what applies to what you are holding.
 */
const EVERY_SCOPE: ReadonlySet<WidgetScope> = new Set(["selection", "asset", "table", "world", "project"]);

export function WidgetStrip({ panels, context, onOpen }: {
  panels: readonly WidgetPanel[];
  context: WidgetContext;
  onOpen?: (panel: WidgetPanel) => void;
}): React.JSX.Element | null {
  // Everything this workspace can summon, so nothing is unreachable;
  // what is live decides which of them is on the strip rather than in
  // the overflow behind it.
  const offered = widgetsFor(panels, { workspace: context.workspace, scopes: EVERY_SCOPE });
  if (offered.length === 0) return null;

  // The strip stays short on purpose: what is scoped to something you
  // are holding is on it, and what applies to the project as a whole is
  // behind the one overflow at its end. A strip that listed both would
  // be the seventeen-tab strip again, floating.
  const live = (w: { scope: WidgetScope }): boolean => w.scope !== "project" && context.scopes.has(w.scope);
  const scoped = offered.filter(live);
  const wide = offered.filter((w) => !live(w));
  const byGroup = new Map<string, typeof offered>();
  for (const w of scoped) {
    const list = byGroup.get(w.group) ?? [];
    list.push(w);
    byGroup.set(w.group, list);
  }

  const summon = (id: string): void => {
    const panel = panels.find((p) => p.id === id);
    if (panel === undefined) return;
    const home = homeFor(panel.id);
    const scoped = home.where === "widget" && home.scope !== "project";
    openWidget({
      panelId: panel.id,
      title: panel.title,
      icon: panel.icon,
      scopeLabel: scoped ? context.label : null,
    });
    onOpen?.(panel);
  };

  return (
    <div
      data-fg="widget-strip"
      aria-label="Widgets"
      className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-[var(--fg-radius)] border px-2 py-1.5"
      style={{
        background: "var(--fg-popup-bg)",
        borderColor: "var(--fg-line)",
        boxShadow: "var(--fg-shadow-menu)",
      }}
    >
      {[...byGroup].map(([group, list], index) => (
        <React.Fragment key={group}>
          {index > 0 && <span className="h-4 w-px flex-none" style={{ background: "var(--fg-line)" }} />}
          <span
            className="flex-none font-mono text-[9px] uppercase tracking-[0.18em]"
            style={{ color: "var(--fg-text-faint)" }}
          >
            {group}
          </span>
          {list.map((w) => (
            <Button key={w.id} size="sm" variant="ghost" onClick={() => summon(w.id)}>
              <MIcon name={w.icon} size={13} />
              {w.title}
            </Button>
          ))}
        </React.Fragment>
      ))}
      {wide.length > 0 && (
        <>
          {byGroup.size > 0 && <span className="h-4 w-px flex-none" style={{ background: "var(--fg-line)" }} />}
          <AllWidgets widgets={wide} onPick={summon} />
        </>
      )}
      <span
        className="ml-auto flex flex-none items-center gap-1.5 pl-2 font-mono text-[9px] uppercase tracking-[0.18em]"
        style={{ color: context.label === null ? "var(--fg-text-faint)" : "var(--fg-ok)" }}
        title={context.label === null ? "No selection: project-wide widgets only" : `Scoped to ${context.label}`}
      >
        <span className="h-1.5 w-1.5 rounded-full" style={{ background: "currentColor" }} />
        {context.label ?? "contextual"}
      </span>
    </div>
  );
}

/**
 * What is open, drawn over the viewport.
 *
 * The stack renders back to front with the ones beneath dimmed rather
 * than unmounted: a widget that is remounted every time it is covered
 * loses its scroll position and its half-typed edits, which is exactly
 * the thing that made the old full-screen panes feel heavy.
 */
export function WidgetLayer({ panels, emptyNote }: {
  panels: readonly WidgetPanel[];
  /** Shown in place of a panel the modules no longer contribute. */
  emptyNote?: string;
}): React.JSX.Element | null {
  const stack = useWidgetStack();
  React.useEffect(() => {
    if (stack.length === 0) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      if (closeTopWidget()) e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [stack.length]);

  if (stack.length === 0) return null;

  return (
    <div data-fg="widget-layer" className="pointer-events-none absolute inset-0 z-40">
      <div className="absolute inset-0" style={{ background: "var(--fg-scrim)" }} />
      {stack.map((open, index) => (
        <WidgetFrame
          key={open.panelId}
          open={open}
          panel={panels.find((p) => p.id === open.panelId)}
          covered={index < stack.length - 1}
          emptyNote={emptyNote}
        />
      ))}
    </div>
  );
}

function WidgetFrame({ open, panel, covered, emptyNote }: {
  open: OpenWidget;
  panel: WidgetPanel | undefined;
  covered: boolean;
  emptyNote?: string;
}): React.JSX.Element {
  return (
    <div
      role="dialog"
      aria-modal={covered ? undefined : true}
      aria-label={open.title}
      data-fg="widget"
      data-covered={covered ? "true" : undefined}
      className="fg-grained pointer-events-auto absolute left-1/2 top-1/2 flex max-h-[82vh] w-[min(1100px,88vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[var(--fg-radius)] border"
      style={{
        // The widget sits on the popup surface, not the panel one.
        ["--fg-grained-base" as string]: "var(--fg-popup-bg)",
        borderColor: "var(--fg-line)",
        boxShadow: "var(--fg-shadow-menu)",
        ...(covered ? { opacity: 0.35, filter: "saturate(0.6)" } : {}),
      }}
    >
      <header
        className="flex flex-none items-center gap-2.5 border-b px-3 py-2"
        style={{ borderColor: "var(--fg-line)" }}
      >
        <span
          className="grid h-7 w-7 flex-none place-items-center rounded-[var(--fg-radius-chip)] border"
          style={{ borderColor: "var(--fg-line)", color: "var(--fg-accent)" }}
        >
          <MIcon name={open.icon} size={15} />
        </span>
        <span className="min-w-0">
          <span
            className="block truncate text-[length:var(--fg-body-size)] font-semibold uppercase tracking-[0.12em]"
            style={{ color: "var(--fg-text)" }}
          >
            {open.title}
          </span>
          <span className="block truncate font-mono text-[9px]" style={{ color: "var(--fg-text-faint)" }}>
            {open.scopeLabel === null ? "project" : open.scopeLabel}
          </span>
        </span>
        <span className="ml-auto flex-none">
          <IconButton label={`Close ${open.title}`} size="sm" onClick={() => closeWidget(open.panelId)}>
            <MIcon name="close" size={15} />
          </IconButton>
        </span>
      </header>

      <div className="m3-scroll min-h-0 flex-1 overflow-auto p-3">
        {panel === undefined ? (
          <p className="font-mono text-[length:var(--fg-data-size)]" style={{ color: "var(--fg-text-faint)" }}>
            {emptyNote ?? `No module contributes "${open.panelId}" any more.`}
          </p>
        ) : (
          panel.render()
        )}
      </div>

      <footer
        className="flex flex-none items-center gap-2 border-t px-3 py-2 font-mono text-[9px]"
        style={{ borderColor: "var(--fg-line)", color: "var(--fg-text-faint)" }}
      >
        {open.scopeLabel === null ? (
          <span>Edits apply to the project.</span>
        ) : (
          <span>
            Edits are scoped to <span style={{ color: "var(--fg-accent)" }}>{open.scopeLabel}</span>.
          </span>
        )}
        <span className="ml-auto">
          <Button size="sm" variant="ghost" onClick={() => closeWidget(open.panelId)}>Close</Button>
        </span>
      </footer>
    </div>
  );
}

/**
 * Everything this workspace can summon that is not scoped to what you
 * are holding.
 *
 * It is a popup rather than more buttons on the strip because the strip
 * has to stay readable at a glance; and it exists at all because
 * "contextual" must not mean "unreachable". A widget whose scope is not
 * live is one click further away, never gone.
 */
function AllWidgets({ widgets, onPick }: {
  widgets: ReadonlyArray<{ id: string; title: string; icon: string; group: string }>;
  onPick: (id: string) => void;
}): React.JSX.Element {
  const [open, setOpen] = React.useState(false);
  const byGroup = new Map<string, typeof widgets>();
  for (const w of widgets) byGroup.set(w.group, [...(byGroup.get(w.group) ?? []), w]);

  return (
    <span className="relative flex-none">
      <Button size="sm" variant="ghost" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((v) => !v)}>
        <MIcon name="apps" size={13} />
        All widgets
      </Button>
      {open && (
        <>
          <span className="fixed inset-0 z-40" aria-hidden="true" onClick={() => setOpen(false)} />
          <menu
            aria-label="All widgets"
            className="m3-scroll absolute bottom-[calc(100%+6px)] left-1/2 z-50 max-h-[60vh] w-64 -translate-x-1/2 overflow-auto rounded-[var(--fg-radius)] border p-1.5"
            style={{ background: "var(--fg-popup-bg)", borderColor: "var(--fg-line)", boxShadow: "var(--fg-shadow-menu)" }}
          >
            {[...byGroup].map(([group, list]) => (
              <li key={group} className="list-none">
                <p className="px-2 pb-0.5 pt-1.5 font-mono text-[9px] uppercase tracking-[0.18em]" style={{ color: "var(--fg-text-faint)" }}>
                  {group}
                </p>
                {list.map((w) => (
                  <button
                    key={w.id}
                    role="menuitem"
                    onClick={() => {
                      setOpen(false);
                      onPick(w.id);
                    }}
                    className="m3-focus flex w-full items-center gap-2 rounded-[var(--fg-radius-chip)] px-2 py-1 text-left text-[length:var(--fg-body-size)]"
                    style={{ color: "var(--fg-text)" }}
                  >
                    <MIcon name={w.icon} size={14} />
                    {w.title}
                  </button>
                ))}
              </li>
            ))}
          </menu>
        </>
      )}
    </span>
  );
}
