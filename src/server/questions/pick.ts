import type { questions } from "@/server/db/schema";
import type { Tier } from "@/lib/practice/targeting";
import type { Question } from "./bank";

export type QuestionRow = typeof questions.$inferSelect;

// The one place a DB row becomes the in-memory Question. `critical` is not used by selection.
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

export type PublicQuestion = Pick<Question, "id" | "topic" | "type" | "question" | "options" | "complexity" | "bloomLevel"> & {
  tier: Tier;
};

export function pickQuestion(
  all: Question[],
  { topic, tier, exclude = [] }: { topic?: string | null; tier: Tier; exclude?: number[] },
): PublicQuestion | null {
  let pool = topic ? all.filter((q) => q.topic === topic) : [];
  if (pool.length === 0) pool = all;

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
