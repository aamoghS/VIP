import { NextResponse } from "next/server";
import { getDb } from "@/server/db";
import { questions } from "@/server/db/schema";
import { rowToQuestion } from "./pick";
import type { Question } from "./bank";

// Questions change rarely and Neon scales to zero, so keep them in memory per server instance.
const TTL_MS = 5 * 60 * 1000;

let cache: { at: number; questions: Question[] } | undefined;
let inflight: Promise<Question[]> | undefined;

export class NoQuestionsError extends Error {
  constructor() {
    super("No questions loaded");
  }
}

async function fetchQuestions() {
  const rows = await getDb().select().from(questions).orderBy(questions.id);
  // An empty table is never cached, so a fresh seed shows up on the next request.
  if (rows.length === 0) throw new NoQuestionsError();
  const loaded = rows.map(rowToQuestion);
  cache = { at: Date.now(), questions: loaded };
  return loaded;
}

export async function loadQuestions(): Promise<Question[]> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.questions;
  inflight ??= fetchQuestions().finally(() => {
    inflight = undefined;
  });
  return inflight;
}

export function questionsUnavailable(error: unknown) {
  if (error instanceof NoQuestionsError) {
    return NextResponse.json({ error: error.message }, { status: 503 });
  }
  console.error("Failed to load questions", error);
  return NextResponse.json({ error: "Failed to load questions" }, { status: 500 });
}
