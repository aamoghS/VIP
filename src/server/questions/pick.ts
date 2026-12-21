import type { questions } from "@/server/db/schema";
import type { Question } from "./bank";
import type { Tier } from "@/lib/practice/targeting";
import type { CodeStyle } from "@/lib/codeStyle";
import { pseudoReadable } from "@/lib/pseudocode";

export type QuestionRow = typeof questions.$inferSelect;

/** The one place a `questions` row becomes a Question. `critical` is not used by selection. */
export function rowToQuestion(row: QuestionRow): Question {
  return {
    id: row.id,
    topic: row.topic,
    type: row.type,
    question: row.prompt,
    options: row.options,
    currentAnswer: row.currentAnswer,
    reasoning: row.reasoning,
    complexity: row.complexity ?? undefined,
    bloomLevel: (row.bloomLevel ?? undefined) as Question["bloomLevel"],
  };
}

export function tierOf(q: Question): Tier {
  if (q.id >= 900) return (q.complexity ?? 2) >= 3 ? 3 : 2;
  if (q.id >= 300) return Math.min(3, Math.max(1, q.complexity ?? 2)) as Tier;
  if (q.id >= 200) return 1;
  if (q.id >= 100) return 2;
  return 1;
}

export function findQuestion(all: Question[], id: number): Question | undefined {
  return all.find((q) => q.id === id);
}

export type PublicQuestion = Pick<Question, "id" | "topic" | "type" | "question" | "options" | "complexity" | "bloomLevel"> & {
  tier: Tier;
};

// Keyed by the object, not the id: a reload from the table builds new objects, so an edited question is judged again.
const READABLE = new WeakMap<Question, boolean>();
/** Cached: can a student who sees only pseudocode read this question's text and options? */
export function isPseudoReadable(q: Question): boolean {
  let ok = READABLE.get(q);
  if (ok === undefined) READABLE.set(q, (ok = pseudoReadable(q)));
  return ok;
}

/**
 * `maxTier` is a hard ceiling: once the unseen questions at or below it run out, a seen one is repeated
 * instead of jumping to a harder tier. Without it the nearest tier wins, whatever its distance.
 */
export function pickQuestion(
  all: Question[],
  { topic, tier, exclude = [], style, maxTier }: { topic?: string | null; tier: Tier; exclude?: number[]; style?: CodeStyle; maxTier?: Tier },
): PublicQuestion | null {
  let pool = topic ? all.filter((q) => q.topic === topic) : [];
  if (pool.length === 0) pool = all;
  const inTopic = pool;
  // Pseudocode-only students skip questions that quote Python syntax in their prose or options, unless that leaves nothing.
  if (style === "pseudo") {
    const readable = pool.filter(isPseudoReadable);
    if (readable.length > 0) pool = readable;
  }
  if (maxTier) {
    const capped = pool.filter((q) => tierOf(q) <= maxTier);
    const cappedAny = inTopic.filter((q) => tierOf(q) <= maxTier);
    if (capped.length > 0) pool = capped;
    else if (cappedAny.length > 0) pool = cappedAny;
  }

  const skip = new Set(exclude);
  let candidates = pool.filter((q) => !skip.has(q.id));
  if (candidates.length === 0) {
    const last = exclude[exclude.length - 1];
    candidates = pool.filter((q) => q.id !== last);
    if (candidates.length === 0) candidates = pool;
  }
  if (candidates.length === 0) return null;

  // distance first; on a tie the lower tier wins
  const rank = (q: Question) => Math.abs(tierOf(q) - tier) * 10 + (tierOf(q) > tier ? 1 : 0);
  const best = Math.min(...candidates.map(rank));
  const nearest = candidates.filter((q) => rank(q) === best);
  const q = nearest[Math.floor(Math.random() * nearest.length)];
  return {
    id: q.id,
    topic: q.topic,
    type: q.type,
    question: q.question,
    options: q.options,
    complexity: q.complexity,
    bloomLevel: q.bloomLevel,
    tier: tierOf(q),
  };
}
