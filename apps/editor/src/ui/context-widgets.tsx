/**
 * The bodies of the contextual widgets (slice EP3).
 *
 * One widget per entry of the catalogue, each one rendering over the
 * viewport in the frame `forge-widgets.tsx` draws. Nothing here is a
 * panel from the old editor: the create form is new, the transform and
 * component widgets are the inspector's own editors shown large over the
 * object they edit, and the script and runtime widgets are the handoff
 * and the discovery the editor already had, with no second route added
 * for either.
 *
 * The widget bodies are deliberately small. A widget that grows into a
 * workspace is the thing this slice removed.
 */

import * as React from "react";
import { Button, EmptyState, Input, MIcon, NumberInput, Select } from "./components.js";
import { ComponentCard, Row, Vector } from "./scene-inspector.js";
import { FoundRuntimes, discoveryNote, useDiscovery } from "./found-runtimes.js";
import { OpenInCode } from "./open-in-code.js";
import {
  EMPTY_DRAFT,
  componentChoices,
  draftProblems,
  kindChoices,
  slugify,
  type NewObjectDraft,
} from "./new-object.js";
import { componentOfWidget } from "./widget-catalogue.js";
import type { SceneSession } from "./scene-session.js";

/**
 * The create form — the owner's "create button … define it's core
 * properties via entities".
 *
 * Everything on it is the engine's own vocabulary: the node kinds the
 * document allows and the components the registry carries. Pressing
 * Create writes the node into the open scene and selects it, so the next
 * thing on screen is the new object in the inspector.
 */
export function CreateObject({ session, onDone }: {
  session: SceneSession;
  onDone: () => void;
}): React.JSX.Element {
  const [draft, setDraft] = React.useState<NewObjectDraft>(EMPTY_DRAFT);
  const problems = draftProblems(draft);
  const patch = (next: Partial<NewObjectDraft>): void => setDraft((cur) => ({ ...cur, ...next }));
  const toggle = (name: string): void =>
    patch({
      components: draft.components.includes(name)
        ? draft.components.filter((c) => c !== name)
        : [...draft.components, name],
    });

  const create = (): void => {
    const id = session.create(draft);
    if (id === null) return;
    setDraft(EMPTY_DRAFT);
    onDone();
  };

  return (
    <div className="flex flex-col gap-3" data-fg="create-object">
      <div className="flex flex-col gap-1.5">
        <Row label="Name">
          <Input
            aria-label="Name"
            autoFocus
            placeholder="Arena_Brazier"
            value={draft.name}
            onChange={(e) => patch({ name: e.target.value })}
          />
        </Row>
        <Row label="Id">
          <span className="font-mono text-[length:var(--fg-data-size)]" style={{ color: "var(--fg-text-faint)" }}>
            {slugify(draft.name) || "—"}
          </span>
        </Row>
        <Row label="Kind">
          <Select size="sm" aria-label="Kind" value={draft.kind} onChange={(e) => patch({ kind: e.target.value })}>
            {kindChoices().map((kind) => (
              <option key={kind} value={kind}>
                {kind}
              </option>
            ))}
          </Select>
        </Row>
        {draft.kind === "prefab" && (
          <Row label="Prefab">
            <Input
              aria-label="Prefab"
              placeholder="camps/goblin"
              value={draft.prefab}
              onChange={(e) => patch({ prefab: e.target.value })}
            />
          </Row>
        )}
        <Vector
          label="Position"
          value={draft.position as [number, number, number]}
          onAxis={(axis, next) => {
            const position: [number, number, number] = [draft.position[0], draft.position[1], draft.position[2]];
            position[axis] = next;
            patch({ position });
          }}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <h3 className="font-mono text-[9px] uppercase tracking-[0.18em]" style={{ color: "var(--fg-text-faint)" }}>
          Components
        </h3>
        <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
          {componentChoices().map((choice) => {
            const on = draft.components.includes(choice.name);
            return (
              <Button
                key={choice.name}
                size="sm"
                variant={on ? "secondary" : "outline"}
                aria-pressed={on}
                onClick={() => toggle(choice.name)}
              >
                <MIcon name={on ? "check" : "add"} size={12} />
                {choice.label}
              </Button>
            );
          })}
        </div>
        <p className="font-mono text-[9px]" style={{ color: "var(--fg-text-faint)" }}>
          Each one is added at the defaults the engine's own registry states.
        </p>
      </div>

      <div className="flex items-center gap-2 border-t pt-2" style={{ borderColor: "var(--fg-line)" }}>
        <span className="min-w-0 flex-1 truncate font-mono text-[9px]" style={{ color: problems.length === 0 ? "var(--fg-text-faint)" : "var(--fg-bad)" }}>
          {problems[0] ?? `Writes into ${session.open ?? "the open scene"}.`}
        </span>
        <Button disabled={problems.length > 0 || session.open === null} onClick={create}>
          <MIcon name="add_box" size={14} />
          Create
        </Button>
      </div>
    </div>
  );
}

