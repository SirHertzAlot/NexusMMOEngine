/**
 * MCP Run tools (MCP1) against a stand-in editor on loopback: the login
 * never reaches the agent, a missing editor is a clear error, playtests
 * start and are polled, one at a time, and a bad name never leaves.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createEditorMcpServer } from "../src/mcp/server.js";
import { editorRequest } from "../src/mcp/editor-link.js";

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

async function fakeEditor(handler: Handler): Promise<{ url: string; seen: string[]; close(): Promise<void> }> {
  const seen: string[] = [];
  const server = createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    handler(req, res);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, seen, close: () => new Promise((r) => server.close(() => r())) };
}

const json = (res: ServerResponse, body: unknown): void => {
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

async function connect(editorUrl: string): Promise<Client> {
  const server = createEditorMcpServer({ repoRoot: process.cwd(), editorUrl });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

type Reply = { isError?: boolean; body: Record<string, unknown> };
async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<Reply> {
  const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
  return { isError: r.isError, body: JSON.parse(r.content[0].text) as Record<string, unknown> };
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe("MCP run tools", () => {
  it("play_mode_status never hands the login to the agent", async () => {
    const ed = await fakeEditor((_req, res) => json(res, { running: true, pid: 7, port: 7777, url: "ws://x", username: "u", password: "p" }));
    const client = await connect(ed.url);
    try {
      const r = await call(client, "play_mode_status");
      assert.ok(!r.isError);
      assert.equal(r.body.running, true);
      assert.equal(r.body.username, undefined);
      assert.equal(r.body.password, undefined);
      assert.deepEqual(ed.seen, ["GET /api/editor/server/status"]);
    } finally {
      await client.close();
      await ed.close();
    }
  });

  it("play_mode_start never hands the login to the agent either", async () => {
    const ed = await fakeEditor((_req, res) =>
      json(res, { ok: true, pid: 7, port: 7777, url: "ws://x", username: "u", password: "p", loadUsers: ["u-load1"], loadPassword: "q" }),
    );
    const client = await connect(ed.url);
    try {
      const r = await call(client, "play_mode_start");
      assert.ok(!r.isError);
      assert.equal(r.body.port, 7777);
      for (const secret of ["username", "password", "loadUsers", "loadPassword"]) assert.equal(r.body[secret], undefined, secret);
      assert.ok(!JSON.stringify(r.body).includes("u-load1"));
    } finally {
      await client.close();
      await ed.close();
    }
  });

  it("start and stop go to the editor's own routes", async () => {
    const ed = await fakeEditor((_req, res) => json(res, { ok: true }));
    const client = await connect(ed.url);
    try {
      assert.ok(!(await call(client, "play_mode_start")).isError);
      assert.ok(!(await call(client, "play_mode_stop")).isError);
      assert.deepEqual(ed.seen, ["POST /api/editor/server/start", "POST /api/editor/server/stop"]);
    } finally {
      await client.close();
      await ed.close();
    }
  });

  it("says how to start the editor when nothing answers", async () => {
    const ed = await fakeEditor((_req, res) => json(res, {}));
    const url = ed.url;
    await ed.close();
    const client = await connect(url);
    try {
      const t0 = Date.now();
      const r = await call(client, "play_mode_status");
      assert.equal(r.isError, true);
      assert.match(String(r.body.error), /npm run dev --workspace apps\/editor/);
      assert.match(String(r.body.error), /MMO_EDITOR_URL/);
      assert.ok(Date.now() - t0 < 5000);
    } finally {
      await client.close();
    }
  });

  it("run_playtest starts a run, status reports it running and then its result", async () => {
    const ed = await fakeEditor((req, res) => {
      if (req.url === "/api/editor/playtests/smoke/run") {
        setTimeout(() => json(res, { ok: true, run: { id: "smoke-1", scenario: "smoke", ok: true, ticks: 150 } }), 300);
      } else json(res, { ok: true, scenarios: [] });
    });
    const client = await connect(ed.url);
    try {
      const started = await call(client, "run_playtest", { name: "smoke" });
      assert.ok(!started.isError, JSON.stringify(started.body));
      assert.equal(started.body.started, "smoke");
      assert.equal((await call(client, "playtest_status", { name: "smoke" })).body.running, true);
      const second = await call(client, "run_playtest", { name: "smoke" });
      assert.equal(second.isError, true);
      assert.match(String(second.body.error), /already running/);
      await sleep(500);
      const done = await call(client, "playtest_status", { name: "smoke" });
      assert.equal(done.body.running, false);
      assert.equal((done.body.run as { id: string }).id, "smoke-1");
    } finally {
      await client.close();
      await ed.close();
    }
  });

  it("playtest_status falls back to the newest run in the editor's history", async () => {
    const ed = await fakeEditor((_req, res) =>
      json(res, { ok: true, scenarios: [{ name: "smoke", content: {}, history: [{ id: "smoke-new" }, { id: "smoke-old" }] }] }),
    );
    const client = await connect(ed.url);
    try {
      const r = await call(client, "playtest_status", { name: "smoke" });
      assert.equal((r.body.run as { id: string }).id, "smoke-new");
      const none = await call(client, "playtest_status", { name: "other" });
      assert.equal(none.body.runs, 0);
    } finally {
      await client.close();
      await ed.close();
    }
  });

  it("a bad scenario name never reaches the editor", async () => {
    const ed = await fakeEditor((_req, res) => json(res, { ok: true }));
    const client = await connect(ed.url);
    try {
      for (const name of ["../x", "A", "a/b", ""]) {
        assert.equal((await call(client, "run_playtest", { name })).isError, true, name);
        assert.equal((await call(client, "playtest_status", { name })).isError, true, name);
      }
      assert.deepEqual(ed.seen, []);
    } finally {
      await client.close();
      await ed.close();
    }
  });

  it("a slow editor is reported as still working, not as missing", async () => {
    const ed = await fakeEditor((_req, res) => setTimeout(() => json(res, { ok: true }), 1000));
    try {
      await assert.rejects(editorRequest({ repoRoot: ".", editorUrl: ed.url }, "POST", "/api/editor/server/start", 100), (e: Error) => {
        assert.match(e.message, /still working/);
        assert.doesNotMatch(e.message, /npm run dev/);
        return true;
      });
    } finally {
      await ed.close();
    }
  });

  it("when a run's reply is lost, playtest_status reads the run from the editor's history", async () => {
    const ed = await fakeEditor((req, res) => {
      if (req.url === "/api/editor/playtests/smoke/run") req.socket.destroy();
      else json(res, { ok: true, scenarios: [{ name: "smoke", content: {}, history: [{ id: "smoke-finished", ok: true }] }] });
    });
    const client = await connect(ed.url);
    try {
      await call(client, "run_playtest", { name: "smoke" });
      await sleep(300);
      const r = await call(client, "playtest_status", { name: "smoke" });
      assert.ok(!r.isError, JSON.stringify(r.body));
      assert.equal((r.body.run as { id: string }).id, "smoke-finished");
      assert.ok(String(r.body.lostReply).length > 0);
    } finally {
      await client.close();
      await ed.close();
    }
  });
});
