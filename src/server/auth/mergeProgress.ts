import type { PlayerProgress } from "./players";

const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** Missing, zero, or junk is generation 0, which every saved row had before resets existed. */
export function progressGeneration(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/** `incoming` first, then whatever only `stored` has. `incoming` wins when both hold the same key. */
function unionBy<T>(incoming: T[], stored: T[], key: (item: T) => string): T[] {
  const seen = new Set(incoming.map(key));
  return [...incoming, ...stored.filter((item) => !seen.has(key(item)))];
}

/**
 * Joins a save with the progress already stored, so a stale tab or device can never lower anything:
 * counters keep the larger value and lists keep the union. Order follows `incoming`, so a save that
 * is already ahead of the stored copy comes back unchanged.
 */
export function mergeProgress(stored: PlayerProgress, incoming: PlayerProgress): PlayerProgress {
  const topics = [...new Set([...Object.keys(incoming.topicStats), ...Object.keys(stored.topicStats)])];
  return {
    xp: Math.max(stored.xp, incoming.xp),
    unlockedItems: unionBy(incoming.unlockedItems, stored.unlockedItems, (item) => item.id),
    sprintStage: Math.max(stored.sprintStage, incoming.sprintStage),
    questionsSolved: Math.max(stored.questionsSolved, incoming.questionsSolved),
    teamMissionsCompleted: Math.max(stored.teamMissionsCompleted, incoming.teamMissionsCompleted),
    topicStats: Object.fromEntries(
      topics.map((topic) => {
        const a = stored.topicStats[topic];
        const b = incoming.topicStats[topic];
        const attempted = Math.max(count(a?.attempted), count(b?.attempted));
        return [topic, { attempted, correct: Math.min(attempted, Math.max(count(a?.correct), count(b?.correct))) }];
      }),
    ),
    explanations: unionBy(incoming.explanations, stored.explanations, (item) => item.topic),
    generation: progressGeneration(stored.generation),
  };
}

function freshProgress(generation: number): PlayerProgress {
  return {
    xp: 0,
    unlockedItems: [],
    sprintStage: 1,
    questionsSolved: 0,
    teamMissionsCompleted: 0,
    topicStats: {},
    explanations: [],
    generation,
  };
}

/**
 * The row to store after one write. Reset replaces it and starts the next generation.
 * A later save from an older generation is ignored, so its counters and list entries cannot merge back.
 */
export function progressAfterWrite(stored: PlayerProgress, incoming: PlayerProgress, reset = false): PlayerProgress {
  const generation = progressGeneration(stored.generation);
  if (reset) return freshProgress(generation + 1);
  if (progressGeneration(incoming.generation) !== generation) return { ...stored, generation };
  return mergeProgress(stored, incoming);
}
