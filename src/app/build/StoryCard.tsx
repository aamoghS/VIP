"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { CheckCircle2, ChevronDown, Circle, ClipboardCheck, Flag, Lightbulb, XCircle } from "lucide-react";
import { OptionText, PromptWithCode, RichText } from "@/components/RichText";
import { CodeView, PseudoHint } from "@/components/CodeView";
import { TEAM_PSEUDO_HINT, type CodeStyle } from "@/lib/codeStyle";
import { pseudoExplain, pseudoInline, pseudoOption, toPseudocode } from "@/lib/pseudocode";
import { api } from "@/trpc/react";
import { ROLE_DUTIES, rolesFor } from "@/lib/sprint/roles";
import { cellId } from "@/lib/sprint/trace";
import type { PublicStory, StoryState, TeamId } from "@/lib/sprint/types";
import type { CheckedStory, Member } from "./phaseProps";
import {
  BAD, Badge, Btn, ScrollFade, ErrorLine, GROUND, HAIRLINE, INK, INK2, MONO, OBJECTIVE_LABEL, OK, Panel, SPACE, STEP, SURFACE, TICKET,
  cardTitle, choiceStyle, fieldStyle, heading, hint, labelStyle, pts, radioStyle,
} from "./ui";

type Props = {
  code: string;
  team: TeamId;
  story: PublicStory;
  storyState: StoryState;
  /** Explanation and trace check from the room, set once the story has been checked (here or on another device). */
  checked: CheckedStory | null;
  total: number;
  estimate?: number;
  members: Member[];
  codeStyle: CodeStyle;
  mySeat: number;
  onChanged: () => void;
};

const MIN_REASON = 10;

// Set when Mark Done succeeds so the next story card focuses its heading on mount.
let focusNextHeading = false;

function emptyMat(story: PublicStory): string[][] {
  const t = story.trace;
  if (!t || t.variables.length === 0) return [];
  return t.lines.map(() => t.variables.map(() => ""));
}

