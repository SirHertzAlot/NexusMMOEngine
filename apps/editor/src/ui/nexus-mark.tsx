/**
 * The product mark in the corner of the command bar (slice EP3).
 *
 * The reference UI animates its chrome with anime.js, and the mark is
 * where that belongs: it is the one thing on the bar nobody is trying to
 * read while it moves. The word rises once on load and a highlight
 * sweeps the gradient; a pointer over it sweeps again.
 *
 * The sweep moves the gradient rather than the letters. Splitting the
 * word into a span per letter is the obvious way to stagger it and it is
 * wrong here: `background-clip: text` paints the box it is set on, so the
 * letters in child boxes come out with no gradient behind their
 * transparent glyphs — an invisible mark, which is exactly what the first
 * attempt shipped into a screenshot.
 *
 * Three rules it keeps, because an editor is a tool and not a title
 * sequence:
 *
 * - **The mark is readable before the animation runs.** The letters are
 *   in the markup at their final style; the animation only moves them.
 *   So a failed chunk, a slow machine or a test renderer shows the word,
 *   not a blank corner.
 * - **anime.js is loaded in the effect, not at module scope.** The
 *   library touches the document when it starts its clock, and this file
 *   is imported by the shell, which a node test renders to a string. A
 *   dynamic import also keeps it out of the first chunk.
 * - **`prefers-reduced-motion` means no motion**, not a slower one.
 */

import * as React from "react";

export function NexusMark(): React.JSX.Element {
  const ref = React.useRef<HTMLSpanElement | null>(null);
  /** The sweep, once the library is here; null until then. */
  const sweep = React.useRef<(() => void) | null>(null);

  React.useEffect(() => {
    const root = ref.current;
    if (root === null) return;
    if (typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

    let live = true;
    const running: Array<{ revert: () => void }> = [];

    void import("animejs").then(({ animate }) => {
      if (!live) return;
      const shine = (delay: number): void => {
        running.push(
          animate(root, {
            backgroundPositionX: ["140%", "-40%"],
            duration: 1400,
            delay,
            ease: "inOut(2)",
          }) as unknown as { revert: () => void },
        );
      };
      running.push(
        animate(root, {
          opacity: [0, 1],
          y: [6, 0],
          letterSpacing: ["0.34em", "0.18em"],
          duration: 760,
          ease: "out(3)",
        }) as unknown as { revert: () => void },
      );
      shine(320);
      sweep.current = () => live && shine(0);
    });

    return () => {
      live = false;
      sweep.current = null;
      for (const a of running) a.revert();
    };
  }, []);

  return (
    <span
      ref={ref}
      data-fg="nexus-mark"
      onPointerEnter={() => sweep.current?.()}
      className="flex-none select-none text-[15px] font-extrabold"
      style={{
        letterSpacing: "0.18em",
        // Wider than the word so there is somewhere for the highlight to
        // travel from; the mark reads the same when it is standing still.
        backgroundImage:
          "linear-gradient(115deg, var(--m3-primary) 20%, var(--m3-primary-bright) 42%, var(--fg-logo-shine) 50%, var(--m3-primary-bright) 58%, var(--m3-tertiary) 80%)",
        backgroundSize: "260% 100%",
        backgroundPositionX: "50%",
        WebkitBackgroundClip: "text",
        backgroundClip: "text",
        color: "transparent",
      }}
      aria-label="Nexus editor"
    >
      NEXUS
    </span>
  );
}
