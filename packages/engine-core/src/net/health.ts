/**
 * GET /health for deploy health checks (EA19): 200 "ok", claimed.
 * Everything else returns false so it composes with the webrpc and
 * other handlers mounted on the game port.
 */
import type { HttpHandler, HttpRequest, HttpResponse } from "./transport.js";

export interface HealthHttpOptions {
  /**
   * A module's own Prometheus exposition, mounted at the path it names
   * (`ES6a`). This used to be `renderCivicMetrics`, mounted at a
   * `/metrics/civic` the engine's net layer had written into it — one
   * game's word in the engine's HTTP surface. The path comes from whoever
   * publishes the gauges now, so `/metrics/civic` still answers for the
   * server that asks for it.
   */
  metrics?: { readonly path: string; render(): string };
}

/**
 * Create an HTTP handler serving `GET /health` and, when a module published
 * gauges, its metrics path. Everything else returns `false` so it composes
 * with WebRPC and other gateway HTTP handlers.
 */
export function makeHealthHttpHandler(opts?: HealthHttpOptions): HttpHandler {
  return (req: HttpRequest, res: HttpResponse): boolean => {
    if (req.method !== "GET") return false;
    const path = req.url.split("?", 1)[0];
    if (path === "/health") {
      res.send(200, { "content-type": "text/plain" }, "ok");
      return true;
    }
    if (opts?.metrics && path === opts.metrics.path) {
      res.send(200, { "content-type": "text/plain; version=0.0.4" }, opts.metrics.render());
      return true;
    }
    return false;
  };
}

export const healthHttpHandler: HttpHandler = makeHealthHttpHandler();
