/**
 * The widget layer and the dock that summons it (slices EP1, EP3).
 *
 * This is the shape the reference UI is built on: one viewport that
 * never goes away, and everything else summoned over it, scoped to what
 * is selected, dismissed when it is done.
 *
 * Two components, and the split matters:
 *
 *   - `ModulesDock` is the reference's own contextual strip, floating at
 *     the foot of the viewport. It is drawn only while a game object is
 *     selected and it lists that object's modules — Transform, Script,
 *     and one per component it carries — so it says what it is reacting
 *     to rather than listing the editor at large.
 *   - `WidgetLayer` draws what is open, in a frame that states what the
 *     edits are scoped to.
 *
 * EP3 changed what goes through them. EP1 fed them the forty-eight
 * panels the modules contributed; the owner's call on 2026-12-16 was
 * that the new UI replaces the old rather than re-homing it, so the
 * layer renders the new UI's own widgets (ui/context-widgets.tsx) and a
 * module panel reaches the screen nowhere.
 *
 * Both take their content as a `render` function rather than reaching
 * for a registry, which is how the tests and the capture harness render
 * them with nothing behind them.
 */

import * as React from "react";
import { Button, IconButton, MIcon } from "./components.js";
import {
  closeTopWidget, closeWidget, useWidgetStack, type OpenWidget,
} from "./widget-stack.js";
import { widgetsForNode, type WidgetSpec } from "./widget-catalogue.js";
import type { SceneNode } from "@mmo-engine/scene";

/**
 * The contextual dock over the viewport.
 *
 * Nothing selected, nothing drawn: the reference puts the project-wide
 * actions (create, attach a runtime) on the bars, and keeps this strip
 * for the object in hand.
 */
export function ModulesDock({ node, onOpen }: {
  node: SceneNode | undefined;
  onOpen: (widget: WidgetSpec) => void;
}): React.JSX.Element | null {
  const widgets = widgetsForNode(node);
  if (node === undefined || widgets.length === 0) return null;

  return (
    <div
      data-fg="modules-dock"
      aria-label="Modules"
      className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-[var(--fg-radius)] border px-2 py-1.5"
      style={{
        background: "var(--fg-popup-bg)",
        borderColor: "var(--fg-line)",
        boxShadow: "var(--fg-shadow-menu)",
      }}
    >
      <span
        className="flex-none font-mono text-[9px] uppercase tracking-[0.18em]"
        style={{ color: "var(--fg-text-faint)" }}
      >
        Modules
      </span>
      {widgets.map((widget) => (
        <Button key={widget.id} size="sm" variant="ghost" onClick={() => onOpen(widget)}>
          <MIcon name={widget.icon} size={13} />
          {widget.title}
        </Button>
      ))}
      <span className="h-4 w-px flex-none" style={{ background: "var(--fg-line)" }} />
      <span
        className="flex flex-none items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.18em]"
        style={{ color: "var(--fg-ok)" }}
        title={`Scoped to ${node.name ?? node.id}`}
      >
        <span className="h-1.5 w-1.5 rounded-full" style={{ background: "currentColor" }} />
        {node.name ?? node.id}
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
export function WidgetLayer({ render }: {
  /** The body of one widget, by id. */
  render: (id: string) => React.ReactNode;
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
          covered={index < stack.length - 1}
          body={render(open.panelId)}
        />
      ))}
    </div>
  );
}

function WidgetFrame({ open, covered, body }: {
  open: OpenWidget;
  covered: boolean;
  body: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      role="dialog"
      aria-modal={covered ? undefined : true}
      aria-label={open.title}
      data-fg="widget"
      data-covered={covered ? "true" : undefined}
      className="fg-grained pointer-events-auto absolute left-1/2 top-1/2 flex max-h-[82vh] w-[min(720px,88vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[var(--fg-radius)] border"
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

      <div className="m3-scroll min-h-0 flex-1 overflow-auto p-3">{body}</div>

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
