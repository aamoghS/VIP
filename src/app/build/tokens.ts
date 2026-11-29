import type { CSSProperties } from "react";

/* Design tokens. Each falls back to the value from the spec so a page still reads right
   if globals.css has not defined it. Yellow (--ticket) means one thing: you / your turn /
   current / the primary action. */
export const INK = "var(--ink)";
export const INK2 = "var(--ink-2, #314052)";
export const SURFACE = "var(--surface, #f7fbfc)";
export const GROUND = "var(--ground, #e4ebf0)";
export const TICKET = "var(--ticket, #e3a008)";
export const OK = "var(--ok, #0e7c66)";
export const BAD = "var(--bad, #c5363a)";
export const HAIRLINE = "1px solid color-mix(in srgb, var(--ink) 30%, transparent)";

export const MONO = "var(--font-mono, 'JetBrains Mono'), ui-monospace, Menlo, Consolas, monospace";

export const STEP = {
  s1: "var(--step--1, 0.8125rem)",
  s0: "var(--step-0, 1rem)",
  s1up: "var(--step-1, 1.25rem)",
  s2: "var(--step-2, 1.625rem)",
  s3: "var(--step-3, 2.5rem)",
  s4: "var(--step-4, 4rem)",
} as const;

export const SPACE = {
  1: "var(--space-1, 4px)",
  2: "var(--space-2, 8px)",
  3: "var(--space-3, 12px)",
  4: "var(--space-4, 16px)",
  5: "var(--space-5, 24px)",
  6: "var(--space-6, 32px)",
  7: "var(--space-7, 48px)",
} as const;

export const hint: CSSProperties = { fontSize: STEP.s1, color: INK2, lineHeight: 1.5, margin: 0 };

/** Section heading (.section-title). */
export const heading: CSSProperties = {
  fontSize: STEP.s2,
  fontWeight: 700,
  lineHeight: 1.1,
  letterSpacing: "-0.02em",
  margin: 0,
  color: INK,
};

/** Page title (.page-title). Scales down on phones so long class names fit. */
export const pageTitle: CSSProperties = {
  fontSize: `clamp(${STEP.s2}, 7vw, ${STEP.s3})`,
  fontWeight: 700,
  lineHeight: 1.1,
  letterSpacing: "-0.02em",
  margin: 0,
  color: INK,
  overflowWrap: "anywhere",
};

/** Card title (step 1). */
export const cardTitle: CSSProperties = {
  fontSize: STEP.s1up,
  fontWeight: 700,
  lineHeight: 1.2,
  margin: 0,
  color: INK,
};

/** "1 pt", "2 pts". */
export const pts = (n: number) => `${n} ${n === 1 ? "pt" : "pts"}`;
