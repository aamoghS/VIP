"use client";

import { useState } from "react";
import { useProgress } from "@/context/ProgressContext";

const field = {
  width: "100%",
  minHeight: "44px",
  background: "var(--surface)",
  color: "var(--ink)",
  border: "2px solid var(--ticket)",
  borderRadius: 0,
  padding: "0.35rem 0.5rem",
  font: "inherit",
  fontSize: "var(--step-0)",
} as const;

const errorStyle = { color: "#ffb4b6", fontSize: "var(--step--1)", marginTop: "2px" } as const;

function validateName(value: string) {
  const v = value.trim();
  return v.length < 2 || v.length > 24 ? "Name must be 2 to 24 characters." : undefined;
}

function validatePassword(value: string) {
  return value.length < 4 ? "Password must be 4 or more characters." : undefined;
}

export default function PlayerLogin() {
  const { playerName, playerRole, signIn, signUp, signOut } = useProgress();
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);

  const [values, setValues] = useState({ name: "", password: "" });
  const [touched, setTouched] = useState({ name: false, password: false });
  const [isSubmitting, setSubmitting] = useState(false);
  const nameError = validateName(values.name);
  const passwordError = validatePassword(values.password);

  const submit = async (next: "login" | "create") => {
    setTouched({ name: true, password: true });
    if (nameError || passwordError) return;
    setError("");
    setSubmitting(true);
    try {
      const message = next === "create" ? await signUp(values.name, values.password) : await signIn(values.name, values.password);
      if (message) setError(message);
      else {
        setValues({ name: "", password: "" });
        setTouched({ name: false, password: false });
      }
    } catch {
      setError(next === "create" ? "Could not create that player." : "Could not sign in.");
    } finally {
      setSubmitting(false);
    }
  };

  if (playerName) {
    return (
      <div className="pl-user" style={{ marginBottom: "0.9rem" }}>
        <div style={{ color: "var(--ticket)", fontWeight: 700, fontSize: "var(--step-0)" }}>{playerName}{playerRole === "teacher" ? " (Teacher)" : ""}</div>
        <button
          type="button"
          onClick={() => void signOut()}
          className="btn"
          style={{ marginTop: "0.35rem", color: "#d5e0e8", borderColor: "#d5e0e8", padding: "0.2rem 0.75rem", fontSize: "var(--step--1)" }}
        >
          Sign out
        </button>
      </div>
    );
  }

  return (
    <div className="pl">
    <button type="button" className="btn btn-primary pl-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
      Sign in
    </button>
    <form
      className="pl-form"
      data-open={open}
      style={{ display: "flex", flexDirection: "column", gap: "0.5rem", marginBottom: "0.9rem" }}
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void submit("login");
      }}
    >
      <div>
        <input
          value={values.name}
          onChange={(event) => { const name = event.target.value; setValues((v) => ({ ...v, name })); }}
          onBlur={() => setTouched((t) => ({ ...t, name: true }))}
          placeholder="Name"
          aria-label="Name"
          autoComplete="username"
          aria-invalid={!!nameError && touched.name}
          style={field}
        />
        {touched.name && nameError && <div style={errorStyle}>{nameError}</div>}
      </div>
      <div>
        <input
          value={values.password}
          onChange={(event) => { const password = event.target.value; setValues((v) => ({ ...v, password })); }}
          onBlur={() => setTouched((t) => ({ ...t, password: true }))}
          placeholder="Password"
          aria-label="Password"
          type="password"
          autoComplete="current-password"
          aria-invalid={!!passwordError && touched.password}
          style={field}
        />
        {touched.password && passwordError && <div style={errorStyle}>{passwordError}</div>}
      </div>
      <div style={{ display: "flex", gap: "0.5rem" }}>
        <button type="submit" disabled={isSubmitting} className="btn btn-primary" style={{ flex: 1, padding: "0.25rem 0.5rem" }}>
          Sign in
        </button>
        <button
          type="button"
          disabled={isSubmitting}
          className="btn"
          onClick={() => void submit("create")}
          style={{ flex: 1, padding: "0.25rem 0.5rem", color: "var(--ticket)", borderColor: "var(--ticket)" }}
        >
          Create
        </button>
      </div>
      {error && <div style={errorStyle} role="alert">{error}</div>}
    </form>
    </div>
  );
}
