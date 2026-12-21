import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { codeStyleForLevel, type CodeStyle } from "@/lib/codeStyle";
import { getLevelFromXp } from "@/lib/level";
import { authedProcedure, createTRPCRouter } from "@/server/api/trpc";
import { countAttempt } from "@/server/auth/rateLimit";
import { getDb } from "@/server/db";
import { players } from "@/server/db/schema";
import {
  FALLBACK_HINT, STUDENT_TEXT_MAX, askGemini, buildHintPrompt, buildWhyPrompt, practiceContext, safeHint,
  type QuestionContext,
} from "@/server/gemini";
import { findQuestion } from "@/server/questions/pick";
import { loadQuestions } from "@/server/questions/store";

export const AI_MAX_PER_WINDOW = 20;
export const AI_MAX_GLOBAL = 300;

/** Counts one request, then reports whether the bucket is over its cap. A database error counts as over, so the AI path fails closed. */
export async function overAiLimit(kind: "hint" | "why", playerId: string): Promise<boolean> {
  try {
    if (await countAttempt(`${kind}:${playerId}`, AI_MAX_PER_WINDOW)) return true;
    return await countAttempt("ai:all", AI_MAX_GLOBAL);
  } catch {
    return true;
  }
}

/** Hint text from Gemini, or the fixed nudge when the cap is hit, Gemini fails, or the hint would give the answer away. */
export async function hintFor(playerId: string, ctx: QuestionContext): Promise<string> {
  if (await overAiLimit("hint", playerId)) return FALLBACK_HINT;
  return safeHint(await askGemini(buildHintPrompt(ctx)), ctx) ?? FALLBACK_HINT;
}

/** One sentence on the student's reason, or null (cap hit, Gemini failed). */
export async function whyFeedbackFor(playerId: string, ctx: QuestionContext, reason: string, pick?: string): Promise<string | null> {
  if (await overAiLimit("why", playerId)) return null;
  return askGemini(buildWhyPrompt(ctx, reason, pick));
}

const pick = z.string().max(300).optional();

export const coachRouter = createTRPCRouter({
  /** Practice hint. Takes the question id; the server finds the question and the student's level. */
  practiceHint: authedProcedure
    .input(z.object({ questionId: z.number().int() }))
    .mutation(async ({ input, ctx }) => {
      try {
        const q = findQuestion(await loadQuestions(), input.questionId);
        if (!q) return { hint: FALLBACK_HINT };
        const style = await practiceStyle(ctx.player.id);
        return { hint: await hintFor(ctx.player.id, practiceContext(q, style)) };
      } catch {
        return { hint: FALLBACK_HINT };
      }
    }),

  /** Feedback on a saved practice "Why". Advisory: the save already happened on the client. */
  practiceWhy: authedProcedure
    .input(z.object({ questionId: z.number().int(), why: z.string().trim().min(1).max(STUDENT_TEXT_MAX), pick }))
    .mutation(async ({ input, ctx }) => {
      try {
        const q = findQuestion(await loadQuestions(), input.questionId);
        if (!q) return { feedback: null };
        const style = await practiceStyle(ctx.player.id);
        return { feedback: await whyFeedbackFor(ctx.player.id, practiceContext(q, style), input.why, input.pick) };
      } catch {
        return { feedback: null };
      }
    }),
});

async function practiceStyle(playerId: string): Promise<CodeStyle> {
  const [row] = await getDb()
    .select({ xp: sql<string | null>`${players.progress}->>'xp'` })
    .from(players)
    .where(eq(players.id, playerId))
    .limit(1);
  return codeStyleForLevel(getLevelFromXp(Number(row?.xp)));
}
