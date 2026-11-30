// Pure logic checks, no DB: npx tsx scripts/check-question-picker.ts
import { strict as assert } from "node:assert";
import { TOPICS, targetTier, weakestTopic, type Tier } from "../src/lib/practice/targeting";
import { pickQuestion, rowToQuestion, tierOf } from "../src/server/questions/pick";
import { CRITICAL_THINKING_QUESTIONS, QUESTIONS } from "../src/server/questions/bank";
import { bankRows } from "../src/server/questions/seed-rows";

// Same path the app takes: table row -> rowToQuestion -> picker. Bank data stands in for the table.
const ROWS = bankRows();
const ALL = ROWS.map(rowToQuestion);
const pick = (o: Parameters<typeof pickQuestion>[1]) => {
  const q = pickQuestion(ALL, o);
  assert(q, "expected a question");
  return q;
};

assert.equal(ROWS.length, QUESTIONS.length + CRITICAL_THINKING_QUESTIONS.length);
assert.equal(new Set(ROWS.map((r) => r.id)).size, ROWS.length, "duplicate question id breaks upsert by id");
assert.equal(ROWS.filter((r) => r.critical).length, CRITICAL_THINKING_QUESTIONS.length);
assert.equal(pickQuestion([], { tier: 1 }), null);

assert.equal(targetTier(undefined), 1);
assert.equal(targetTier({ attempted: 1, correct: 1 }), 1);
assert.equal(targetTier({ attempted: 10, correct: 4 }), 1);
assert.equal(targetTier({ attempted: 4, correct: 3 }), 2);
assert.equal(targetTier({ attempted: 6, correct: 6 }), 3);
assert.equal(targetTier({ attempted: 12, correct: 5 }), 1);

for (let i = 0; i < 100; i++) {
  assert.equal(pick({ topic: "loops", tier: targetTier() }).tier, 1);
  assert.equal(pick({ topic: "loops", tier: targetTier({ attempted: 8, correct: 8 }) }).tier, 3);
  assert.equal(pick({ topic: "loops", tier: targetTier({ attempted: 8, correct: 2 }) }).tier, 1);
  assert.equal(pick({ topic: "debugging", tier: 2 }).topic, "debugging");
  assert.equal(pick({ topic: "nonsense", tier: 1 }).tier, 1);
}

for (const topic of TOPICS) {
  const pool = ALL.filter((q) => q.topic === topic);
  const seen: number[] = [];
  for (let i = 0; i < pool.length; i++) {
    const q = pick({ topic, tier: 2, exclude: seen });
    assert(!seen.includes(q.id), `repeat before exhaustion in ${topic}`);
    seen.push(q.id);
  }
  const after = pick({ topic, tier: 2, exclude: seen });
  assert.notEqual(after.id, seen[seen.length - 1], "exhausted pool repeats most recent id");
}

const leaked = JSON.stringify(ALL.map((q) => pick({ topic: q.topic, tier: tierOf(q), exclude: [] })));
assert(!leaked.includes("currentAnswer") && !leaked.includes("reasoning"));
for (let i = 0; i < 50; i++) {
  const q = pick({ tier: 1 }) as Record<string, unknown>;
  assert(!("currentAnswer" in q) && !("reasoning" in q));
}

// The row mapper keeps what grading and display need.
for (const src of [...QUESTIONS, ...CRITICAL_THINKING_QUESTIONS]) {
  const mapped = ALL.find((q) => q.id === src.id);
  assert(mapped, `question ${src.id} lost in mapping`);
  assert.equal(mapped.question, src.question);
  assert.deepEqual(mapped.options, src.options);
  assert.equal(mapped.currentAnswer, src.currentAnswer);
  assert.equal(mapped.reasoning, src.reasoning);
  assert.equal(mapped.complexity, src.complexity);
  assert.equal(mapped.bloomLevel, src.bloomLevel);
}

const w = weakestTopic({ variables: { attempted: 3, correct: 3 }, logic: { attempted: 3, correct: 1 }, loops: { attempted: 1, correct: 1 }, functions: { attempted: 1, correct: 1 }, debugging: { attempted: 1, correct: 1 }, algorithms: { attempted: 1, correct: 1 } });
assert.equal(w, "logic");
assert.equal(weakestTopic({ variables: { attempted: 1, correct: 1 } }) !== "variables", true);

console.log("topic        t1   t2   t3");
for (const topic of TOPICS) {
  const c: Record<Tier, number> = { 1: 0, 2: 0, 3: 0 };
  for (const q of ALL.filter((x) => x.topic === topic)) c[tierOf(q)]++;
  console.log(`${topic.padEnd(12)} ${String(c[1]).padStart(3)}  ${String(c[2]).padStart(3)}  ${String(c[3]).padStart(3)}`);
  for (const t of [1, 2, 3] as Tier[]) assert(pickQuestion(ALL, { topic, tier: t }),`no question for ${topic} tier ${t}`);
}
console.log("all checks passed");
