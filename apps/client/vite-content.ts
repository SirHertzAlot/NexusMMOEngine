/**
 * Dev-only: serve the content files the client reads at run time
 * (`content/ui/hud.json`, `content/animation/clips.json`) at /content/*,
 * so an edit saved from the editor shows on the next load.
 *
 * Only the listed folders and files, and only `.json`, so the rest of
 * content/ (quests, rules, dungeons) is not exposed; dev server only, like
 * vite-local-assets.
 *
 * **A URL the client fetches has to be on one of these two lists or it 404s
 * and the client quietly uses its fallback.** `EB7` shipped exactly that
 * bug: `content/character-creation.json` is a file at the top of content/,
 * not inside a served folder, so every dev client drew the engine's default
 * choices while the server validated against the game's file — a character
 * screen offering what the server would refuse. `test/client-content.test.ts`
 * holds each URL the client reads against this rule.
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, normalize, relative, resolve } from "node:path";
import type { Plugin } from "vite";

export const SERVED_CONTENT = ["ui", "animation", "combat"] as const;

/** Single files at the top of content/, which belong to no served folder. */
export const SERVED_CONTENT_FILES = ["character-creation.json"] as const;

/**
 * Whether `/content/<rel>` may be served, `rel` being the path under
 * content/ as the request spells it. Pure, so the rule can be tested
 * against the URLs the client actually fetches.
 */
export function servesContent(rel: string): boolean {
  if (rel.startsWith("..") || isAbsolute(rel) || !rel.endsWith(".json")) return false;
  const parts = rel.split(/[\\/]/);
  if (parts.length === 1) return (SERVED_CONTENT_FILES as readonly string[]).includes(parts[0]);
  return (SERVED_CONTENT as readonly string[]).includes(parts[0]);
}

export function clientContent(contentRoot: string): Plugin {
  const root = resolve(contentRoot);
  return {
    name: "mmo-client-content",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        if (!url.pathname.startsWith("/content/")) return next();
        const file = normalize(join(root, decodeURIComponent(url.pathname.slice("/content/".length))));
        const rel = relative(root, file);
        if (!servesContent(rel) || !existsSync(file) || !statSync(file).isFile()) {
          res.statusCode = 404;
          res.setHeader("Content-Type", "text/plain");
          res.end("not found");
          return;
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        res.end(readFileSync(file));
      });
    },
  };
}
