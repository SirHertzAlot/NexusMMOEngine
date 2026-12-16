/**
 * The inspector — the right edge of the one screen (slice EP3).
 *
 * The reference UI's own right pane, over our document: what the
 * selected game object is called, where it is, which components it
 * carries, and the fields of each one. Every field writes through the
 * scene session, so a change is in the document immediately and in the
 * file when it is saved — the same route the outliner's create uses.
 *
 * The component rows are drawn from `COMPONENTS`, the engine's own
 * registry, which is why there is no per-component code here: a module
 * that registers a component gets an inspector for it with no change to
 * this file. That was true of the old details form too, and it is the
 * one idea from it worth keeping.
 */

import * as React from "react";
import { COMPONENTS, type SceneNode } from "@mmo-engine/scene";
import { Button, IconButton, Input, MIcon, NumberInput, Select } from "./components.js";
import { componentChoices, kindChoices } from "./new-object.js";
import type { SceneSession } from "./scene-session.js";
import { widgetsForNode } from "./widget-catalogue.js";

/** Components the registry knows and this node does not carry yet. */
export function addableComponents(node: SceneNode): Array<{ name: string; label: string }> {
  const have = new Set(Object.keys(node.components ?? {}));
  return componentChoices()
    .filter((c) => !have.has(c.name))
    .map(({ name, label }) => ({ name, label }));
}

export function Row({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex items-center gap-2">
      <span
        className="w-[68px] flex-none font-mono text-[9px] uppercase tracking-[0.14em]"
        style={{ color: "var(--fg-text-faint)" }}
      >
        {label}
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-1.5">{children}</span>
    </div>
  );
}

export function Vector({ label, value, onAxis }: {
  label: string;
  value: readonly [number, number, number];
  onAxis: (axis: 0 | 1 | 2, next: number) => void;
}): React.JSX.Element {
  return (
    <Row label={label}>
      {([0, 1, 2] as const).map((axis) => (
        <NumberInput
          key={axis}
          aria-label={`${label} ${"XYZ"[axis]}`}
          step={0.05}
          value={value[axis]}
          onChange={(next) => Number.isFinite(next) && onAxis(axis, next)}
        />
      ))}
    </Row>
  );
}

function Section({ title, children, action }: {
  title: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}): React.JSX.Element {
  return (
    <section className="flex flex-col gap-1.5 border-b px-2.5 py-2.5" style={{ borderColor: "var(--fg-line)" }}>
      <header className="flex items-center gap-2">
        <h3
          className="font-mono text-[9px] uppercase tracking-[0.18em]"
          style={{ color: "var(--fg-text-faint)" }}
        >
          {title}
        </h3>
        {action !== undefined && <span className="ml-auto flex-none">{action}</span>}
      </header>
      {children}
    </section>
  );
}

/** The panel's own title row, as the reference draws it. */
function Head({ subject }: { subject: string }): React.JSX.Element {
  return (
    <div
      className="flex h-10 flex-none items-center justify-between border-b px-3"
      style={{ borderColor: "var(--fg-line)" }}
    >
      <span className="flex items-center gap-2">
        <MIcon name="tune" size={14} />
        <span className="text-[10px] font-semibold uppercase tracking-[0.18em]" style={{ color: "var(--fg-text)" }}>
          Inspector
        </span>
      </span>
      <span className="truncate font-mono text-[9px] uppercase tracking-[0.12em]" style={{ color: "var(--fg-text-faint)" }}>
        {subject}
      </span>
    </div>
  );
}

