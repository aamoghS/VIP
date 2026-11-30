"use client";

import React, { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useProgress } from "@/context/ProgressContext";
import { Ticket } from "@/components/Ticket";
import { weakestTopic, type TopicStat } from "@/lib/practice/targeting";
import { PromptWithCode, OptionText } from "@/components/RichText";
import { PseudoHint } from "@/components/CodeView";
import { codeStyleForLevel, type CodeStyle } from "@/lib/codeStyle";
import { pseudoExplain, pseudoInline, pseudoOption } from "@/lib/pseudocode";
import { CheckCircle, Lock, XCircle, Loader2, ArrowRight, Lightbulb } from "lucide-react";
import { api } from "@/trpc/react";

type Question = {
  id: number;
  topic: string;
  type: string;
  question: string;
  options: string[];
  tier?: number;
  style: CodeStyle;
};

type EvaluationResult = {
  isCorrect: boolean;
  message: string;
  reasoning?: string;
  correctAnswer?: string;
};

const SEEN_KEY = "vip:seen";
const SEEN_CAP = 40;

function readSeen(): number[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((n): n is number => Number.isInteger(n)) : [];
  } catch {
    return [];
  }
}

function writeSeen(ids: number[]) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(ids.slice(-SEEN_CAP)));
  } catch {}
}

async function fetchQuestion(urlTopic: string | null, topicStats: Record<string, TopicStat>, level: number, levelProgress: number): Promise<Question> {
  const topic = urlTopic ?? weakestTopic(topicStats);
  const stat = topicStats[topic];
  const seen = readSeen();
  const params = new URLSearchParams({
    topic,
    attempted: String(stat?.attempted ?? 0),
    correct: String(stat?.correct ?? 0),
    level: String(level),
    progress: String(levelProgress),
  });
  if (seen.length) params.set("exclude", seen.slice(-50).join(","));
  const res = await fetch(`/api/questions?${params}`);
  if (!res.ok) throw new Error("Failed to fetch question");
  const q: Omit<Question, "style"> = await res.json();
  writeSeen([...seen.filter((id) => id !== q.id), q.id]);
  // The style is fixed with the question: leveling up mid-question must not swap the code under the student.
  return { ...q, style: codeStyleForLevel(level) };
}

// Trophy icons as SVG components (no emojis in UI)
const TrophyIcons = {
  variables: () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2v2m0 16v2M5.6 6.4L9.4 10.2m-8.5 0l3.8 3.8M20.4 10.2l-3.8 3.8m-3.2-12.8v-2m0 16v2"/><path d="M4.2 4h15.6l-3 16H7.2L4.2 4z"/><path d="M12 9a4 4 0 0 0-4 4c0 1.5.8 2.7 2 3.5L12 19l2-2.5c1.2-.8 2-2 2-3.5a4 4 0 0 0-4-4Z"/></svg>,
  logic: () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>,
  loops: () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21.5 2v6h-6M2.5 22v-6h6M21.5 22a1 1 0 0 0 1-1 1 1 0 0 0-1-1h-2m5 2h-5"/><path d="M21.5 2a1 1 0 0 0 1 1v2H2v-2a1 1 0 0 0 1-1"/></svg>,
  functions: () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 18a3 3 0 0 0 3 3 3 3 0 0 0 3-3"/><path d="M9 3a3 3 0 0 0 3-3 3 3 0 0 0-3 3"/><path d="M9 3v12a3 3 0 0 0 6 0V3"/><path d="M15 21l-6 0"/></svg>,
  debugging: () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 10a2 2 0 0 1-2-2v-2m0 0a2 2 0 0 0-4 0v2m0 0H6m6 0a2 2 0 0 0-2 2v2m0 0a2 2 0 0 1-2 2h-2m0 0V6"/><path d="M18 14a2 2 0 0 1-2 2h-2"/></svg>,
  algorithms: () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 21l6-6"/><path d="M15 9l9 9"/><path d="M21 3l-6 6"/><path d="M3 9l9 9"/></svg>,
};

