import { CRITICAL_THINKING_QUESTIONS, QUESTIONS, type Question } from "./bank";
import type { QuestionRow } from "./pick";

const toRow = (q: Question, critical: boolean): QuestionRow => ({
  id: q.id,
  topic: q.topic,
  type: q.type,
  prompt: q.question,
  options: q.options,
  currentAnswer: q.currentAnswer,
  reasoning: q.reasoning,
  complexity: q.complexity ?? null,
  bloomLevel: q.bloomLevel ?? null,
  critical,
});

// The code bank is only the seed source. The app reads the questions table.
export const bankRows = (): QuestionRow[] => [
  ...QUESTIONS.map((q) => toRow(q, false)),
  ...CRITICAL_THINKING_QUESTIONS.map((q) => toRow(q, true)),
];
