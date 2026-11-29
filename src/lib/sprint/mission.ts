import { MISSIONS } from "@/app/build/missions";
import type { QuizQuestion, SprintMission } from "@/app/build/types";
import { traceLayout } from "./trace";
import type { PublicMission, PublicStory, TeamId } from "./types";

export const getMission = (id: string | null): SprintMission | null =>
  MISSIONS.find((m) => m.id === id) ?? null;

export const teamOf = (mission: SprintMission, team: TeamId) =>
  team === "A" ? mission.groupA : mission.groupB;

export const questionsFor = (mission: SprintMission, team: TeamId): QuizQuestion[] =>
  teamOf(mission, team).questions;

/**
 * What a submitted answer means for a story: is it one of the options shown (Python or pseudocode
 * wording), is it right, and which explanation goes with the wording it was given in.
 */
export function judgeAnswer(q: QuizQuestion, answer: string): { valid: boolean; correct: boolean; explanation: string } {
  const inPython = q.options.includes(answer);
  const inPseudo = !!q.pseudo && q.pseudo.options.includes(answer);
  if (inPseudo && !inPython) return { valid: true, correct: answer === q.pseudo!.answer, explanation: q.pseudo!.explanation };
  return { valid: inPython, correct: answer === q.answer, explanation: q.explanation };
}

/** Short card title: the first sentence of the prompt, capped. */
export function storyTitle(q: QuizQuestion): string {
  if (q.title) return q.title;
  const first = q.prompt.split(/(?<=[.?])\s/)[0];
  return first.length > 70 ? `${first.slice(0, 67)}...` : first;
}

/** "As the Check-in Lead, we want to ... so we can finish ...", as the user story for a question. */
export function userStoryText(mission: SprintMission, team: TeamId, q: QuizQuestion): string {
  if (q.story) return q.story;
  const { role, challenge } = teamOf(mission, team);
  const goal = challenge.charAt(0).toLowerCase() + challenge.slice(1);
  return `As the ${role}, we want to ${goal}, so we can finish "${mission.title}".`;
}

function toPublicStory(mission: SprintMission, team: TeamId, q: QuizQuestion, index: number): PublicStory {
  return {
    index,
    title: storyTitle(q),
    userStory: userStoryText(mission, team, q),
    prompt: q.prompt,
    code: q.code,
    options: q.options,
    pseudo: q.pseudo ? { prompt: q.pseudo.prompt, options: q.pseudo.options } : undefined,
    objective: q.objective,
    points: q.points,
    trace: q.code ? traceLayout(q.code) : null,
  };
}

/** Mission payload for students: answers and explanations stripped. */
export function toPublicMission(m: SprintMission): PublicMission {
  const side = (team: TeamId) => ({
    role: teamOf(m, team).role,
    challenge: teamOf(m, team).challenge,
    stories: questionsFor(m, team).map((q, i) => toPublicStory(m, team, q, i)),
  });
  return {
    id: m.id,
    title: m.title,
    topic: m.topic,
    topicKey: m.topicKey,
    topicIcon: m.topicIcon,
    topicColor: m.topicColor,
    minutes: m.minutes,
    description: m.description,
    handoffMessage: m.handoffMessage,
    successMessage: m.successMessage,
    exitTicket: m.exitTicket,
    teams: { A: side("A"), B: side("B") },
  };
}

/** Sprint timer budget: the mission override, else 3 min setup + 1 min per story point + 0.5 min per student. */
export function sprintBudgetMinutes(mission: PublicMission, students: number): number {
  if (mission.minutes !== undefined) return mission.minutes;
  const points = (["A", "B"] as const).reduce(
    (sum, t) => sum + mission.teams[t].stories.reduce((s, story) => s + story.points, 0),
    0,
  );
  return Math.ceil(3 + points + 0.5 * students);
}
