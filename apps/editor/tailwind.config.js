/** @type {import('tailwindcss').Config} */
export default {
  // The client's renderer and developer panels draw inside play mode (E4, E5).
  content: ["./index.html", "./src/**/*.{ts,tsx}", "../client/src/render/**/*.{ts,tsx}", "../client/src/ui/{dev-panels,perf-hud,admin-console,components}.tsx"],
  theme: {
    extend: {
      // Type: bundled Roboto Flex / Roboto Mono (see app.css @font-face).
      fontFamily: {
        sans: ['"Roboto Flex"', "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ['"Roboto Mono"', "ui-monospace", "monospace"],
      },
    },
    // The editor's panels were scaffolded on Tailwind's web defaults — a
    // 14px body, 12px small print, 6px and 8px radii. The editor's own
    // language is denser and squarer than that (forge.css), and ninety
    // panel files spell these two scales 780 times between them, so the
    // scales themselves are redefined here rather than edited in place
    // (EU18). A panel that says `text-sm` now says "the body size", and
    // what the body size is stays one line in forge.css.
    fontSize: {
      "2xs": ["9px", { lineHeight: "1.4" }],
      xs: ["var(--fg-data-size)", { lineHeight: "1.5" }],
      sm: ["var(--fg-body-size)", { lineHeight: "1.5" }],
      base: ["12px", { lineHeight: "1.5" }],
      lg: ["13px", { lineHeight: "1.4" }],
      xl: ["15px", { lineHeight: "1.3" }],
      "2xl": ["18px", { lineHeight: "1.25" }],
      "3xl": ["22px", { lineHeight: "1.2" }],
    },
    // One radius, one tighter radius for things that sit inside something
    // else, and `full` kept for what is genuinely round: dots, knobs.
    borderRadius: {
      none: "0",
      sm: "var(--fg-radius-chip)",
      DEFAULT: "var(--fg-radius)",
      md: "var(--fg-radius)",
      lg: "var(--fg-radius)",
      xl: "var(--fg-radius)",
      "2xl": "var(--fg-radius)",
      "3xl": "var(--fg-radius)",
      full: "9999px",
    },
  },
  plugins: [],
};
