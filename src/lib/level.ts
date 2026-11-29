// XP to level math. Shared by the client (sidebar) and the server (room members), so both agree.

/** XP needed to finish `level`. Formula: 500 * (1.2 ^ (level - 1)): 500, 600, 720, 864, ... */
export function getXpForLevel(level: number): number {
  return Math.round(500 * Math.pow(1.2, level - 1));
}

export function getLevelFromXp(xp: number): number {
  if (!Number.isFinite(xp) || xp <= 0) return 1;
  let level = 1;
  let cumulativeXp = 0;
  while (level < 100) {
    const xpForLevel = getXpForLevel(level);
    if (xp < cumulativeXp + xpForLevel) break;
    cumulativeXp += xpForLevel;
    level++;
  }
  return level;
}

export function xpAtStartOfLevel(level: number): number {
  let sum = 0;
  for (let i = 1; i < level; i++) sum += getXpForLevel(i);
  return sum;
}

/** Level for a saved progress blob (players.progress), 1 when xp is missing or not a number. */
export function levelFromProgress(progress: unknown): number {
  const xp = (progress as { xp?: unknown } | null)?.xp;
  return getLevelFromXp(typeof xp === "number" ? xp : 0);
}
