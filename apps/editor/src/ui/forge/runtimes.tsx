/**
 * Runtime discovery for slice EU8: the real `FoundRuntimes` line, over
 * the real `/api/editor/runtimes` route, which really asks this
 * machine's ports.
 *
 * The capture script stands two stub servers up first — one answering
 * the region gateway's `GET /health` ("ok"), one answering the edge's
 * (`{"core":"up"}`) — because starting a real region takes a built
 * server and a data directory, and what the shot is of is the asking
 * and the identifying, both of which are real here: the host fetches,
 * `runtime-probe.ts` decides what answered, and the line below draws
 * what it decided.
 */

import * as React from "react";
import { createRoot } from "react-dom/client";
import { FoundRuntimes, useDiscovery } from "../found-runtimes.js";

function Frame(): React.JSX.Element {
  const found = useDiscovery();
  const [url, setUrl] = React.useState("ws://127.0.0.1:7777");
  React.useEffect(() => {
    if (found.probed.length > 0) (window as unknown as { __runtimesReady?: boolean }).__runtimesReady = true;
  }, [found]);
  return (
    <div
      data-shot="runtimes"
      data-theme="forge"
      style={{
        width: 900,
        padding: 16,
        display: "flex",
        flexDirection: "column",
        gap: 10,
        background: "var(--fg-panel)",
        color: "var(--m3-on-surface)",
        fontFamily: "var(--m3-font-ui)",
        border: "1px solid var(--fg-line)",
      }}
    >
      <span style={{ fontSize: 12, opacity: 0.75 }}>ECS Inspector · connect</span>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 160px 160px auto", gap: 8 }}>
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          aria-label="Server URL"
          style={{ background: "var(--fg-bg)", color: "var(--fg-text)", border: "1px solid var(--fg-line)", borderRadius: 6, padding: "6px 8px", fontSize: 13 }}
        />
        <input placeholder="username" style={{ background: "var(--fg-bg)", color: "var(--fg-text)", border: "1px solid var(--fg-line)", borderRadius: 6, padding: "6px 8px", fontSize: 13 }} readOnly />
        <input placeholder="password" type="password" style={{ background: "var(--fg-bg)", color: "var(--fg-text)", border: "1px solid var(--fg-line)", borderRadius: 6, padding: "6px 8px", fontSize: 13 }} readOnly />
        <button style={{ background: "var(--fg-accent)", color: "var(--fg-canvas)", border: 0, borderRadius: 6, padding: "6px 14px", fontSize: 13 }}>Connect</button>
      </div>
      <FoundRuntimes found={found} onUse={setUrl} />
    </div>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("forge runtimes: #root missing");
createRoot(root).render(<Frame />);
