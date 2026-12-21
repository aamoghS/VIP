import { progressGeneration } from "./mergeProgress";
import type { PlayerProgress } from "./players";

// The app has a few topics and one explanation per topic, so these never cut real data.
const MAX_ENTRIES = 200;
const MAX_SHORT = 100;
/** Matches the maxLength on the explanation box in the practice page. */
export const MAX_EXPLANATION = 2000;

export const emptyProgress = (): PlayerProgress => ({
  xp: 0,
  unlockedItems: [],
  sprintStage: 1,
  questionsSolved: 0,
  teamMissionsCompleted: 0,
  topicStats: {},
  explanations: [],
  generation: 0,
});

const isObject = (item: unknown): item is Record<string, unknown> => !!item && typeof item === "object";
const text = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max;
const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** Keeps at most `MAX_ENTRIES` objects that pass `valid`, so a junk entry cannot break the merge for every later save. */
function entries<T>(list: unknown, valid: (item: Record<string, unknown>) => boolean): T[] {
  if (!Array.isArray(list)) return [];
  return list.filter((item) => isObject(item) && valid(item)).slice(0, MAX_ENTRIES) as T[];
}

/** Shapes saved or incoming progress: right types, capped lists and lengths. Applied to the stored row and to the request body. */
export function readProgress(value: unknown): PlayerProgress {
  if (!isObject(value)) return emptyProgress();
  const row = value as Partial<PlayerProgress>;
  const stats = isObject(row.topicStats) ? row.topicStats : {};
  return {
    xp: Number.isFinite(row.xp) ? Number(row.xp) : 0,
    unlockedItems: entries<{ id: string; name: string; icon: string }>(
      row.unlockedItems,
      (item) => text(item.id, MAX_SHORT) && text(item.name, MAX_SHORT) && text(item.icon, MAX_SHORT),
    ).map((item) => ({ id: item.id, name: item.name, icon: item.icon })),
    sprintStage: Number.isFinite(row.sprintStage) ? Number(row.sprintStage) : 1,
    questionsSolved: Number.isFinite(row.questionsSolved) ? Number(row.questionsSolved) : 0,
    teamMissionsCompleted: Number.isFinite(row.teamMissionsCompleted) ? Number(row.teamMissionsCompleted) : 0,
    topicStats: Object.fromEntries(
      Object.entries(stats)
        .filter(([topic, stat]) => topic.length <= MAX_SHORT && isObject(stat))
        .slice(0, MAX_ENTRIES)
        .map(([topic, stat]) => {
          const { attempted, correct } = stat as Record<string, unknown>;
          return [topic, { attempted: count(attempted), correct: count(correct) }];
        }),
    ),
    // A long explanation is cut, not dropped, so a student's older long answer is not lost.
    explanations: entries<{ topic: string; text: string }>(
      row.explanations,
      (item) => text(item.topic, MAX_SHORT) && typeof item.text === "string",
    ).map((e) => ({ topic: e.topic, text: e.text.slice(0, MAX_EXPLANATION) })),
    generation: progressGeneration(row.generation),
  };
}
