import { NextResponse } from "next/server";
import { getDb } from "@/server/db";
import { questions } from "@/server/db/schema";
import { NoQuestionsError, createQuestionLoader } from "./loader";

/** Every question, with answers, from the `questions` table. Server only: never return these objects to a client. */
export const loadQuestions = createQuestionLoader(() => getDb().select().from(questions).orderBy(questions.id));

export function questionsUnavailable(error: unknown) {
  if (error instanceof NoQuestionsError) {
    return NextResponse.json({ error: error.message }, { status: 503 });
  }
  console.error("Failed to load questions", error);
  return NextResponse.json({ error: "Failed to load questions" }, { status: 500 });
}
