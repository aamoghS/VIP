"use client";

import { useState } from "react";
import { CheckCircle2, Send } from "lucide-react";
import { Ticket } from "@/components/Ticket";
import { useProgress } from "@/context/ProgressContext";
import { api } from "@/trpc/react";
import { ErrorLine, Panel, SPACE, STEP, SubmitRow, TextField, cardTitle, heading, hint, requiredText, useFields } from "./ui";
import { PromptWithCode } from "@/components/RichText";
import { CodeView } from "@/components/CodeView";
import { teamCodeStyle } from "@/lib/codeStyle";
import type { PhaseProps } from "./phaseProps";

export function Retro({ code, team, me, mission, members, myReflection }: PhaseProps) {
  const { playerName } = useProgress();
  const submit = api.room.submitReflection.useMutation();
  const fmt = (d: Date) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  const [sentAt, setSentAt] = useState("");
  const sentLabel = sentAt || (myReflection ? fmt(new Date(myReflection.createdAt)) : "");
  const form = useFields(
    { wentWell: "", improvement: "", exitAnswer: "" },
    { improvement: requiredText("one improvement"), exitAnswer: requiredText("an answer") },
  );
  const missing = [!form.values.improvement.trim() && "one improvement", !form.values.exitAnswer.trim() && "exit ticket answer"].filter(Boolean) as string[];

  if (submit.isSuccess || myReflection) {
    return (
      <Panel>
        <h2 style={heading}>
          <CheckCircle2 size={26} style={{ verticalAlign: "-3px" }} aria-hidden /> Thank you, {playerName}
        </h2>
        <p style={{ ...hint, fontSize: STEP.s0, marginTop: SPACE[2] }} role="status">Your answers went to your teacher.</p>
        <Ticket tone="plain" punched stub="EXIT" style={{ marginTop: SPACE[4] }}>
          <strong>Exit ticket handed in</strong>
          <p style={{ ...hint, color: "var(--ink)", margin: `${SPACE[1]} 0 0` }}>Sent {sentLabel}</p>
        </Ticket>
      </Panel>
    );
  }

  return (
    <Panel>
      <h2 style={heading}>Retrospective</h2>
      <p style={{ ...hint, fontSize: STEP.s0, margin: `${SPACE[3]} 0 ${SPACE[5]}` }}>
        Each person fills this in on their own. Submitting as {playerName} (Team {team}, Seat {me.seat}). Your teacher sees your name with your answers.
      </p>
      <form
        onSubmit={form.submit(async (value) => {
          const ok = await submit
            .mutateAsync({ code, wentWell: value.wentWell.trim(), improvement: value.improvement.trim(), exitAnswer: value.exitAnswer.trim() })
            .catch(() => undefined);
          if (ok !== undefined) setSentAt(fmt(new Date()));
        })}
        style={{ display: "grid", gap: SPACE[5] }}
      >
        <TextField field={form.field("wentWell")} id="went-well" label="What went well (optional)" multiline rows={2} maxLength={500} />
        <TextField field={form.field("improvement")} id="improve" label="One improvement for next sprint (required)" multiline rows={2} maxLength={500} />

        <Ticket tone="accent" className="on-accent" stub="EXIT" as="section" aria-label="Exit ticket">
          <div style={{ display: "grid", gap: SPACE[3] }}>
            <h3 style={cardTitle}>Exit ticket</h3>
            {mission ? (
              <div>
                <div style={{ margin: 0, lineHeight: 1.6 }}><PromptWithCode text={mission.exitTicket.prompt} /></div>
                {mission.exitTicket.code ? <CodeView code={mission.exitTicket.code} style={teamCodeStyle(members.filter((m) => m.team === team).map((m) => m.level))} /> : null}
              </div>
            ) : null}
            <TextField field={form.field("exitAnswer")} id="exit-answer" label="Your answer in one sentence (required)" multiline rows={2} maxLength={500} />
          </div>
        </Ticket>

        <SubmitRow disabled={missing.length > 0 || submit.isPending} missing={missing}>
          <Send size={18} aria-hidden /> {submit.isPending ? "Sending..." : "Send to teacher"}
        </SubmitRow>
        <ErrorLine message={submit.error?.message} />
      </form>
    </Panel>
  );
}
