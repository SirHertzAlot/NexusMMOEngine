/**
 * The editor's shared primitives, in the editor's own design language.
 *
 * Same vocabulary as the game client's ui/components.tsx (Button, Input,
 * Card, Label) plus the small extras the inspectors need (Badge,
 * Panel section titles, KV tables). Deliberately hand-written, no
 * shadcn CLI scaffold — same seam as the client if the design system
 * grows.
 *
 * `EU12`-`EU16` ported the editor's chrome; these are what the panels
 * inside it are drawn from, and until `EU18` they still carried the
 * shapes and sizes they were scaffolded with — 40px pill buttons, 6px
 * radii, 14px text — so the chrome read as the reference and the panel
 * interiors did not. Every metric here now comes from a token in
 * forge.css (`--fg-radius`, `--fg-body-size`, `--fg-label-size`), which
 * is what makes the change one file rather than ninety: no primitive
 * states a radius, a height or a text size of its own.
 *
 * The three controls a panel is mostly made of carry `data-fg` so the
 * capture harness can measure what actually rendered
 * (ui/forge/capture-primitives.mjs) rather than read these class
 * strings back.
 */

import * as React from "react";
import { lineTone } from "../dock-feed.js";
import { pushConsole } from "./console-log.js";
import { flattenVisible, type ScopeNode } from "./scope-tree.js";

function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

// ---------------------------------------------------------------- Button

type ButtonVariant = "default" | "secondary" | "outline" | "ghost" | "danger";
type ButtonSize = "default" | "sm" | "lg";

const buttonVariants: Record<ButtonVariant, string> = {
  default: "bg-[var(--fg-accent)] text-[var(--fg-canvas)] hover:brightness-110",
  secondary: "bg-[var(--fg-raised)] text-[var(--fg-text)] hover:bg-[var(--fg-hover)]",
  outline: "border border-[var(--fg-line-soft)] bg-[var(--fg-sunken)] text-[var(--fg-text-dim)] hover:border-[var(--fg-line)] hover:bg-[var(--fg-hover)] hover:text-[var(--fg-text)]",
  ghost: "text-[var(--fg-text-dim)] hover:bg-[var(--fg-hover)] hover:text-[var(--fg-text)]",
  danger: "bg-[var(--fg-bad)] text-[var(--fg-canvas)] hover:brightness-110",
};

/** Three heights, all of them the language's: a bar control, a row control, a page action. */
const buttonSizes: Record<ButtonSize, string> = {
  default: "h-[26px] px-2.5",
  sm: "h-[22px] px-2",
  lg: "h-[30px] px-4",
};

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

function ButtonImpl({
  variant = "default",
  size = "default",
  className,
  ...rest
}: ButtonProps): React.JSX.Element {
  return (
    <button
      data-fg="button"
      className={cn(
        "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--fg-radius)] text-[length:var(--fg-body-size)] font-medium transition-colors",
        "m3-focus focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40",
        buttonVariants[variant],
        buttonSizes[size],
        className,
      )}
      {...rest}
    />
  );
}

// ---------------------------------------------------------------- Input

function InputImpl({
  className,
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement>): React.JSX.Element {
  return (
    <input
      data-fg="input"
      className={cn(
        "flex h-[24px] w-full rounded-[var(--fg-radius-chip)] border border-[var(--fg-line-soft)] bg-[var(--fg-sunken)] px-2 text-[length:var(--fg-body-size)] text-[var(--fg-text)]",
        "m3-focus placeholder:text-[var(--fg-text-faint)] focus-visible:outline-none",
        "disabled:cursor-not-allowed disabled:opacity-40",
        className,
      )}
      {...rest}
    />
  );
}

/** A number box: `onChange` gets the number, or NaN while the box is empty. */
function NumberInputImpl({
  value,
  onChange,
  className,
  ...rest
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & { value: number; onChange: (value: number) => void }): React.JSX.Element {
  return (
    <Input
      type="number"
      className={cn("h-[22px] font-mono text-[length:var(--fg-data-size)]", className)}
      value={Number.isFinite(value) ? String(value) : ""}
      onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))}
      {...rest}
    />
  );
}

// ---------------------------------------------------------------- Select

const selectSizes = { xs: "h-[20px] px-1", sm: "h-[22px] px-1.5", md: "h-[24px] px-2" } as const;