export function SceneInspector({ session, onModule, playing = false }: {
  session: SceneSession;
  /** Open a contextual widget for the selection (the reference's module chips). */
  onModule: (widgetId: string) => void;
  /** Play mode: the panel still draws, but nothing in it may be edited. */
  playing?: boolean;
}): React.JSX.Element {
  const node = session.node;
  if (node === undefined) {
    return (
      <div className="flex h-full min-h-0 flex-col" data-fg="inspector">
        <Head subject="no selection" />
        <div className="flex flex-1 flex-col items-center justify-center gap-1.5 p-4 text-center" data-fg="inspector-empty">
        <MIcon name="ads_click" size={18} />
        <p className="text-[length:var(--fg-body-size)]" style={{ color: "var(--fg-text-dim)" }}>
          Nothing selected
        </p>
        <p className="font-mono text-[9px]" style={{ color: "var(--fg-text-faint)" }}>
          Pick an object in the outliner or the viewport.
        </p>
        </div>
      </div>
    );
  }

  const transform = node.transform ?? {};
  const components = Object.entries(node.components ?? {});
  const addable = addableComponents(node);

  return (
    <div className="flex h-full min-h-0 flex-col" data-fg="inspector">
      <Head subject={node.name ?? node.id} />
      {playing && (
        <p
          className="flex-none px-3 py-2 text-[11px] font-medium"
          style={{ background: "var(--fg-accent-wash)", color: "var(--fg-accent-text)" }}
        >
          Playing — the inspector is read-only until play stops.
        </p>
      )}
      <div className="m3-scroll min-h-0 flex-1 overflow-auto">
      <Section title="Object">
        <Row label="Name">
          <Input
            aria-label="Object name"
            value={node.name ?? ""}
            placeholder={node.id}
            onChange={(e) => session.setProp(node.id, "name", e.target.value)}
          />
        </Row>
        <Row label="Id">
          <span className="truncate font-mono text-[length:var(--fg-data-size)]" style={{ color: "var(--fg-text-dim)" }}>
            {node.id}
          </span>
        </Row>
        <Row label="Kind">
          <Select
            size="sm"
            aria-label="Node kind"
            value={node.kind ?? "group"}
            onChange={(e) => session.setProp(node.id, "kind", e.target.value)}
          >
            {kindChoices().map((kind) => (
              <option key={kind} value={kind}>
                {kind}
              </option>
            ))}
          </Select>
        </Row>
        {(node.kind === "prefab" || node.prefab !== undefined) && (
          <Row label="Prefab">
            <Input
              aria-label="Prefab"
              value={node.prefab ?? ""}
              onChange={(e) => session.setProp(node.id, "prefab", e.target.value === "" ? undefined : e.target.value)}
            />
          </Row>
        )}
      </Section>

      <Section title="Transform">
        <Vector
          label="Position"
          value={(transform.position ?? [0, 0, 0]) as [number, number, number]}
          onAxis={(axis, next) => session.setPosition(node.id, axis, next)}
        />
        <Vector
          label="Rotation"
          value={(transform.rotation ?? [0, 0, 0]) as [number, number, number]}
          onAxis={(axis, next) => session.setRotation(node.id, axis, next)}
        />
        <Vector
          label="Scale"
          value={(transform.scale ?? [1, 1, 1]) as [number, number, number]}
          onAxis={(axis, next) => session.setScale(node.id, axis, next)}
        />
      </Section>

      <Section
        title={`Components (${components.length})`}
        action={
          addable.length === 0 ? undefined : (
            <Select
              size="sm"
              aria-label="Add a component"
              value=""
              onChange={(e) => e.target.value !== "" && session.addComponent(node.id, e.target.value)}
            >
              <option value="">Add…</option>
              {addable.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.label}
                </option>
              ))}
            </Select>
          )
        }
      >
        {components.length === 0 ? (
          <p className="font-mono text-[9px]" style={{ color: "var(--fg-text-faint)" }}>
            No components. The engine spawns this as a plain {node.kind ?? "group"}.
          </p>
        ) : (
          components.map(([name, fields]) => (
            <ComponentCard key={name} session={session} nodeId={node.id} name={name} fields={fields} />
          ))
        )}
      </Section>

      <Section title="Modules">
        <div className="flex flex-wrap gap-1.5">
          {widgetsForNode(node).map((widget) => (
            <Button key={widget.id} size="sm" variant="outline" onClick={() => onModule(widget.id)}>
              <MIcon name={widget.icon} size={13} />
              {widget.title}
            </Button>
          ))}
        </div>
      </Section>
      </div>
    </div>
  );
}

/**
 * One component on one object: its label, a remove, and a field per
 * entry of the registry's own spec.
 *
 * Exported because the contextual widget over the viewport shows the
 * same component the same way — the reference opens a module in a modal
 * and edits it in the pane, and both have to be the one editor or they
 * drift the first time a field type is added.
 */
export function ComponentCard({ session, nodeId, name, fields }: {
  session: SceneSession;
  nodeId: string;
  name: string;
  fields: Record<string, unknown>;
}): React.JSX.Element {
  const def = COMPONENTS[name];
  return (
    <div
      data-fg="component"
      className="flex flex-col gap-1.5 rounded-[var(--fg-radius-chip)] border p-1.5"
      style={{ borderColor: "var(--fg-line-soft)", background: "var(--fg-sunken)" }}
    >
      <div className="flex items-center gap-1.5">
        <MIcon name="tune" size={13} />
        <span className="min-w-0 flex-1 truncate text-[length:var(--fg-body-size)]" style={{ color: "var(--fg-text)" }}>
          {def?.label ?? name}
        </span>
        <IconButton label={`Remove ${name}`} size="sm" onClick={() => session.removeComponent(nodeId, name)}>
          <MIcon name="close" size={13} />
        </IconButton>
      </div>
      {Object.entries(fields).map(([field, value]) => {
        const spec = def?.fields[field];
        return (
          <Row key={field} label={field}>
            {spec?.type === "boolean" ? (
              <Button
                size="sm"
                variant={value === true ? "secondary" : "outline"}
                onClick={() => session.setComponentField(nodeId, name, field, !(value === true))}
              >
                {value === true ? "on" : "off"}
              </Button>
            ) : spec?.type === "enum" ? (
              <Select
                size="sm"
                aria-label={`${name} ${field}`}
                value={String(value)}
                onChange={(e) => session.setComponentField(nodeId, name, field, e.target.value)}
              >
                {spec.options.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </Select>
            ) : spec?.type === "number" ? (
              <NumberInput
                aria-label={`${name} ${field}`}
                value={typeof value === "number" ? value : Number(value)}
                onChange={(next) => Number.isFinite(next) && session.setComponentField(nodeId, name, field, next)}
              />
            ) : (
              <Input
                aria-label={`${name} ${field}`}
                value={String(value ?? "")}
                onChange={(e) => session.setComponentField(nodeId, name, field, e.target.value)}
              />
            )}
          </Row>
        );
      })}
    </div>
  );
}
