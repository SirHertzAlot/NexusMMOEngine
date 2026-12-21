/**
 * How the MCP server reaches the running editor (MCP1): its loopback HTTP
 * API, the same routes the editor's own panels call. The editor owns the
 * play-mode server, so the MCP server asks it rather than spawning one.
 *
 * node:http, not fetch: the editor's playtest route answers only when the
 * run ends, and fetch gives up on any reply whose headers take longer than
 * five minutes. A request here waits as long as its caller says.
 */

import { request } from "node:http";
import type { EditorMcpOptions } from "./server.js";

/** Nothing answers at the editor's address. */
export class EditorUnreachable extends Error {
  constructor(url: string, cause: unknown) {
    super(
      `the editor is not answering at ${url} (${(cause as Error)?.message ?? String(cause)}). ` +
        "Start it with `npm run dev --workspace apps/editor` (or `npm start -- --dev`), or set MMO_EDITOR_URL to where it runs.",
    );
    this.name = "EditorUnreachable";
  }
}

/** The editor took the request and has not answered in time: it may still finish. */
export class EditorStillWorking extends Error {
  constructor(path: string, timeoutMs: number) {
    super(`the editor is still working on ${path} after ${Math.round(timeoutMs / 1000)} s; it may still finish — check its status again shortly`);
    this.name = "EditorStillWorking";
  }
}

export interface EditorReply {
  status: number;
  body: unknown;
}

const NOT_THERE = new Set(["ECONNREFUSED", "ENOTFOUND", "EHOSTUNREACH", "EADDRNOTAVAIL", "ENETUNREACH"]);

/** One request to the editor. `timeoutMs: null` waits as long as the editor takes (a playtest run). */
export function editorRequest(opts: EditorMcpOptions, method: "GET" | "POST", path: string, timeoutMs: number | null = 5000): Promise<EditorReply> {
  const url = new URL(path, opts.editorUrl);
  return new Promise<EditorReply>((resolve, reject) => {
    let timedOut = false;
    const req = request(url, { method }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (text += chunk));
      res.on("end", () => {
        let body: unknown = text;
        try {
          body = JSON.parse(text) as unknown;
        } catch {
          /* a non-JSON answer is passed on as text */
        }
        resolve({ status: res.statusCode ?? 0, body });
      });
      res.on("error", reject);
    });
    const timer = timeoutMs === null ? null : setTimeout(() => {
      timedOut = true;
      req.destroy();
    }, timeoutMs);
    req.on("error", (e: NodeJS.ErrnoException) => {
      if (timedOut) reject(new EditorStillWorking(path, timeoutMs ?? 0));
      else if (e.code && NOT_THERE.has(e.code)) reject(new EditorUnreachable(opts.editorUrl, e));
      else reject(new Error(`the editor dropped ${path} before answering (${e.message})`));
    });
    req.on("close", () => {
      if (timer) clearTimeout(timer);
    });
    req.end();
  });
}
