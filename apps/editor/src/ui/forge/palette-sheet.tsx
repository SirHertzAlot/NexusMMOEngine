/**
 * The data palette, as a sheet (slice EU17).
 *
 * Every colour the editor *draws* — district fills, resource markers,
 * the world map's marks, a chart's ink — now has a name in forge.css
 * and is read through `ui/data-palette.ts`. A list of names in a source
 * file is not something anyone can look at, so this is the same list
 * with the colours in it, built from `DATA_COLOURS` rather than typed
 * out: a colour added to the palette appears here on its own, and one
 * that loses its declaration shows up as a problem instead of as a
 * blank square nobody notices.
 *
 * The canvas at the bottom is the part that proves something. It is a
 * real 2D context drawn with the palette, which is the case a
 * stylesheet cannot reach on its own — the capture harness loads this
 * page twice, once with three tokens overridden, and fails unless the
 * canvas came out different.
 */

import * as React from "react";
import { createRoot } from "react-dom/client";
import { DATA_COLOURS, readPalette } from "../data-palette.js";
import "../../forge.css";

declare global {
  // eslint-disable-next-line no-var
  var __paletteProblems: readonly string[] | undefined;
  // eslint-disable-next-line no-var
  var __paletteValues: Record<string, string> | undefined;
}

function Sheet(): React.JSX.Element {
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const palette = readPalette();

  React.useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const ctx = el.getContext("2d")!;
    ctx.fillStyle = palette.get("plot-bg");
    ctx.fillRect(0, 0, el.width, el.height);
    // The world map's marks, drawn the way world-map.tsx draws them.
    ctx.strokeStyle = palette.get("mark-grid");
    ctx.lineWidth = 1;
    for (let x = 0; x <= el.width; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, el.height);
      ctx.stroke();
    }
    ctx.fillStyle = palette.get("mark-area-fill");
    ctx.fillRect(40, 20, 160, 100);
    ctx.strokeStyle = palette.get("mark-area");
    ctx.lineWidth = 2;
    ctx.strokeRect(40, 20, 160, 100);
    ctx.fillStyle = palette.get("mark-highlight-fill");
    ctx.fillRect(240, 40, 120, 70);
    ctx.strokeStyle = palette.get("mark-highlight");
    ctx.strokeRect(240, 40, 120, 70);
    for (const [cx, id] of [
      [100, "mark-spawn"],
      [160, "mark-camera"],
      [300, "mark-chunk-on"],
    ] as const) {
      ctx.beginPath();
      ctx.arc(cx, 70, 6, 0, Math.PI * 2);
      ctx.fillStyle = palette.get(id);
      ctx.fill();
      ctx.strokeStyle = palette.get("mark-outline");
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }, [palette]);

  React.useEffect(() => {
    globalThis.__paletteProblems = palette.problems;
    globalThis.__paletteValues = Object.fromEntries(DATA_COLOURS.map((c) => [c.id, palette.get(c.id)]));
  }, [palette]);

  return (
    <div data-shot="sheet" style={{ padding: 16, background: "var(--fg-canvas)", color: "var(--fg-text)" }}>
      <h1 className="fg-label" style={{ margin: "0 0 2px" }}>
        The editor&apos;s data palette
      </h1>
      <p style={{ margin: "0 0 12px", color: "var(--fg-text-dim)" }}>
        {DATA_COLOURS.length} colours the editor draws rather than styles. Declared in forge.css, read once through
        data-palette.ts. Nothing below is written in this file.
      </p>

      {palette.problems.length > 0 && (
        <ul data-shot="problems" style={{ color: "var(--fg-bad)", margin: "0 0 12px", paddingLeft: 16 }}>
          {palette.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "1px 16px", marginBottom: 16 }}>
        {DATA_COLOURS.map((c) => (
          <div key={c.id} data-swatch={c.id} style={{ display: "flex", alignItems: "center", gap: 8, height: 22 }}>
            <span
              data-chip={c.id}
              style={{
                width: 14,
                height: 14,
                flex: "none",
                background: palette.get(c.id),
                border: "1px solid var(--fg-line-soft)",
                borderRadius: "var(--fg-radius-chip)",
              }}
            />
            <code style={{ color: "var(--fg-accent-text)", fontSize: "var(--fg-data-size)" }}>{c.token}</code>
            <span style={{ color: "var(--fg-text-faint)", fontSize: "var(--fg-data-size)" }}>{c.what}</span>
          </div>
        ))}
      </div>

      <h2 className="fg-label" style={{ margin: "0 0 4px" }}>
        A 2D canvas, drawn with it
      </h2>
      <canvas ref={canvas} data-shot="canvas" width={400} height={140} style={{ border: "1px solid var(--fg-line)" }} />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Sheet />);
