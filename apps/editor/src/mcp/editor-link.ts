/**
 * How the MCP server reaches the running editor (EM1): its loopback HTTP
 * API, the same routes the editor's own panels call. The editor owns the
 * play-mode server, so the MCP server asks it rather than spawning one.
 */

import type { EditorMcpOptions } from "./server.js";

export class EditorUnreachable extends Error {
  constructor(url: string, cause: unknown) {
    super(
      `the editor is not answering at ${url} (${(cause as Error)?.message ?? String(cause)}). ` +
        "Start it with `npm run dev --workspace apps/editor` (or `npm start`), or set MMO_EDITOR_URL to where it runs.",
    );
    this.name = "EditorUnreachable";
  }
}

export interface EditorReply {
  status: number;
  body: unknown;
}

/** One request to the editor. `timeoutMs: null` waits as long as the editor takes (a playtest run). */
export async function editorRequest(
  opts: EditorMcpOptions,
  method: "GET" | "POST",
  path: string,
  timeoutMs: number | null = 5000,
): Promise<EditorReply> {
  const doFetch = opts.fetchImpl ?? fetch;
  const url = new URL(path, opts.editorUrl).href;
  let res: Response;
  try {
    res = await doFetch(url, { method, signal: timeoutMs === null ? undefined : AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new EditorUnreachable(opts.editorUrl, e);
  }
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text) as unknown;
  } catch {
    /* a non-JSON answer is passed on as text */
  }
  return { status: res.status, body };
}
