import { NextResponse } from "next/server";
import { codeStyleForLevel } from "@/lib/codeStyle";
import { practiceTier, targetTier } from "@/lib/practice/targeting";
import { pickQuestion } from "@/server/questions/pick";
import { loadQuestions, questionsUnavailable } from "@/server/questions/store";

export const dynamic = "force-dynamic";

function count(value: string | null) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export async function GET(request: Request) {
  const search = new URL(request.url).searchParams;
  const topic = search.get("topic");
  const attempted = count(search.get("attempted"));
  const correct = Math.min(count(search.get("correct")), attempted);
  const exclude = (search.get("exclude") ?? "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n))
    .slice(-50);

  // The student's level sets the tier ceiling and the code style. It only picks practice questions, so the client's word is enough.
  const level = Math.min(100, Math.max(1, Math.floor(count(search.get("level")) || 1)));
  const tier = practiceTier({ level, levelProgress: count(search.get("progress")), perf: targetTier({ attempted, correct }) });

  let all;
  try {
    all = await loadQuestions();
  } catch (error) {
    return questionsUnavailable(error);
  }

  const selected = pickQuestion(all, { topic, tier, exclude, style: codeStyleForLevel(level), maxTier: tier });
  if (!selected) {
    return NextResponse.json({ error: "No questions found for this topic." }, { status: 404 });
  }
  return NextResponse.json(selected, { headers: { "Cache-Control": "no-store" } });
}
