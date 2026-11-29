import { BOTH_MAX_LEVEL, PSEUDO_MAX_LEVEL } from "../codeStyle";

export const TOPICS = ["variables", "logic", "loops", "functions", "debugging", "algorithms"] as const;

export type Tier = 1 | 2 | 3;
export type TopicStat = { attempted: number; correct: number };

export function targetTier(stat?: TopicStat): Tier {
  if (!stat || stat.correct < 2) return 1;
  const accuracy = stat.attempted > 0 ? stat.correct / stat.attempted : 0;
  if (accuracy < 0.5) return 1;
  if (stat.correct >= 5 && accuracy >= 0.75) return 3;
  return 2;
}

/** Hardest tier a level is ready for: LV 1-2 get tier 1, LV 3-4 tier 2, LV 5+ tier 3 (the same bands as the code style). */
export function levelTier(level: number): Tier {
  if (level <= PSEUDO_MAX_LEVEL) return 1;
  if (level <= BOTH_MAX_LEVEL) return 2;
  return 3;
}

/** Share of questions that come from the next tier once a student is this close to a level that unlocks it. */
export const NEAR_NEXT_TIER = { progress: 60, chance: 0.3 };

/**
 * Practice tier for a student: their level sets the ceiling, topic accuracy can lower it by one (a
 * struggling student is not pushed), and just before a level that unlocks the next tier, a student whose
 * accuracy is ahead of their level gets some questions from it. `rand` is injectable so tests are deterministic.
 */
export function practiceTier(
  { level, levelProgress, perf }: { level: number; levelProgress: number; perf: Tier },
  rand: () => number = Math.random,
): Tier {
  const base = levelTier(level);
  const steady = (perf < base ? base - 1 : base) as Tier;
  const unlocksNext = levelTier(level + 1) > base;
  if (unlocksNext && perf > base && levelProgress >= NEAR_NEXT_TIER.progress && rand() < NEAR_NEXT_TIER.chance) {
    return (base + 1) as Tier;
  }
  return steady;
}

export function weakestTopic(topicStats: Record<string, TopicStat>): string {
  const fresh = TOPICS.filter((t) => !topicStats[t]?.attempted);
  if (fresh.length > 0) return fresh[Math.floor(Math.random() * fresh.length)];
  let best: string = TOPICS[0];
  let bestAcc = Infinity;
  for (const t of TOPICS) {
    const s = topicStats[t];
    const acc = s.correct / s.attempted;
    if (acc < bestAcc) {
      bestAcc = acc;
      best = t;
    }
  }
  return best;
}