/** The editor's one native dropdown. Children are its `<option>`s. */
function SelectImpl({
  size = "md",
  invalid = false,
  className,
  ...rest
}: Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "size"> & { size?: keyof typeof selectSizes; invalid?: boolean }): React.JSX.Element {
  return (
    <select
      data-fg="select"
      className={cn(
        "m3-focus rounded-[var(--fg-radius-chip)] border bg-[var(--fg-sunken)] text-[length:var(--fg-body-size)] text-[var(--fg-text)] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40",
        invalid ? "border-[var(--fg-bad)]" : "border-[var(--fg-line-soft)]",
        selectSizes[size],
        className,
      )}
      {...rest}
    />
  );
}

// ---------------------------------------------------------------- Field

/** A control with its label above it and, when given, the error under it. */
export function Field({ label, error, className, children }: { label: React.ReactNode; error?: string | null; className?: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <label className={cn("flex flex-col gap-0.5", className)}>
      <span className="fg-label">{label}</span>
      {children}
      {error && <span className="text-[length:var(--fg-label-size)] text-[var(--fg-bad)]">{error}</span>}
    </label>
  );
}

/** A checkbox with its label beside it. */
export function CheckField({ label, checked, onChange, className }: { label: React.ReactNode; checked: boolean; onChange: (checked: boolean) => void; className?: string }): React.JSX.Element {
  return (
    <label className={cn("flex items-center gap-1.5 text-[length:var(--fg-body-size)]", className)}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

// ---------------------------------------------------------------- Card

function CardImpl({
  className,
  ...rest
}: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return (
    <div
      className={cn(
        "rounded-[var(--fg-radius)] border border-[var(--fg-line-soft)] bg-[var(--fg-panel)] text-[var(--fg-text)]",
        className,
      )}
      {...rest}
    />
  );
}

function CardHeaderImpl({
  className,
  ...rest
}: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return <div className={cn("flex flex-col gap-1 p-2.5", className)} {...rest} />;
}

export function CardTitle({
  className,
  ...rest
}: React.HTMLAttributes<HTMLHeadingElement>): React.JSX.Element {
  return (
    <h3
      className={cn("text-[length:var(--fg-body-size)] font-semibold leading-none tracking-tight", className)}
      {...rest}
    />
  );
}

function CardContentImpl({
  className,
  ...rest
}: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return <div className={cn("p-2.5 pt-0", className)} {...rest} />;
}

// ---------------------------------------------------------------- Label

function LabelImpl({
  className,
  ...rest
}: React.LabelHTMLAttributes<HTMLLabelElement>): React.JSX.Element {
  return (
    <label
      className={cn(
        "text-[length:var(--fg-label-size)] font-medium uppercase leading-none tracking-[var(--fg-label-tracking)] text-[var(--fg-text-faint)]",
        className,
      )}
      {...rest}
    />
  );
}

// ---------------------------------------------------------------- Badge

type BadgeTone = "default" | "ok" | "warn" | "bad" | "info";

/** A tone is the language's own semantic colour, washed in behind its own text. */
const badgeTones: Record<BadgeTone, string> = {
  default: "bg-[var(--fg-raised)] text-[var(--fg-text-dim)]",
  ok: "bg-[color-mix(in_srgb,var(--fg-ok)_14%,transparent)] text-[var(--fg-ok)]",
  warn: "bg-[color-mix(in_srgb,var(--fg-warn)_14%,transparent)] text-[var(--fg-warn)]",
  bad: "bg-[color-mix(in_srgb,var(--fg-bad)_14%,transparent)] text-[var(--fg-bad)]",
  info: "bg-[var(--fg-accent-wash)] text-[var(--fg-accent-text)]",
};

function BadgeImpl({
  tone = "default",
  className,
  ...rest
}: React.HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }): React.JSX.Element {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-[var(--fg-radius-chip)] px-1.5 py-px text-[length:var(--fg-label-size)] font-semibold uppercase tracking-[0.06em]",
        badgeTones[tone],
        className,
      )}
      {...rest}
    />
  );
}

// ---------------------------------------------------------------- KV table

// ---------------------------------------------------------------- Section title

export function SectionTitle({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <h4 className="text-[length:var(--fg-label-size)] font-semibold uppercase tracking-[var(--fg-label-tracking)] text-[var(--fg-text-faint)]">
      {children}
    </h4>
  );
}

// ================================================================ shell
// UI-ONLY additions for the EDITOR-ARCHITECTURE.md §3 shell. Purely
// presentational — no inspector logic lives here. Every size and radius
// is a forge.css token (EU18), so the shell and the panels inside it
// are one language; Material Symbols glyphs are passed as plain text so
// the shell works offline with system fonts.

