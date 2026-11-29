"use client";

import { LogIn } from "lucide-react";
import { api } from "@/trpc/react";
import type { TeamId } from "@/lib/sprint/types";
import { AccountHeader } from "@/components/SignInGate";
import {
  ErrorLine,
  MONO,
  Panel,
  SPACE,
  STEP,
  SubmitRow,
  TextField,
  choiceStyle,
  hint,
  labelStyle,
  radioStyle,
  useFields,
} from "./ui";

export function JoinForm({ initialCode, onJoined }: { initialCode: string; onJoined: (code: string) => void }) {
  const join = api.room.join.useMutation({
    onSuccess: (_d, v) => onJoined(v.code),
  });
  const form = useFields(
    { code: initialCode.toUpperCase().slice(0, 6), team: "A" as string, name: "" },
    {
      code: (value) => (value.trim().length === 6 ? undefined : "Room codes have 6 characters."),
      name: (value) => (needsName && !value.trim() ? "Enter a group name." : undefined),
    },
    () => join.reset(),
  );
  const values = form.values;
  const team = values.team as TeamId;
  const room = api.room.get.useQuery({ code: values.code }, { enabled: values.code.length === 6, retry: false });
  const needsName: boolean = !room.data?.state.teams[team].name;
  const missing = [
    values.code.trim().length !== 6 && "a 6 character room code",
    needsName && values.name.trim().length === 0 && "a group name",
  ].filter(Boolean) as string[];

  return (
    <>
      <AccountHeader title="Join your class sprint" meta="Get the room code from your teacher." />
      <Panel style={{ maxWidth: 560 }}>
        <form
          onSubmit={form.submit(async (value) => {
            await join.mutateAsync({ code: value.code.trim().toUpperCase(), team, name: needsName ? value.name.trim() : undefined }).catch(() => undefined);
          })}
          style={{ display: "grid", gap: SPACE[4] }}
        >
          <TextField
            field={form.field("code")}
            transform={(v) => v.toUpperCase()}
            id="room-code"
            label="Room code (6 characters)"
            maxLength={6}
            autoComplete="off"
            autoCapitalize="characters"
            inputStyle={{ fontFamily: MONO, fontSize: "var(--step-2, 1.625rem)", letterSpacing: "0.2em", minHeight: 56 }}
          />
          <fieldset style={{ border: "none", padding: 0, margin: 0 }}>
            <legend style={labelStyle}>Your team</legend>
            <div style={{ display: "flex", gap: SPACE[3], flexWrap: "wrap" }}>
              {(["A", "B"] as const).map((t) => (
                <label key={t} style={{ ...choiceStyle(team === t), flex: "1 1 8rem" }}>
                  <input
                    type="radio"
                    name="team"
                    value={t}
                    data-hit-expanded
                    checked={team === t}
                    onChange={() => form.field("team").handleChange(t)}
                    style={radioStyle}
                  />
                  Team {t}
                </label>
              ))}
            </div>
          </fieldset>
          {room.data && !needsName ? (
            <p style={{ ...hint, fontSize: STEP.s0 }}>Team {team} is called {room.data.state.teams[team].name}.</p>
          ) : (
            <TextField
              field={form.field("name")}
              id="group-name"
              label="Group name"
              maxLength={30}
              autoComplete="off"
              help="Pick a name for your team. Your teacher sees your account name next to your answers."
            />
          )}
          <SubmitRow disabled={missing.length > 0 || join.isPending} missing={missing}>
            <LogIn size={18} aria-hidden /> {join.isPending ? "Joining..." : "Join room"}
          </SubmitRow>
          <ErrorLine message={join.error?.message ?? (values.code.length === 6 ? room.error?.message : undefined)} />
        </form>
      </Panel>
    </>
  );
}