/** The selected object's transform, shown over the object it moves. */
function TransformWidget({ session }: { session: SceneSession }): React.JSX.Element {
  const node = session.node;
  if (node === undefined) return <EmptyState icon="ads_click" title="Nothing selected" body="Pick an object first." />;
  const t = node.transform ?? {};
  return (
    <div className="flex flex-col gap-2">
      <Vector
        label="Position"
        value={(t.position ?? [0, 0, 0]) as [number, number, number]}
        onAxis={(axis, next) => session.setPosition(node.id, axis, next)}
      />
      <Vector
        label="Rotation"
        value={(t.rotation ?? [0, 0, 0]) as [number, number, number]}
        onAxis={(axis, next) => session.setRotation(node.id, axis, next)}
      />
      <Vector
        label="Scale"
        value={(t.scale ?? [1, 1, 1]) as [number, number, number]}
        onAxis={(axis, next) => session.setScale(node.id, axis, next)}
      />
      <Row label="Uniform">
        <NumberInput
          aria-label="Uniform scale"
          step={0.05}
          value={(t.scale ?? [1, 1, 1])[0]}
          onChange={(next) => {
            if (!Number.isFinite(next)) return;
            session.setScale(node.id, 0, next);
            session.setScale(node.id, 1, next);
            session.setScale(node.id, 2, next);
          }}
        />
      </Row>
    </div>
  );
}

/** Where this object is written, opened in the editor the project uses. */
function ScriptWidget({ session }: { session: SceneSession }): React.JSX.Element {
  const node = session.node;
  if (node === undefined || session.open === null) {
    return <EmptyState icon="ads_click" title="Nothing selected" body="Pick an object first." />;
  }
  const file = `content/scenes/${session.open}.scene.json`;
  return (
    <div className="flex flex-col gap-2">
      <Row label="Document">
        <span className="truncate font-mono text-[length:var(--fg-data-size)]" style={{ color: "var(--fg-text-dim)" }}>
          {file}
        </span>
      </Row>
      <Row label="Node">
        <span className="truncate font-mono text-[length:var(--fg-data-size)]" style={{ color: "var(--fg-text-dim)" }}>
          {node.id}
        </span>
      </Row>
      <div className="flex items-center gap-2">
        <OpenInCode source={file} label="Open the scene in VS Code" />
      </div>
      <p className="font-mono text-[9px]" style={{ color: "var(--fg-text-faint)" }}>
        Systems are code, not scene data: the handoff opens the file this object is written in, and the editor never
        edits source itself.
      </p>
    </div>
  );
}

/** Discovery, unchanged — the same probe the editor has used since EU8. */
function RuntimeWidget(): React.JSX.Element {
  const [again, setAgain] = React.useState(0);
  const found = useDiscovery(true, again);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => setAgain((n) => n + 1)}>
          <MIcon name="refresh" size={13} />
          Scan again
        </Button>
        <span className="font-mono text-[9px]" style={{ color: "var(--fg-text-faint)" }}>
          {discoveryNote(found)}
        </span>
      </div>
      <FoundRuntimes found={found} onUse={(url) => window.open(url, "_blank", "noopener")} />
    </div>
  );
}

/**
 * The body of one widget.
 *
 * Unknown ids render as an empty state rather than nothing: a widget
 * that opens blank is indistinguishable from a broken one, and the
 * catalogue is the only place that decides what exists.
 */
export function WidgetBody({ id, session, onDone }: {
  id: string;
  session: SceneSession;
  onDone: () => void;
}): React.JSX.Element {
  const component = componentOfWidget(id);
  if (component !== null) {
    const node = session.node;
    const fields = node?.components?.[component];
    if (node === undefined || fields === undefined) {
      return <EmptyState icon="tune" title={`${component} is not on this object`} body="It may have been removed." />;
    }
    return <ComponentCard session={session} nodeId={node.id} name={component} fields={fields} />;
  }
  if (id === "create") return <CreateObject session={session} onDone={onDone} />;
  if (id === "transform") return <TransformWidget session={session} />;
  if (id === "script") return <ScriptWidget session={session} />;
  if (id === "runtime") return <RuntimeWidget />;
  return <EmptyState icon="help" title={`No widget is registered as "${id}"`} body="Nothing opens it any more." />;
}