/** Material Symbol glyph rendered as text (bundled woff2, offline-safe). */
function MIconImpl({ name, size = 20 }: { name: string; size?: number }): React.JSX.Element {
  return (
    <span aria-hidden="true" className="ms" style={{ fontSize: size }}>
      {name}
    </span>
  );
}

/** Filter chip (layers, module kinds, table filters). */
export function Chip({
  selected,
  children,
  onClick,
  title,
}: {
  selected?: boolean;
  children: React.ReactNode;
  onClick?: () => void;
  title?: string;
}): React.JSX.Element {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      aria-pressed={selected === true}
      className="m3-focus inline-flex h-[22px] items-center gap-1.5 whitespace-nowrap rounded-[var(--fg-radius-chip)] border px-2 text-[length:var(--fg-body-size)] font-medium transition-colors"
      style={
        selected
          ? {
              background: "var(--fg-accent-wash)",
              borderColor: "var(--fg-line-accent)",
              color: "var(--fg-accent-text)",
            }
          : {
              background: "var(--fg-sunken)",
              borderColor: "var(--fg-line-soft)",
              color: "var(--fg-text-dim)",
            }
      }
    >
      {children}
    </button>
  );
}

/** The two icon-button targets the language has: a bar control and a row control. */
const iconButtonSizes = { sm: 24, md: 28 } as const;

/** Icon button — `md` on viewport overlays, `sm` in bars and on rows. */
function IconButtonImpl({
  label,
  children,
  active,
  size = "md",
  onClick,
  title,
  disabled,
}: {
  label: string;
  children: React.ReactNode;
  active?: boolean;
  size?: keyof typeof iconButtonSizes;
  onClick?: () => void;
  title?: string;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      title={title ?? label}
      onClick={onClick}
      disabled={disabled}
      className="m3-focus m3-iconbtn grid shrink-0 place-items-center rounded-[var(--fg-radius)] disabled:opacity-40"
      style={{
        width: iconButtonSizes[size],
        height: iconButtonSizes[size],
        background: active ? "var(--fg-accent-wash)" : undefined,
        color: active ? "var(--fg-accent-text)" : "var(--fg-text-dim)",
      }}
    >
      {children}
    </button>
  );
}

/** Text button (low emphasis, e.g. Discard, Review diff helpers). */
export function TextButton({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="m3-focus inline-flex h-[22px] items-center px-2 text-[length:var(--fg-body-size)] font-medium transition-opacity disabled:opacity-40"
      style={{ color: "var(--fg-accent-text)" }}
    >
      {children}
    </button>
  );
}

/** Switch — no form logic, controlled by the caller. */
export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      onClick={() => onChange(!checked)}
      className="m3-focus shrink-0 rounded-full transition-colors"
      style={{
        width: 30,
        height: 16,
        background: checked ? "var(--fg-accent)" : "var(--fg-sunken)",
        border: checked ? "none" : "1px solid var(--fg-line)",
        position: "relative",
      }}
    >
      <span
        style={{
          position: "absolute",
          top: checked ? 3 : 3,
          right: checked ? 3 : undefined,
          left: checked ? undefined : 3,
          width: 10,
          height: 10,
          borderRadius: 999,
          background: checked ? "var(--fg-canvas)" : "var(--fg-text-faint)",
        }}
      />
    </button>
  );
}

/** Docked panel chrome: tab strip + content (cf. .dock in the reference). */
export function DockPanel({
  tabs,
  active,
  onTab,
  children,
  actions,
}: {
  tabs: Array<{ id: string; label: string; icon?: string }>;
  active: string;
  onTab: (id: string) => void;
  children: React.ReactNode;
  actions?: React.ReactNode;
}): React.JSX.Element {
  return (
    <section
      // h-full, because every dock gives this a sized box: without it a
      // long panel grows past the box and paints over the status bar.
      className="fg-grained flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-[var(--fg-radius)]"
    >
      <div
        className="flex h-[28px] flex-none items-center gap-0.5 px-1"
        role="tablist"
        style={{ background: "var(--fg-bar)", borderBottom: "1px solid var(--fg-line)" }}
      >
        {tabs.map((t) => {
          const on = t.id === active;
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={on}
              onClick={() => onTab(t.id)}
              className="m3-focus fg-tab flex h-full items-center gap-1.5 whitespace-nowrap text-[length:var(--fg-body-size)] font-medium"
            >
              {t.icon && <MIcon name={t.icon} size={14} />}
              {t.label}
            </button>
          );
        })}
        {actions && <div className="ml-auto flex items-center gap-0.5">{actions}</div>}
      </div>
      <div className="m3-scroll min-h-0 flex-1 overflow-auto p-2 text-[length:var(--fg-body-size)]">{children}</div>
    </section>
  );
}

