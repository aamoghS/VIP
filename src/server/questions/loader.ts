import { rowToQuestion, type QuestionRow } from "./pick";
import type { Question } from "./bank";

export class NoQuestionsError extends Error {
  constructor() {
    super("No questions loaded");
  }
}

/**
 * Wraps a row fetch in a per-instance memory cache. Questions change rarely and Neon scales to zero.
 * Concurrent callers share one fetch. An empty table or a failed fetch is never cached, so a fresh seed
 * or a recovered database shows up on the next request.
 */
export function createQuestionLoader(
  fetchRows: () => Promise<QuestionRow[]>,
  { ttlMs = 5 * 60 * 1000, now = Date.now, fetchTimeoutMs = 5000 } = {},
) {
  let cache: { at: number; questions: Question[] } | undefined;
  let inflight: Promise<Question[]> | undefined;

  async function fetchQuestions() {
    // A stalled connection must not pin `inflight` and block every caller on this instance.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Loading questions timed out")), fetchTimeoutMs);
    });
    const rows = await Promise.race([fetchRows(), timeout]).finally(() => clearTimeout(timer));
    if (rows.length === 0) throw new NoQuestionsError();
    const loaded = rows.map(rowToQuestion);
    cache = { at: now(), questions: loaded };
    return loaded;
  }

  return async function loadQuestions(): Promise<Question[]> {
    if (cache && now() - cache.at < ttlMs) return cache.questions;
    inflight ??= fetchQuestions().finally(() => {
      inflight = undefined;
    });
    return inflight;
  };
}
