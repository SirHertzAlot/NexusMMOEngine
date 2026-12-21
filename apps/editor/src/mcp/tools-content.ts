/**
 * Look and Change tools of the editor MCP server (MCP1): read what the game
 * is made of, and save it through the editor's own validation.
 */

import { relative, sep } from "node:path";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { collectProblems } from "../problems-host.js";
import { buildCatalog } from "../content-catalog.js";
import { CATALOG_KINDS } from "../content-catalog-types.js";
import { readEcsGraphSlice } from "../graph-host.js";
import { DOC_KINDS, DOCUMENT_KINDS, saveGuarded, versionOf } from "./documents.js";
import { errorResult, jsonResult } from "./results.js";
import type { EditorMcpOptions } from "./server.js";

const kindSchema = z.enum(DOC_KINDS);

/** A thrown host error as a tool reply: its message, its issues, and whether it was a version conflict. */
export function failure(e: unknown): ReturnType<typeof errorResult> {
  const err = e as Error & { status?: number; issues?: unknown[] };
  const extra: Record<string, unknown> = {};
  if (err.issues) extra.issues = err.issues;
  if (err.status === 409) extra.conflict = true;
  return errorResult(err.message ?? String(e), extra);
}

export function registerContentTools(server: McpServer, opts: EditorMcpOptions): void {
  const repo = opts.repoRoot;
  const repoRel = (file: string): string => relative(repo, file).split(sep).join("/");

  server.registerTool(
    "list_documents",
    {
      description: "List the documents an agent can read and save, by kind (scene, rules, gameplay, prefab, playtest), with what each kind is and where it lives.",
      inputSchema: { kind: kindSchema.optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ kind }) => {
      try {
        const kinds = await Promise.all(
          (kind ? [kind] : [...DOC_KINDS]).map(async (k) => ({ kind: k, describe: DOCUMENT_KINDS[k].describe, names: await DOCUMENT_KINDS[k].list(repo) })),
        );
        return jsonResult({ kinds });
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "read_document",
    {
      description: "Read one document. Returns its content and its `version`; pass that version back to save_document so a save never overwrites a change you have not seen.",
      inputSchema: { kind: kindSchema, name: z.string() },
      annotations: { readOnlyHint: true },
    },
    async ({ kind, name }) => {
      try {
        const doc = DOCUMENT_KINDS[kind];
        const file = doc.file(repo, name);
        const content = await doc.read(repo, name);
        return jsonResult({ kind, name, file: repoRel(file), version: versionOf(file), content });
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "save_document",
    {
      description:
        "Save a document through the editor's own validation. A new document: omit `version` or pass \"absent\". An existing one: pass the `version` read_document returned. " +
        "A refusal writes nothing and lists every issue; a conflict (`conflict: true`) means the file changed since you read it — read it again. There is no delete or rename.",
      inputSchema: { kind: kindSchema, name: z.string(), content: z.unknown(), version: z.string().optional() },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async ({ kind, name, content, version }) => {
      let doc = content;
      if (typeof doc === "string") {
        try {
          doc = JSON.parse(doc) as unknown;
        } catch (e) {
          return errorResult(`content is not valid JSON: ${(e as Error).message}`);
        }
      }
      if (doc === undefined) return errorResult("content is required");
      try {
        const out = await saveGuarded(repo, kind, name, doc, version);
        return jsonResult({ saved: repoRel(DOCUMENT_KINDS[kind].file(repo, name)), version: out.version });
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "list_problems",
    {
      description: "Every problem the editor's Problems panel would show: invalid rules, scenes, quests and the rest, each with its file and message.",
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        return jsonResult({ problems: await collectProblems(repo) });
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "content_catalog",
    {
      description: "Every species, creature, item, prefab, PICG asset, scene and quest the game knows, by kind and id.",
      inputSchema: { kind: z.enum(CATALOG_KINDS).optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ kind }) => {
      try {
        const catalog = await buildCatalog(repo);
        const entries = catalog.entries.filter((e) => !kind || e.kind === kind).map(({ kind: k, id, label, detail }) => ({ kind: k, id, label, detail }));
        return jsonResult({ entries, notes: catalog.notes });
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "ecs_graph",
    {
      description: "The engine's ECS graph: systems, components and how they connect, each node with its source file:line. Core nodes by default; `objectId` adds one object's instantiations; `full` returns everything.",
      inputSchema: { objectId: z.string().optional(), full: z.boolean().optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ objectId, full }) => {
      try {
        return jsonResult(readEcsGraphSlice(repo, { objectId: objectId ?? null, full: full ?? false }));
      } catch (e) {
        return failure(e);
      }
    },
  );
}