/** Compact empty state: what to do next (§3.2 feedback states). */
export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: string;
  title: string;
  body: string;
  action?: React.ReactNode;
}): React.JSX.Element {
  return (
    // EP2: the one surface in the editor that is meant to be empty, so
    // it is where the backdrop belongs — atmosphere behind nothing,
    // never behind something a person is reading.
    <div className="fg-empty-stage flex h-full min-h-32 flex-col items-center justify-center gap-2 px-6 py-8 text-center">
      <span style={{ color: "var(--fg-text-faint)" }}>
        <MIcon name={icon} size={22} />
      </span>
      <p className="text-[length:var(--fg-body-size)] font-medium" style={{ color: "var(--fg-text)" }}>
        {title}
      </p>
      <p className="max-w-64 text-[length:var(--fg-body-size)] leading-relaxed" style={{ color: "var(--fg-text-dim)" }}>
        {body}
      </p>
      {action}
    </div>
  );
}

// ================================================================ UI behavior
// UI-ONLY shell behavior: transient feedback, placeholder command menus,
// drill-down tree rows, persisted local prefs. Staged commands never fake
// success — they notify which slice owns them (see notify()).

/** Tiny external store (same pattern as the preview selection stores). */
function createUiStore<T>(initial: T): {
  get: () => T;
  set: (next: T | ((prev: T) => T)) => void;
  useValue: () => T;
} {
  let value = initial;
  const listeners = new Set<() => void>();
  const subscribe = (fn: () => void): (() => void) => {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  };
  const getValue = (): T => value;
  return {
    get: () => value,
    set: (next) => {
      value = typeof next === "function" ? (next as (prev: T) => T)(value) : next;
      listeners.forEach((l) => l());
    },
    useValue: () => React.useSyncExternalStore(subscribe, getValue),
  };
}

// ---------------------------------------------------------------- snackbar

const snackStore = createUiStore<{ msg: string; key: number } | null>(null);

/** Stage a not-yet-implemented command: acknowledge the click honestly. */
export function notify(msg: string): void {
  snackStore.set({ msg, key: Date.now() + Math.random() });
  // A snackbar is gone in 3.6 s and cannot be scrolled back to, so every
  // notification is also recorded in the console (ui/console-log.ts).
  pushConsole("editor", msg, lineTone(msg));
}