export function StoryCard({ code, team, story, storyState, checked, total, estimate, members, codeStyle, mySeat, onChanged }: Props) {
  const mat = story.trace && story.trace.variables.length > 0 ? story.trace : null;
  // The server picks the style from the team's lowest-level member; the trace key is still checked against the Python.
  // Fixed with this open story (the card remounts for the next one): a level-up or a late joiner must not swap the options under the draft.
  const [style] = useState(codeStyle);
  const variant = style === "pseudo" ? story.pseudo : undefined;
  const promptText = variant?.prompt ?? (style === "pseudo" ? pseudoInline(story.prompt) : story.prompt);
  // A pseudocode variant submits the wording it shows. Otherwise a pseudocode team sees the Python options as pseudocode but submits the Python.
  const options = variant
    ? variant.options.map((o) => ({ value: o, label: o }))
    : story.options.map((o) => ({ value: o, label: style === "pseudo" ? pseudoOption(o) : o }));
  const [draftAnswer, setAnswer] = useState(storyState.answer ?? "");
  const [draftReason, setReason] = useState(storyState.reason);
  const [draftTrace, setTrace] = useState<string[][]>(() => {
    const blank = emptyMat(story);
    const saved = storyState.trace;
    return saved.length === blank.length && saved.every((r) => r.length === blank[0]?.length) && saved.length > 0 ? saved : blank;
  });
  const [touched, setTouched] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const justChecked = useRef(false);

  useEffect(() => {
    if (focusNextHeading) {
      focusNextHeading = false;
      headingRef.current?.focus();
      headingRef.current?.scrollIntoView({ block: "start" });
    }
  }, []);

  // Advisory AI, asked separately: the check and the save never wait on it, and a failed reply shows nothing.
  const hintAsk = api.room.storyHint.useMutation();
  const whyAsk = api.room.storyWhy.useMutation();
  const check = api.room.checkAnswer.useMutation({
    onSuccess: (_result, vars) => {
      justChecked.current = true;
      onChanged();
      whyAsk.mutate({ code, team, storyIndex: vars.storyIndex, reason: vars.reason, pick: vars.answer });
    },
  });
  const complete = api.room.completeStory.useMutation({
    onSuccess: () => {
      focusNextHeading = true;
      onChanged();
    },
  });

  // The first check locks the story for the whole team, so once the room says it is checked the stored
  // answer, reason and mat win over this device's draft, and the explanation comes with the room.
  const checkedOnServer = storyState.answer !== null;
  const answer = storyState.answer ?? draftAnswer;
  const reason = checkedOnServer ? storyState.reason : draftReason;
  const trace = checkedOnServer ? storyState.trace : draftTrace;
  const result =
    check.data ??
    (checkedOnServer && checked ? { correct: storyState.correct === true, explanation: checked.explanation, traceCheck: checked.traceCheck } : null);

  const hasResult = result !== null;
  useEffect(() => {
    if (hasResult && justChecked.current) {
      justChecked.current = false;
      resultRef.current?.focus();
      resultRef.current?.scrollIntoView({ block: "center" });
    }
  }, [hasResult]);

  const locked = checkedOnServer || hasResult;
  const traceMisses = new Map((result?.traceCheck?.mismatches ?? []).map((m) => [cellId(m.row, m.variable), m]));
  const traceFilled = !mat || (trace.length > 0 && trace.every((r) => r.every((c) => c.trim() !== "")));
  const reasonOk = reason.trim().length >= MIN_REASON;
  const answerPicked = answer !== "";
  const missing = [
    !traceFilled && "trace mat",
    !answerPicked && "an answer",
    !reasonOk && `reason (at least ${MIN_REASON} characters)`,
  ].filter(Boolean) as string[];

  const setCell = (r: number, c: number, v: string) => {
    setTouched(true);
    setTrace((prev) => prev.map((row, i) => (i === r ? row.map((cell, j) => (j === c ? v : cell)) : row)));
  };

  const onCellKey = (e: KeyboardEvent<HTMLInputElement>, r: number, c: number) => {
    const dr = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!dr) return;
    e.preventDefault();
    const next = e.currentTarget.closest("table")?.querySelector<HTMLInputElement>(`[data-cell="${r + dr}-${c}"]`);
    next?.focus();
  };

  // Fewer than 4 students: one row per student, each holding several roles. None: 4 empty seats.
  const teamSize = members.length;
  const bySeat = [...members].sort((a, b) => a.seat - b.seat);
  // Rows follow members, not seat numbers, so a gap left by someone who moved cannot leave a role unheld.
  const seatRows =
    teamSize === 0
      ? Array.from({ length: 4 }, (_, i) => ({ seat: i + 1, who: undefined }))
      : bySeat.map((m) => ({ seat: m.seat, who: m }));

  const dod = [
    { done: traceFilled, label: mat ? "Trace filled" : "No trace needed for this story", noState: !mat },
    { done: locked, label: "Answer checked" },
    { done: reasonOk, label: "Reason written" },
  ];

  return (
    <Panel>
      <div style={{ display: "flex", gap: SPACE[2], flexWrap: "wrap", alignItems: "center" }}>
        <Badge>Story {story.index + 1} of {total}</Badge>
        <Badge>Objective {story.objective}: {OBJECTIVE_LABEL[story.objective]}</Badge>
        <Badge>Our estimate: <span style={{ fontFamily: MONO }}>{pts(estimate ?? story.points)}</span></Badge>
      </div>
      <h2 ref={headingRef} tabIndex={-1} style={{ ...heading, margin: `${SPACE[3]} 0 ${SPACE[2]}` }}>{story.title}</h2>
      {story.userStory && story.userStory !== story.prompt ? <p style={{ lineHeight: 1.5, margin: `0 0 ${SPACE[4]}` }}><RichText text={story.userStory} /></p> : null}

      <ul aria-label="Roles for this story (they change every story)" className="role-strip" style={{ listStyle: "none", padding: 0, margin: `0 0 ${SPACE[2]}`, display: "grid", gap: SPACE[2], gridTemplateColumns: `repeat(${seatRows.length}, minmax(0, 1fr))` }}>
        {seatRows.map(({ seat, who }, i) => {
          const roles = rolesFor(i, story.index, teamSize);
          const mine = mySeat === seat;
          return (
            <li
              key={seat}
              aria-current={mine ? "true" : undefined}
              className={mine ? "you-bar" : undefined}
              style={{
                border: HAIRLINE,
                padding: `${SPACE[2]} ${SPACE[3]}`,
                background: SURFACE,
                color: INK,
                minWidth: 0,
              }}
            >
              <strong style={{ fontSize: STEP.s1, display: "block" }}>
                Seat {seat}{who ? `: ${who.name}` : ""}{mine ? <b style={{ fontWeight: 800 }}> (You)</b> : ""}
              </strong>
              {roles.map((role) => (
                <div key={role}>
                  <div style={{ fontSize: STEP.s1, fontWeight: 700 }}>{role}</div>
                  <div style={{ fontSize: STEP.s1, lineHeight: 1.4, color: INK2 }}>{ROLE_DUTIES[role]}</div>
                </div>
              ))}
            </li>
          );
        })}
      </ul>
      <p style={{ ...hint, margin: `0 0 ${SPACE[5]}` }}>Use one team screen for the whole sprint: roles change who types, not which device, and a mat typed on another device is not sent.</p>

      {style === "pseudo" && story.index === 0 ? <PseudoHint text={TEAM_PSEUDO_HINT} /> : null}
      <div style={{ fontSize: STEP.s1up, lineHeight: 1.5, margin: `0 0 ${SPACE[3]}` }}><PromptWithCode text={promptText} style={style} /></div>
      {story.code && !mat ? <CodeView code={story.code} style={style} /> : null}

      {mat ? (
        <div style={{ margin: `${SPACE[5]} 0` }}>
          <h3 style={{ ...cardTitle, marginBottom: SPACE[2] }}>Trace mat</h3>
          <p className="mat-help-full" style={{ ...hint, fontSize: STEP.s0, margin: `0 0 ${SPACE[3]}` }}>
            Tracer: for each line, write the value of each variable after that line runs. Every cell needs something: if a variable has no value yet, or the line is skipped (an if or else that does not run), write a dash (-). Up and Down arrows move between rows. Loops: list each value in order, like 5, 3, 1.
          </p>
          <div className="mat-help-short" style={{ margin: `0 0 ${SPACE[3]}` }}>
            <p style={{ ...hint, fontSize: STEP.s0, margin: 0 }}>Write each variable after its line runs. Write - if there is no value.</p>
            <details style={{ marginTop: SPACE[1] }}>
              <summary style={{ fontWeight: 700, minHeight: 44, display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>How to fill the mat <ChevronDown className="chev" size={18} aria-hidden="true" /></summary>
              <p style={{ ...hint, fontSize: STEP.s0 }}>Every cell needs something: if a variable has no value yet, or the line is skipped (an if or else that does not run), write a dash (-). Loops: list each value in order, like 5, 3, 1.</p>
            </details>
          </div>
          <ScrollFade>
          <div className="mat-wrap">
            <table className="mat" aria-label="Trace mat: the code on the left, one cell per variable">
              <thead>
                <tr>
                  <th scope="col" className="mat-head-code">Code</th>
                  {mat.variables.map((v) => (
                    <th scope="col" key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {mat.lines.map((line, r) => (
                  <tr key={r}>
                    <th scope="row" className="mat-code">
                      <div className="mat-code-in">
                        <span className="mat-n" aria-hidden="true">{r + 1}</span>
                        <span className="mat-line" style={style === "both" ? { flexDirection: "column", alignItems: "flex-start", justifyContent: "center", padding: "4px 12px 4px 4px" } : undefined}>
                          {style === "python" ? line : toPseudocode(line)}
                          {style === "both" ? <span style={{ color: "#8fa0b8", fontSize: "0.85em" }}>{line}</span> : null}
                        </span>
                      </div>
                    </th>
                    {mat.variables.map((v, c) => {
                      const miss = traceMisses.get(cellId(r + 1, v));
                      return (
                        <td key={v} data-var={v}>
                          <input
                            type="text"
                            data-cell={`${r}-${c}`}
                            aria-label={miss ? `line ${r + 1}, ${v}, does not match, expected ${miss.expected}` : `line ${r + 1}, ${v}`}
                            value={trace[r]?.[c] ?? ""}
                            maxLength={40}
                            readOnly={locked}
                            autoComplete="off"
                            onChange={(e) => setCell(r, c, e.target.value)}
                            onKeyDown={(e) => onCellKey(e, r, c)}
                            style={{ ...fieldStyle, minWidth: "5rem", minHeight: 48, fontFamily: MONO, fontSize: STEP.s1up, background: locked ? GROUND : SURFACE }}
                          />
                          {miss ? (
                            <div style={{ display: "flex", gap: SPACE[1], alignItems: "center", padding: `${SPACE[1]} ${SPACE[2]}`, fontSize: STEP.s1, fontWeight: 700 }}>
                              <XCircle size={16} color={BAD} aria-hidden="true" style={{ flexShrink: 0 }} /> Expected: {miss.expected}
                            </div>
                          ) : null}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </ScrollFade>
        </div>
      ) : null}

      <fieldset style={{ border: "none", padding: 0, margin: `${SPACE[5]} 0` }}>
        <legend style={{ ...cardTitle, marginBottom: SPACE[2] }}>Reporter: pick the answer</legend>
        <div role="radiogroup" style={{ display: "grid", gap: SPACE[2] }}>
          {options.map(({ value: opt, label }) => {
            const picked = answer === opt;
            const mark = result && picked ? (result.correct ? OK : BAD) : null;
            return (
              <label
                key={opt}
                style={{
                  ...choiceStyle(picked, locked),
                  ...(mark ? { background: `color-mix(in srgb, ${mark} 14%, ${SURFACE})` } : null),
                }}
              >
                <input type="radio" name={`answer-${story.index}`} value={opt} data-hit-expanded checked={picked} disabled={locked} onChange={() => { setTouched(true); setAnswer(opt); }} style={radioStyle} />
                <span style={{ minWidth: 0, flex: 1 }}><OptionText text={label} /></span>
                {mark ? (result?.correct ? <CheckCircle2 size={20} color={OK} aria-label="Correct" /> : <XCircle size={20} color={BAD} aria-label="Not quite" />) : null}
              </label>
            );
          })}
        </div>
      </fieldset>

      {!locked ? (
        <div style={{ margin: `0 0 ${SPACE[5]}` }}>
          <Btn
            variant="secondary"
            disabled={hintAsk.isPending}
            onClick={() => hintAsk.mutate({ code, team, storyIndex: story.index, pick: answer || undefined })}
          >
            <Lightbulb size={20} aria-hidden /> {hintAsk.isPending ? "Thinking..." : "Hint"}
          </Btn>
          <p aria-live="polite" style={{ ...hint, marginTop: SPACE[2] }}>{hintAsk.data?.hint}</p>
        </div>
      ) : null}

      <div style={{ marginBottom: SPACE[5] }}>
        <label htmlFor={`reason-${story.index}`} style={labelStyle}>Why? Write your reason (at least {MIN_REASON} characters)</label>
        <textarea
          id={`reason-${story.index}`}
          rows={3}
          maxLength={500}
          readOnly={locked}
          value={reason}
          onChange={(e) => { setTouched(true); setReason(e.target.value); }}
          style={{ ...fieldStyle, resize: "vertical" }}
        />
        <p style={{ ...hint, marginTop: SPACE[1] }}>{reason.trim().length} characters{reasonOk ? "" : `, ${MIN_REASON - reason.trim().length} more needed`}</p>
      </div>

      <h3 style={{ ...cardTitle, marginBottom: SPACE[2] }}>Scrum Master: definition of done</h3>
      <ul style={{ listStyle: "none", padding: 0, margin: `0 0 ${SPACE[5]}`, display: "grid", gap: SPACE[1] }}>
        {dod.map((d) => (
          <li key={d.label} style={{ display: "flex", gap: SPACE[2], alignItems: "center", fontWeight: 700 }}>
            {d.done ? <CheckCircle2 size={20} aria-hidden /> : <Circle size={20} aria-hidden />}
            {d.noState ? d.label : `${d.label}: ${d.done ? "yes" : "not yet"}`}
          </li>
        ))}
      </ul>

      {!locked ? (
        <div style={{ display: "flex", gap: SPACE[3], alignItems: "center", flexWrap: "wrap" }}>
          <Btn
            disabled={missing.length > 0 || check.isPending}
            onClick={() => check.mutate({ code, team, storyIndex: story.index, answer, reason: reason.trim(), trace })}
          >
            <ClipboardCheck size={20} aria-hidden /> {check.isPending ? "Checking..." : "Check answer"}
          </Btn>
          {touched && missing.length > 0 ? <span style={{ fontWeight: 700, color: INK2 }}>Missing: {missing.join(", ")}</span> : null}
        </div>
      ) : null}
      <ErrorLine message={check.error?.message} />

      <div aria-live="polite" style={{ marginTop: SPACE[4] }}>
        {result ? (
          <div
            ref={resultRef}
            tabIndex={-1}
            className="result-box"
            style={{
              outlineOffset: 2,
              border: `3px solid ${result.correct ? OK : BAD}`,
              padding: SPACE[4],
              background: SURFACE,
            }}
          >
            <div style={{ display: "flex", gap: SPACE[2], alignItems: "center", fontWeight: 700, fontSize: STEP.s1up }}>
              {result.correct ? <CheckCircle2 size={22} aria-hidden /> : <XCircle size={22} aria-hidden />}
              {result.correct ? "Correct" : "Not quite"}
            </div>
            <p style={{ margin: `${SPACE[2]} 0 0`, lineHeight: 1.6 }}><RichText text={style === "pseudo" ? pseudoExplain(result.explanation) : result.explanation} /></p>
            {result.traceCheck ? (
              <div style={{ marginTop: SPACE[4], paddingTop: SPACE[3], borderTop: HAIRLINE }}>
                <div style={{ display: "flex", gap: SPACE[2], alignItems: "center", fontWeight: 700 }}>
                  {result.traceCheck.mismatches.length === 0 ? <CheckCircle2 size={20} aria-hidden /> : <XCircle size={20} aria-hidden />}
                  Trace mat: {result.traceCheck.matched} of {result.traceCheck.checked} key {result.traceCheck.checked === 1 ? "cell matches" : "cells match"}
                </div>
                {result.traceCheck.mismatches.length > 0 ? (
                  <ul style={{ margin: `${SPACE[2]} 0 0`, paddingLeft: SPACE[5], lineHeight: 1.6 }}>
                    {result.traceCheck.mismatches.map((m) => (
                      <li key={cellId(m.row, m.variable)}>
                        Line {m.row}, {m.variable}: you wrote <span style={{ fontFamily: MONO }}>{m.got}</span>, expected <span style={{ fontFamily: MONO }}>{m.expected}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
            {whyAsk.isPending || whyAsk.data?.feedback ? (
              <p style={{ margin: `${SPACE[3]} 0 0`, lineHeight: 1.6 }}>{whyAsk.isPending ? "Thinking..." : whyAsk.data?.feedback}</p>
            ) : null}
          </div>
        ) : null}
      </div>

      {result ? (
        <div style={{ marginTop: SPACE[4] }}>
          <Btn onClick={() => complete.mutate({ code, team, storyIndex: story.index })} disabled={complete.isPending}>
            <Flag size={20} aria-hidden /> {complete.isPending ? "Saving..." : "Mark done"}
          </Btn>
          <ErrorLine message={complete.error?.message} />
        </div>
      ) : null}
    </Panel>
  );
}

// Trace mat headers and the code column sit on a neutral surface so the input cells are the prominent part.
const th = {
  border: `2px solid ${INK}`,
  padding: `${SPACE[2]} ${SPACE[3]}`,
  background: GROUND,
  color: INK,
  fontWeight: 700,
  textAlign: "center" as const,
};
