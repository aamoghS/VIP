import type { PublicMission } from "./types";

/**
 * Sprint timer budget: the mission override, else 3 min setup + 1 min per story point + 0.5 min per student.
 * Kept out of mission.ts so a client import does not pull the answer bank into the bundle.
 */
export function sprintBudgetMinutes(mission: PublicMission, students: number): number {
  if (mission.minutes !== undefined) return mission.minutes;
  const points = (["A", "B"] as const).reduce(
    (sum, t) => sum + mission.teams[t].stories.reduce((s, story) => s + story.points, 0),
    0,
  );
  return Math.ceil(3 + points + 0.5 * students);
}