/** Bottom-center transient feedback. Mount once at the root. */
function SnackbarHostImpl(): React.JSX.Element {
  const snack = snackStore.useValue();
  const [visible, setVisible] = React.useState(false);
  React.useEffect(() => {
    if (!snack) return;
    setVisible(true);
    const t = setTimeout(() => setVisible(false), 3600);
    return () => clearTimeout(t);
  }, [snack]);
  if (!snack || !visible) return <></>;
  return (
    <div
      className="fixed bottom-7 left-1/2 z-[70] flex h-[var(--fg-status-h)] -translate-x-1/2 items-center gap-4 rounded-[var(--fg-radius)] py-0 pl-3 pr-1.5 text-[length:var(--fg-body-size)]"
      role="status"
      style={{ background: "var(--fg-text)", color: "var(--fg-canvas)", boxShadow: "var(--fg-shadow-menu)" }}
    >
      <span className="max-w-[60vw] truncate">{snack.msg}</span>
      <button
        onClick={() => setVisible(false)}
        className="m3-focus px-2 font-semibold"
        style={{ color: "var(--fg-accent)" }}
      >
        Dismiss
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- overflow menu

export interface MenuItem {
  label: string;
  icon?: string;
  kbd?: string;
  danger?: boolean;
  /** Why the command is unavailable right now; the item shows disabled with this as its tooltip. */
  disabled?: string;
  /** Shows a check before the label (a toggle that is on). */
  checked?: boolean;
  run?: () => void;
}

function OverflowMenuImpl({ label, items, size = "sm" }: {
  label: string;
  items: Array<MenuItem | "sep">;
  size?: keyof typeof iconButtonSizes;
}): React.JSX.Element {
  const [open, setOpen] = React.useState(false);
  return (
    <span className="relative inline-flex">
      <IconButton label={label} size={size} onClick={() => setOpen((v) => !v)} title={label}>
        <MIcon name="more_vert" size={16} />
      </IconButton>
      {open && (
        <>
          <span className="fixed inset-0 z-40" onClick={() => setOpen(false)} aria-hidden="true" />
          <menu
            className="absolute right-0 top-7 z-50 min-w-48 rounded-[var(--fg-radius)] p-1"
            style={{ background: "var(--fg-toolbar)", border: "1px solid var(--fg-line)", boxShadow: "var(--fg-shadow-menu)" }}
            aria-label={label}
          >
            {items.map((it, i) => {
              if (it === "sep") {
                return <li key={`sep-${i}`} className="list-none" style={{ borderTop: "1px solid var(--fg-line-soft)", margin: "3px 2px" }} />;
              }
              const run = it.run ?? (() => undefined);
              return (
                <li key={it.label} className="list-none">
                  <button
                    disabled={it.disabled !== undefined}
                    title={it.disabled !== undefined ? `${it.label} — ${it.disabled}` : undefined}
                    onClick={() => {
                      setOpen(false);
                      run();
                    }}
                    className="m3-focus flex w-full items-center gap-2 rounded-[var(--fg-radius-chip)] px-2 py-1 text-left text-[length:var(--fg-body-size)] hover:bg-[var(--fg-hover)]"
                    style={{ color: it.danger ? "var(--fg-bad)" : "var(--fg-text)", opacity: it.disabled !== undefined ? 0.5 : undefined }}
                  >
                    {it.icon && (
                      <span style={{ color: "var(--fg-text-dim)" }}>
                        <MIcon name={it.icon} size={15} />
                      </span>
                    )}
                    {it.checked !== undefined && <span aria-hidden="true" className="w-3">{it.checked ? "✓" : ""}</span>}
                    {it.label}
                    {it.kbd && (
                      <kbd className="ml-auto rounded-[var(--fg-radius-chip)] border px-1 font-mono text-[length:var(--fg-data-size)]" style={{ borderColor: "var(--fg-line-soft)", color: "var(--fg-text-faint)" }}>
                        {it.kbd}
                      </kbd>
                    )}
                  </button>
                </li>
              );
            })}
          </menu>
        </>
      )}
    </span>
  );
}

// ---------------------------------------------------------------- tree row

/** Drill-down outliner row: chevron, icon, label, hover ⋯ menu, indent. */
function TreeItemImpl({ icon, label, trailing, depth = 0, expanded, onToggle, hasKids, menu, selected, onPick, mono = false }: {
  icon: string;
  label: string;
  trailing?: string;
  depth?: number;
  expanded?: boolean;
  onToggle?: () => void;
  hasKids?: boolean;
  menu?: Array<MenuItem | "sep">;
  selected?: boolean;
  onPick?: () => void;
  mono?: boolean;
}): React.JSX.Element {
  return (
    <div
      className={`group flex h-[22px] items-center gap-1 rounded-[var(--fg-radius-chip)] pr-1 ${mono ? "font-mono text-[length:var(--fg-data-size)]" : "text-[length:var(--fg-body-size)]"}`}
      style={{
        paddingLeft: 6 + depth * 12,
        background: selected ? "var(--fg-accent-wash)" : undefined,
        color: selected ? "var(--fg-accent-text)" : "var(--fg-text)",
      }}
    >
      {hasKids ? (
        <button
          onClick={onToggle}
          aria-expanded={expanded}
          aria-label={expanded ? `Collapse ${label}` : `Expand ${label}`}
          className="m3-focus grid h-[18px] w-[18px] flex-none place-items-center rounded-[var(--fg-radius-chip)]"
        >
          <span style={{ transform: expanded ? "rotate(90deg)" : undefined, display: "inline-flex" }}>
            <MIcon name="chevron_right" size={14} />
          </span>
        </button>
      ) : (
        <span className="w-[18px] flex-none" />
      )}
      <button
        onClick={onPick ?? onToggle}
        title={label}
        className="m3-focus flex min-w-0 flex-1 items-center gap-1.5 rounded-[var(--fg-radius-chip)] py-0 text-left"
      >
        <span style={{ color: selected ? undefined : "var(--fg-text-dim)" }}>
          <MIcon name={icon} size={15} />
        </span>
        <span className="truncate">{label}</span>
        {trailing && (
          <span className="ml-auto flex-none font-mono text-[length:var(--fg-data-size)]" style={{ color: "var(--fg-text-faint)" }}>
            {trailing}
          </span>
        )}
      </button>
      {menu && (
        <span className="flex-none opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <OverflowMenu label={`${label} actions`} items={menu} size="sm" />
        </span>
      )}
    </div>
  );
}

// ------------------------------------------------------- data-driven tree

/**
 * A whole outliner from data. Rows, expand state and highlight come from
 * the scope-tree helpers; view code supplies only the node list, what a
 * pick means, and the row menu. View-specific node fields ride along via
 * `T extends ScopeNode` (e.g. a selection kind per row).
 */
export function ScopeTree<T extends ScopeNode>({ nodes, open, selected, onToggle, onPick, menuFor }: {
  nodes: readonly T[];
  open: readonly string[];
  selected: string | null;
  onToggle: (id: string) => void;
  onPick: (node: T) => void;
  menuFor?: (node: T) => Array<MenuItem | "sep">;
}): React.JSX.Element {
  const visible = React.useMemo(() => flattenVisible(nodes, open), [nodes, open]);
  return (
    <>
      {visible.map(({ node, depth, hasKids }) => {
        const full = node as T;
        return (
          <TreeItem
            key={node.id}
            icon={node.icon ?? "chevron_right"}
            label={node.label}
            trailing={node.trailing}
            depth={depth}
            mono={node.mono}
            hasKids={hasKids}
            expanded={open.includes(node.id)}
            onToggle={() => onToggle(node.id)}
            selected={selected === node.id}
            onPick={() => onPick(full)}
            menu={menuFor?.(full)}
          />
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------- local prefs

/** useState persisted to localStorage (UI prefs only: widths, layouts). */
export function useLocalStorage<T>(key: string, initial: T): [T, (next: T | ((prev: T) => T)) => void] {
  const [value, setValue] = React.useState<T>(() => {
    try {
      const raw = window.localStorage.getItem(key);
      return raw !== null ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  const set = React.useCallback((next: T | ((prev: T) => T)) => {
    setValue((prev) => {
      const v = typeof next === "function" ? (next as (prev: T) => T)(prev) : next;
      try {
        window.localStorage.setItem(key, JSON.stringify(v));
      } catch {
        /* private mode: prefs stay in memory */
      }
      return v;
    });
  }, [key]);
  return [value, set];
}

// ---------------------------------------------------------------- KV table

function KvTableImpl({
  rows,
}: {
  rows: Array<{ key: string; value: string }>;
}): React.JSX.Element {
  return (
    <table className="w-full text-[length:var(--fg-data-size)]">
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className="border-b border-[var(--fg-line-soft)] last:border-0">
            <td className="py-0.5 pr-3 font-mono text-[var(--fg-text-dim)]">{r.key}</td>
            <td className="py-0.5 font-mono text-right break-all">{r.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// Memoized primitives (react-best-practices: rerender-memo).
export const Button = React.memo(ButtonImpl);
Button.displayName = "Button";
export const Input = React.memo(InputImpl);
Input.displayName = "Input";
export const NumberInput = React.memo(NumberInputImpl);
NumberInput.displayName = "NumberInput";
export const Select = React.memo(SelectImpl);
Select.displayName = "Select";
export const Badge = React.memo(BadgeImpl);
Badge.displayName = "Badge";
export const MIcon = React.memo(MIconImpl);
MIcon.displayName = "MIcon";
export const IconButton = React.memo(IconButtonImpl);
IconButton.displayName = "IconButton";
export const OverflowMenu = React.memo(OverflowMenuImpl);
OverflowMenu.displayName = "OverflowMenu";
export const TreeItem = React.memo(TreeItemImpl);
TreeItem.displayName = "TreeItem";
export const KvTable = React.memo(KvTableImpl);
KvTable.displayName = "KvTable";
export const Card = React.memo(CardImpl);
Card.displayName = "Card";
export const CardHeader = React.memo(CardHeaderImpl);
CardHeader.displayName = "CardHeader";
export const CardContent = React.memo(CardContentImpl);
CardContent.displayName = "CardContent";
export const Label = React.memo(LabelImpl);
Label.displayName = "Label";
export const SnackbarHost = React.memo(SnackbarHostImpl);
SnackbarHost.displayName = "SnackbarHost";
