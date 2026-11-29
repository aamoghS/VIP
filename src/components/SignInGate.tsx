"use client";

import { useState, type ReactNode } from "react";
import { LogIn, UserPlus } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { useProgress } from "@/context/ProgressContext";
import type { Role } from "@/server/db/schema";
import {
  Btn,
  ErrorLine,
  Panel,
  SPACE,
  STEP,
  SubmitRow,
  TextField,
  choiceStyle,
  heading,
  hint,
  labelStyle,
  radioStyle,
  requiredText,
  useFields,
} from "@/app/build/ui";

const ROLE_LABEL: Record<Role, string> = { student: "Student", teacher: "Teacher" };

/** Shows children only for a signed-in account. Otherwise a sign-in / create-account card. */
export function SignInGate({ defaultRole, children }: { defaultRole: Role; children: ReactNode }) {
  const { playerName, authReady } = useProgress();
  if (!authReady) return <p style={hint} role="status">Checking sign-in...</p>;
  if (playerName) return <>{children}</>;
  return <SignInCard defaultRole={defaultRole} />;
}

/** Mounted only while signed out, so its form state (name, password, teacher code) is dropped on sign-in. */
function SignInCard({ defaultRole }: { defaultRole: Role }) {
  const { signIn, signUp } = useProgress();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  const form = useFields(
    { name: "", password: "", role: defaultRole, teacherCode: "" },
    { name: requiredText("your name"), password: requiredText("your password") },
  );
  const { values, submitting } = form;
  const missing = [
    !values.name.trim() && "name",
    !values.password && "password",
    creating && values.role === "teacher" && !values.teacherCode.trim() && "teacher code",
  ].filter(Boolean) as string[];

  return (
    <Panel style={{ maxWidth: 560 }}>
      <h1 style={{ ...heading, fontSize: "var(--step-3, 2.5rem)", marginBottom: SPACE[1] }}>
        {creating ? "Create your account" : "Sign in"}
      </h1>
      <p style={{ ...hint, fontSize: STEP.s0, marginBottom: SPACE[5] }}>
        {defaultRole === "teacher" ? "Teachers sign in to run a class sprint." : "Sign in to join your class sprint."}
      </p>
      <form
        onSubmit={form.submit(async (value) => {
          setError("");
          const message = creating ? await signUp(value.name, value.password, value.role, value.teacherCode) : await signIn(value.name, value.password);
          if (message) setError(message);
        })}
        style={{ display: "grid", gap: SPACE[4] }}
      >
        <TextField field={form.field("name")} id="gate-name" label="Name" maxLength={24} autoComplete="username" />
        <TextField
          field={form.field("password")}
          id="gate-password"
          label="Password"
          type="password"
          autoComplete={creating ? "new-password" : "current-password"}
        />
        {creating ? (
          <fieldset style={{ border: "none", padding: 0, margin: 0 }}>
            <legend style={labelStyle}>I am a</legend>
            <div style={{ display: "flex", gap: SPACE[3], flexWrap: "wrap" }}>
              {(["student", "teacher"] as const).map((r) => (
                <label key={r} style={{ ...choiceStyle(values.role === r), flex: "1 1 8rem" }}>
                  <input
                    type="radio"
                    name="gate-role"
                    value={r}
                    data-hit-expanded
                    checked={values.role === r}
                    onChange={() => form.field("role").handleChange(r)}
                    style={radioStyle}
                  />
                  {ROLE_LABEL[r]}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
        {creating && values.role === "teacher" ? (
          <TextField
            field={form.field("teacherCode")}
            id="gate-teacher-code"
            label="Teacher code"
            help="Teacher accounts need the code from whoever runs this site."
            autoComplete="off"
            autoCapitalize="off"
          />
        ) : null}
        <SubmitRow
          disabled={missing.length > 0 || submitting}
          missing={missing}
          extra={
            <Btn
              variant="secondary"
              onClick={() => {
                setCreating((c) => !c);
                setError("");
              }}
            >
              {creating ? "I already have an account" : "Create account"}
            </Btn>
          }
        >
          {creating ? <UserPlus size={18} aria-hidden /> : <LogIn size={18} aria-hidden />}
          {submitting ? "Working..." : creating ? "Create account" : "Sign in"}
        </SubmitRow>
        <ErrorLine message={error} />
      </form>
    </Panel>
  );
}

/** Page header with the account menu (name, role, Sign out, plus any extra items like Leave room / All rooms). */
export function AccountHeader({
  title,
  meta,
  actions,
  extra,
}: {
  title: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  extra?: { label: string; onClick: () => void; icon?: ReactNode }[];
}) {
  const { playerName, playerRole, signOut } = useProgress();
  return (
    <PageHeader
      title={title}
      meta={meta}
      actions={actions}
      account={
        playerName
          ? { name: playerName, role: playerRole ? ROLE_LABEL[playerRole].toLowerCase() : "student", onSignOut: () => void signOut(), extra }
          : undefined
      }
    />
  );
}
