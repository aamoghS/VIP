import type { SprintState, SprintView, TeamId, TeamPublic, TeamResult, TeamState } from "./types";

const progress = (t: TeamState): TeamPublic => ({
  name: t.name,
  joined: t.joined,
  planned: t.planned,
  stories: t.stories.map(({ status }) => ({ status })),
});

const result = (t: TeamState): TeamResult => ({
  name: t.name,
  joined: t.joined,
  planned: t.planned,
  goal: t.goal,
  estimates: t.estimates,
  stories: t.stories.map(({ status, correct }) => ({ status, correct })),
});

/**
 * The sprint as the viewer may see it. A member gets their own team in full and the other team's progress
 * only. A non-member (`null`) gets names and progress for both teams. At review both teams have finished,
 * so a member also gets each team's goal, estimates and which stories were right (answers, reasons and
 * traces never leave the server). The baton note is Team A's message to Team B, so only Team B gets it.
 */
export function stateFor(state: SprintState, viewer: TeamId | null): SprintView {
  return {
    round: state.round,
    phase: state.phase,
    startedAt: state.startedAt,
    phaseAt: state.phaseAt,
    baton: viewer === "B" ? state.baton : null,
    teams: { A: progress(state.teams.A), B: progress(state.teams.B) },
    mine: viewer ? state.teams[viewer] : null,
    results: viewer && state.phase === "review" ? { A: result(state.teams.A), B: result(state.teams.B) } : null,
  };
}