function renderTrophyIcon(iconKey: string, size: number = 24) {
  const Icon = TrophyIcons[iconKey as keyof typeof TrophyIcons];
  return Icon ? <Icon /> : null;
}

function ConfettiPiece({ index }: { index: number }) {
  const [t] = useState(() => ({
    x: Math.random() * window.innerWidth,
    y: Math.random() * window.innerHeight,
    rotate: Math.random() * 360,
    duration: 1 + Math.random(),
  }));
  return (
    <div
      className="confetti-piece"
      style={{
        '--cx': `${window.innerWidth / 2}px`,
        '--cy': `${window.innerHeight / 2}px`,
        '--tx': `${t.x}px`,
        '--ty': `${t.y}px`,
        '--rot': `${t.rotate}deg`,
        animationDuration: `${t.duration}s`,
        position: 'absolute', top: 0, left: 0, width: 10, height: 10, borderRadius: '50%', background: ['var(--ink)', 'var(--ticket)', 'var(--ok)'][index % 3],
      } as React.CSSProperties}
    />
  );
}

export default function ToolboxPage() {
  return (
    <Suspense fallback={null}>
      <Toolbox />
    </Suspense>
  );
}

function Toolbox() {
  const topic = useSearchParams().get("topic");
  const { addXp, incrementQuestionsSolved, recordAnswer, saveExplanation, playerName, topicStats, authReady, currentLevel, levelProgress } = useProgress();
  const [attempts, setAttempts] = useState(0);
  const [answered, setAnswered] = useState(0);

  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const [evaluated, setEvaluated] = useState(false);
  const [round, setRound] = useState(0);
  const [isCorrect, setIsCorrect] = useState(false);
  const [evalMessage, setEvalMessage] = useState("");
  const [reasoningText, setReasoningText] = useState("");
  const [showConfetti, setShowConfetti] = useState(false);
  const [whySaved, setWhySaved] = useState(false);
  const [why, setWhy] = useState("");
  const [whyTouched, setWhyTouched] = useState(false);
  const hasWhy = why.trim().length > 0;

  const { data: question, isLoading } = useQuery({
    queryKey: ["question", topic, round],
    queryFn: () => fetchQuestion(topic, topicStats, currentLevel, levelProgress),
    enabled: authReady,
    staleTime: Infinity,
  });

  // Advisory AI: a failed or missing reply never blocks anything. Both are reset in handleNextQuestion.
  const hintMutation = api.coach.practiceHint.useMutation();
  const whyFeedback = api.coach.practiceWhy.useMutation();

  const explain = (text: string) => (question?.style === "pseudo" ? pseudoExplain(text) : text);

  const evaluateMutation = useMutation({
    mutationFn: async ({ questionId, answer, attempt }: { questionId: number; answer: string; attempt: number }): Promise<EvaluationResult> => {
      const res = await fetch("/api/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionId, studentAnswer: answer, attempt })
      });
      if (!res.ok) throw new Error("Failed to evaluate");
      return res.json();
    },
    onSuccess: (data) => {
      setEvaluated(true);
      setIsCorrect(data.isCorrect);

      if (question) {
        recordAnswer(question.topic, data.isCorrect);
      }

      if (data.isCorrect) {
        setEvalMessage("");
        setReasoningText(explain(data.reasoning || ""));
        setShowConfetti(true);
        addXp(100);
        incrementQuestionsSolved?.();
      } else {
        const newAttempts = attempts + 1;
        setAttempts(newAttempts);

        if (newAttempts >= 2) {
          // Name the answer the way the options were written: pseudocode students saw pseudocode.
          const right = data.correctAnswer ?? "";
          setEvalMessage(`The correct answer was: ${question?.style === "pseudo" ? pseudoOption(right) : right}`);
          setReasoningText(explain(data.reasoning || ""));
        } else {
          setEvalMessage("Try again.");
          setReasoningText("");
          setTimeout(() => {
            setEvaluated(false);
            setSelectedAnswer(null);
            setIsCorrect(false);
          }, 1000);
        }
      }
    },
    onError: () => {
      setEvaluated(false);
      setSelectedAnswer(null);
    },
  });

  const handleNextQuestion = () => {
    setEvaluated(false);
    setSelectedAnswer(null);
    setIsCorrect(false);
    setAttempts(0);
    setAnswered((n) => n + 1);
    setReasoningText("");
    setShowConfetti(false);
    setWhy("");
    setWhyTouched(false);
    setWhySaved(false);
    hintMutation.reset();
    whyFeedback.reset();
    setRound((n) => n + 1);
  };

  const handleEvaluate = (answer: string) => {
    if (!question) return;
    setSelectedAnswer(answer);
    evaluateMutation.mutate({ questionId: question.id, answer, attempt: attempts + 1 });
  };

  if (!authReady || isLoading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', minHeight: '60vh', gap: '1.5rem' }}>
        <div className="spin-slow">
          <Loader2 size={48} color="var(--ink)" />
        </div>
        <p style={{ color: 'var(--ink-2)' }}>Loading your question</p>
      </div>
    );
  }

  if (!question) return <div className="page">Could not load a question. Reload the page to try again.</div>;

  const style = question.style;
  const topicName = question.topic.charAt(0).toUpperCase() + question.topic.slice(1);
  const finished = evaluated && (isCorrect || attempts >= 2);

  return (
    <div className="page">
      <h1 className="page-title">Practice</h1>
      <p className="lede" style={{ marginBottom: "var(--space-6)" }}>
        Change one line in your head, pick what happens, then say why.
      </p>

      {showConfetti && (
        <div
          aria-hidden="true"
          style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, pointerEvents: 'none', zIndex: 100 }}
        >
          {[...Array(20)].map((_, i) => (
            <ConfettiPiece key={i} index={i} />
          ))}
        </div>
      )}

      <div className="fade-up">
        <Ticket tone="plain" stub={`Q ${answered + 1}`} stubNote={question.tier ? `${topicName} · Level ${question.tier}` : topicName}>
        <div style={{ padding: 'var(--space-2)' }}>
          <div style={{ marginBottom: 'var(--space-5)', fontSize: 'var(--step-1)', lineHeight: 1.5, letterSpacing: 0, fontWeight: 700 }}>
            {style === "pseudo" && answered === 0 ? <PseudoHint /> : null}
            <PromptWithCode text={style === "pseudo" ? pseudoInline(question.question) : question.question} style={style} />
          </div>

            <div role="group" aria-label="Answer options" style={{ display: 'grid', gap: 'var(--space-3)' }}>
              {question.options.map((opt, index) => {
                const chosen = selectedAnswer === opt;
                const showResult = evaluated && chosen;
                const resultColor = isCorrect ? 'var(--ok)' : 'var(--bad)';
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => !evaluated && !evaluateMutation.isPending && handleEvaluate(opt)}
                    disabled={evaluated || evaluateMutation.isPending}
                    aria-pressed={chosen}
                    style={{
                      minHeight: '44px',
                      padding: 'var(--space-3) var(--space-4)',
                      background: chosen ? 'rgba(26, 35, 50, 0.06)' : 'var(--surface)',
                      border: '2px solid',
                      borderColor: showResult ? resultColor : 'var(--ink)',
                      borderRadius: 0,
                      color: 'var(--ink)',
                      fontSize: 'var(--step-0)',
                      cursor: evaluated || evaluateMutation.isPending ? 'default' : 'pointer',
                      textAlign: 'left',
                                            display: 'flex',
                      alignItems: 'baseline',
                      gap: 'var(--space-3)',
                    }}
                  >
                    <span style={{ fontWeight: 700 }} aria-hidden="true">{String.fromCharCode(65 + index)}</span>
                    <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                      <OptionText text={style === "pseudo" ? pseudoOption(opt) : opt} />
                    </span>
                  </button>
                );
              })}
            </div>

          {!finished && playerName && (
            <div style={{ marginTop: 'var(--space-4)' }}>
              <button
                type="button"
                className="btn"
                disabled={hintMutation.isPending}
                onClick={() => hintMutation.mutate({ questionId: question.id })}
              >
                <Lightbulb size={16} aria-hidden="true" />
                {hintMutation.isPending ? "Thinking..." : "Hint"}
              </button>
              <p aria-live="polite" className="meta" style={{ marginTop: 'var(--space-2)', maxWidth: '46rem' }}>
                {hintMutation.data?.hint}
              </p>
            </div>
          )}

          <div aria-live="polite">
            {evaluateMutation.isError && (
              <p style={{ marginTop: 'var(--space-3)', color: 'var(--bad)' }}>Could not check that answer. Pick it again.</p>
            )}
            {evaluated && (
              <div style={{ marginTop: 'var(--space-5)', paddingTop: 'var(--space-5)', borderTop: '1px solid rgba(26, 35, 50, 0.2)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', color: isCorrect ? 'var(--ok)' : 'var(--bad)' }}>
                  {isCorrect ? <CheckCircle size={28} aria-hidden="true" /> : <XCircle size={28} aria-hidden="true" />}
                  <strong style={{ fontSize: 'var(--step-2)', letterSpacing: '-0.02em', lineHeight: 1.1 }}>
                    {isCorrect ? "Correct" : "Not quite"}
                  </strong>
                  {isCorrect && <span className="badge" style={{ color: 'var(--ink)' }}>+100 XP</span>}
                </div>

                {evalMessage && <p style={{ marginTop: 'var(--space-3)' }}>{evalMessage}</p>}
                {finished && reasoningText && (
                  <p style={{ marginTop: 'var(--space-3)', color: 'var(--ink-2)', maxWidth: '46rem' }}>{reasoningText}</p>
                )}

                {finished && !whySaved && (
                  <form
                    style={{ marginTop: 'var(--space-5)', maxWidth: '46rem' }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!question || !hasWhy) return;
                      saveExplanation(question.topic, why);
                      setWhySaved(true);
                      if (playerName) whyFeedback.mutate({ questionId: question.id, why: why.trim().slice(0, 500), pick: selectedAnswer ?? undefined });
                    }}
                  >
                    <div>
                      <label htmlFor="why" style={{ display: 'block', fontWeight: 700, marginBottom: 'var(--space-2)' }}>
                        Why does that happen? (optional)
                      </label>
                      <textarea
                        id="why"
                        value={why}
                        onChange={(e) => {
                          setWhy(e.target.value);
                          setWhyTouched(true);
                        }}
                        rows={3}
                        maxLength={2000}
                        style={{ width: '100%', padding: 'var(--space-3)', border: '2px solid var(--ink)', background: 'var(--surface)', borderRadius: 0, color: 'var(--ink)', resize: 'vertical' }}
                      />
                      {whyTouched && !hasWhy && <div className="field-error">Write a sentence to save your reason.</div>}
                    </div>
                    <button type="submit" className="btn btn-primary" disabled={!hasWhy} style={{ marginTop: 'var(--space-3)' }}>
                      {!hasWhy && <Lock size={16} aria-hidden="true" />}
                      Save my reason
                    </button>
                  </form>
                )}
                {whySaved && <p className="meta" style={{ marginTop: 'var(--space-3)' }}>Reason saved.</p>}
                <p aria-live="polite" className="meta" style={{ marginTop: 'var(--space-2)', maxWidth: '46rem' }}>
                  {whyFeedback.isPending ? "Thinking..." : whyFeedback.data?.feedback}
                </p>

                {finished && (
                  <button type="button" className="btn btn-primary" onClick={handleNextQuestion} style={{ marginTop: 'var(--space-5)' }}>
                    Next question <ArrowRight size={18} aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
        </Ticket>
      </div>
    </div>
  );
}
