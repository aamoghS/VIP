import type { CodeStyle } from "@/lib/codeStyle";
import type { PublicMission, SprintView, TeamId, TeamState, TraceCheck } from "@/lib/sprint/types";

export type Member = { name: string; team: TeamId; seat: number };

/** What a checked story shows: sent with the room, so a teammate's device can show it too. */
export type CheckedStory = { storyIndex: number; explanation: string; traceCheck: TraceCheck | null };

export type PhaseProps = {
  code: string;
  team: TeamId;
  state: SprintView;
  /** The viewer's own team in full. The other team is in `state.teams`, progress only. */
  mine: TeamState;
  mission: PublicMission | null;
  members: Member[];
  /** How this team's code is shown, set by the server from its lowest-level member. */
  codeStyle: CodeStyle;
  me: { team: TeamId; seat: number };
  checked: CheckedStory | null;
  myReflection?: { createdAt: Date | string } | null;
  refresh: () => void;
};

export const other = (t: TeamId): TeamId => (t === "A" ? "B" : "A");
