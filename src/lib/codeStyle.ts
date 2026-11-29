// How code is shown at each student level. Change the two constants to move the thresholds.

export type CodeStyle = "pseudo" | "both" | "python";

/** LV 1..PSEUDO_MAX_LEVEL see pseudocode only. */
export const PSEUDO_MAX_LEVEL = 2;
/** LV (PSEUDO_MAX_LEVEL+1)..BOTH_MAX_LEVEL see pseudocode with the Python beside it. Above this: Python only. */
export const BOTH_MAX_LEVEL = 4;

export function codeStyleForLevel(level: number): CodeStyle {
  if (level <= PSEUDO_MAX_LEVEL) return "pseudo";
  if (level <= BOTH_MAX_LEVEL) return "both";
  return "python";
}

/** A team sees the style of its lowest-level member, so nobody is handed Python they have not reached. An empty team starts on pseudocode. */
export function teamCodeStyle(levels: number[]): CodeStyle {
  return codeStyleForLevel(levels.length ? Math.min(...levels) : 1);
}

export const STYLE_LABEL: Record<CodeStyle, string> = {
  pseudo: "Pseudocode",
  both: "Pseudocode + Python",
  python: "Python",
};

/** In a sprint the whole team sees one style, so the hint says that instead of promising Python later. */
export const TEAM_PSEUDO_HINT = "Your team sees pseudocode so everyone can follow.";

export const PSEUDO_HINT = "This is pseudocode: plain-English steps a computer follows. You'll see real Python as you level up.";
