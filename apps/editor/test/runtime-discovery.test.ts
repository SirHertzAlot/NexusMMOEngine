/**
 * Runtime discovery: what is running on this machine (roadmap EU8).
 *
 * The rule the tests hold is that nothing is identified from a port
 * being open. Every line the panel shows comes from an answer, and a
 * port that answers something we do not recognise says exactly that
 * rather than being counted as a runtime.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import * as React from "react";
import {
  KNOWN_TARGETS,
  attachUrl,
  identify,
  runtimeSummary,
  sortRuntimes,
  type ProbeAnswer,
  type Runtime,
  type RuntimeTarget,
} from "../src/runtime-probe.js";
import { extraTarget, handleRuntimesRoute, probeRuntimes, targetsFor } from "../src/runtime-host.js";
import { ForgeIntegrationsView, integrationRows, runtimeRow } from "../src/ui/forge-integrations.js";
import { FoundRuntimes, discoveryNote, type Discovery } from "../src/ui/found-runtimes.js";

const target = (port: number, path = "/health"): RuntimeTarget => ({ port, path, what: `port ${port}` });
const ok = (body: string, status = 200): ProbeAnswer => ({ status, body });

describe("what an answer means", () => {
  it("plain \"ok\" on the health path is a region gateway, and it can be attached to", () => {
    const r = identify(target(7777), ok("ok"));
    assert.equal(r.role, "region");
    assert.equal(r.attach, "ws://127.0.0.1:7777");
    assert.match(r.detail, /started outside the editor/);
  });

  it("says which one the editor started, because that is the only one it knows for certain", () => {
    assert.match(identify(target(7777), ok("ok"), true).detail, /the region gateway the editor started/);
  });

  it("health as JSON with a core is the edge, and it is not an attach point", () => {
    const r = identify(target(3000), ok('{"core":"up"}'));
    assert.equal(r.role, "edge");
    assert.equal(r.attach, null, "players reach the game through the edge; the editor mirrors the region itself");
    assert.match(r.detail, /the region behind it up/);
  });

  it("repeats the edge's own view when it cannot see the region", () => {
    assert.match(identify(target(3000), ok('{"core":"down"}')).detail, /cannot see the region \(core: down\)/);
  });

  it("HTML is the client's dev server", () => {
    assert.equal(identify(target(5173, "/"), ok("<!doctype html><html><head>")).role, "client");
    assert.equal(identify(target(5173, "/"), ok('<script type="module" src="/@vite/client"></script>')).role, "client");
  });

  it("anything else that answers is something else, and is never attached to", () => {
    const r = identify(target(7777), ok("Grafana"));
    assert.equal(r.role, "other");
    assert.equal(r.attach, null);
    assert.match(r.detail, /not one of ours/);
  });

  it("a non-200 is reported with its status rather than guessed at", () => {
    const r = identify(target(3000), ok("nope", 503));
    assert.equal(r.role, "other");
    assert.match(r.detail, /answered 503/);
  });

  it("no answer is a closed port, which is not a fault", () => {
    const r = identify({ port: 3000, path: "/health", what: "the edge" }, null);
    assert.equal(r.role, "closed");
    assert.equal(r.attach, null);
    assert.match(r.detail, /nothing is listening \(the edge\)/);
  });

  it("the known ports are the ones this project uses", () => {
    assert.deepEqual(KNOWN_TARGETS.map((t) => t.port), [7777, 3000, 5173]);
    assert.equal(attachUrl(7779), "ws://127.0.0.1:7779");
  });
});

describe("the list", () => {
  const found = (port: number, role: Runtime["role"]): Runtime => ({ port, role, detail: "", attach: null, ours: false });

  it("puts what is running first, each group in port order", () => {
    const sorted = sortRuntimes([found(5173, "closed"), found(7777, "region"), found(3000, "closed"), found(4000, "other")]);
    assert.deepEqual(sorted.map((r) => r.port), [4000, 7777, 3000, 5173]);
  });

  it("sums up in one line what is there", () => {
    assert.equal(runtimeSummary([found(7777, "region"), found(3000, "edge"), found(5173, "closed")]), "region on 7777, edge on 3000");
    assert.match(runtimeSummary([found(7777, "closed"), found(3000, "closed")]), /^nothing running on 2 known ports$/);
    assert.equal(runtimeSummary([]), "nothing probed yet");
  });
});

describe("the host asks, and only loopback", () => {
  const deps = (answers: Record<number, ProbeAnswer | null>, ourPort: number | null = null) => ({
    asked: [] as number[],
    ask(t: RuntimeTarget) {
      this.asked.push(t.port);
      return Promise.resolve(Object.prototype.hasOwnProperty.call(answers, t.port) ? answers[t.port] : null);
    },
    ourPort: () => ourPort,
  });

  it("probes every known port and marks the editor's own", async () => {
    const d = deps({ 7777: ok("ok"), 3000: ok('{"core":"up"}') }, 7777);
    const found = await probeRuntimes(d, targetsFor(null));
    assert.deepEqual(d.asked.sort((a, b) => a - b), [3000, 5173, 7777]);
    assert.deepEqual(found.map((r) => [r.port, r.role, r.ours]), [[3000, "edge", false], [7777, "region", true], [5173, "closed", false]]);
  });

  it("takes one more port when asked, and does not repeat a known one", () => {
    assert.deepEqual(targetsFor(extraTarget("7779")).map((t) => t.port), [7777, 3000, 5173, 7779]);
    assert.deepEqual(targetsFor(extraTarget("7777")).map((t) => t.port), [7777, 3000, 5173]);
  });

  it("refuses anything that is not a port number", async () => {
    for (const bad of ["0", "65536", "-1", "7.5", "http://elsewhere/", "七"]) assert.equal(extraTarget(bad), null, bad);
    const reply = await handleRuntimesRoute("GET", "/api/editor/runtimes", "?port=http://elsewhere/", deps({}));
    assert.equal(reply?.status, 400);
    assert.match(JSON.stringify(reply?.body), /is not a port number/);
  });

  it("answers the list and where it looked", async () => {
    const reply = await handleRuntimesRoute("GET", "/api/editor/runtimes", "", deps({ 7777: ok("ok") }));
    assert.equal(reply?.status, 200);
    const body = reply?.body as { ok: boolean; runtimes: Runtime[]; probed: number[] };
    assert.equal(body.ok, true);
    assert.deepEqual(body.probed, [7777, 3000, 5173]);
    assert.equal(body.runtimes[0].role, "region");
  });

  it("serves nothing else, and no writes", async () => {
    assert.equal(await handleRuntimesRoute("GET", "/api/editor/scenes", "", deps({})), null);
    assert.equal((await handleRuntimesRoute("POST", "/api/editor/runtimes", "", deps({})))?.status, 405);
  });
});

describe("the status list shows them", () => {
  const list = (runtimes: Runtime[]) => ({ probed: [7777, 3000, 5173], runtimes });
  const base = { play: "idle" as const, vcs: null, locks: null, graph: null, code: null, blender: null, now: 0 };

  it("gives a found runtime its own row, with the attach where there is one", () => {
    const rows = integrationRows({
      ...base,
      runtimes: list([
        { port: 7777, role: "region", detail: "a region gateway, started outside the editor", attach: "ws://127.0.0.1:7777", ours: false },
        { port: 3000, role: "edge", detail: "the edge, with the region behind it up", attach: null, ours: false },
      ]),
    });
    const region = rows.find((r) => r.id === "runtime-7777");
    assert.equal(region?.label, "Region gateway · 7777");
    assert.equal(region?.attach, "ws://127.0.0.1:7777");
    assert.equal(rows.find((r) => r.id === "runtime-3000")?.attach, undefined, "the edge has nothing to attach to");
  });

  it("says where it looked when nothing is running, rather than saying nothing", () => {
    const rows = integrationRows({ ...base, runtimes: list([{ port: 7777, role: "closed", detail: "", attach: null, ours: false }]) });
    const row = rows.find((r) => r.id === "runtimes");
    assert.equal(row?.state, "absent");
    assert.match(row?.detail ?? "", /nothing running on 1 known port \(7777, 3000, 5173\)/);
  });

  it("says when it has not looked at all, rather than reading as healthy", () => {
    const row = integrationRows({ ...base, runtimes: null }).find((r) => r.id === "runtimes");
    assert.equal(row?.state, "absent");
    assert.match(row?.detail ?? "", /not looked for/);
  });

  it("stays a read-out: the rows are shown, the attaching happens where a URL is used", () => {
    const html = renderToStaticMarkup(
      React.createElement(ForgeIntegrationsView, {
        rows: [
          runtimeRow({ port: 7777, role: "region", detail: "a region gateway", attach: "ws://127.0.0.1:7777", ours: false }),
          runtimeRow({ port: 3000, role: "edge", detail: "the edge", attach: null, ours: false }),
        ],
      }),
    );
    assert.match(html, /Region gateway · 7777/);
    assert.match(html, /Edge · 3000/);
    assert.doesNotMatch(html, /<button/i, "the status list acts on nothing");
  });
});

describe("the connect form offers what it found", () => {
  const found = (runtimes: Runtime[], probed = [7777, 3000, 5173], failed = false): Discovery => ({ runtimes, probed, failed });
  const region: Runtime = { port: 7777, role: "region", detail: "a region gateway", attach: "ws://127.0.0.1:7777", ours: true };
  const edge: Runtime = { port: 3000, role: "edge", detail: "the edge, with the region behind it up", attach: null, ours: false };

  it("offers only what speaks the game channel", () => {
    const html = renderToStaticMarkup(React.createElement(FoundRuntimes, { found: found([region, edge]), onUse: () => {} }));
    assert.match(html, /data-testid="use-runtime-7777"/);
    assert.ok(!html.includes('data-testid="use-runtime-3000"'), "the edge is not an attach point");
    assert.match(html, /started by the editor/);
    assert.match(html, /Found on this machine/);
  });

  it("fills the field in rather than connecting", () => {
    let used: string | null = null;
    // The button's own handler is what the panel passes through to setUrl.
    const el = React.createElement(FoundRuntimes, { found: found([region]), onUse: (u: string) => (used = u) });
    const props = (el.props as { found: Discovery; onUse: (u: string) => void });
    props.onUse(props.found.runtimes[0].attach as string);
    assert.equal(used, "ws://127.0.0.1:7777");
    assert.match(renderToStaticMarkup(el), /it does not connect/);
  });

  it("says what it found when none of it can be attached to", () => {
    assert.match(discoveryNote(found([edge])), /Nothing on 7777, 3000, 5173 speaks the game channel \(3000: the edge/);
  });

  it("says nothing is running, and where it looked", () => {
    assert.match(discoveryNote(found([])), /^Nothing is running on 7777, 3000, 5173\. Press Play/);
  });

  it("says discovery itself is unavailable rather than claiming an empty machine", () => {
    assert.match(discoveryNote(found([], [], true)), /^Discovery is unavailable/);
  });

  it("says it is still looking before the first answer", () => {
    assert.match(discoveryNote({ runtimes: [], probed: [], failed: false }), /Looking for runtimes/);
  });
});
