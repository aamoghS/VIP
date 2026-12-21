// Pure logic checks, no DB: npx tsx scripts/check-question-picker.ts
import { strict as assert } from "node:assert";
import { codeStyleForLevel } from "../src/lib/codeStyle";
import { TOPICS, levelTier, practiceTier, targetTier, weakestTopic, type Tier } from "../src/lib/practice/targeting";
import { findQuestion as find, isPseudoReadable, pickQuestion as pickFrom, rowToQuestion, tierOf } from "../src/server/questions/pick";
import { NoQuestionsError, createQuestionLoader } from "../src/server/questions/loader";
import { bankRows } from "../src/server/questions/seed-rows";
import { CRITICAL_THINKING_QUESTIONS, QUESTIONS } from "../src/server/questions/bank";

// The app reads the questions table, so every check runs on what the seed writes and the loader rebuilds.
const SEEDED = [...QUESTIONS, ...CRITICAL_THINKING_QUESTIONS];
const rows = bankRows();
const ALL = rows.map(rowToQuestion);

assert.equal(rows.length, SEEDED.length, "seed writes one row per bank question");
assert.equal(new Set(rows.map((r) => r.id)).size, rows.length, "question ids are unique");
assert.equal(rows.filter((r) => r.critical).length, CRITICAL_THINKING_QUESTIONS.length);
// JSON drops undefined fields, so an absent optional equals a null column that loads as undefined.
const plain = (q: unknown) => JSON.parse(JSON.stringify(q));
SEEDED.forEach((q, i) => assert.deepStrictEqual(plain(ALL[i]), plain(q), `question ${q.id}: bank -> row -> Question lost data`));
assert.equal(rowToQuestion({ ...rows[0], complexity: null, bloomLevel: null }).complexity, undefined, "null columns load as absent");

const findQuestion = (id: number) => find(ALL, id);
const pickQuestion = (o: Parameters<typeof pickFrom>[1]) => pickFrom(ALL, o);
const pick = (o: Parameters<typeof pickFrom>[1]) => {
  const q = pickQuestion(o);
  assert(q, "expected a question");
  return q;
};

assert.equal(pickFrom([], { tier: 1 }), null, "an empty table yields no question");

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

const crit = findQuestion(CRITICAL_THINKING_QUESTIONS[0].id);
assert.equal(crit?.currentAnswer, CRITICAL_THINKING_QUESTIONS[0].currentAnswer);
const reg = findQuestion(QUESTIONS[0].id);
assert.equal(reg?.currentAnswer, QUESTIONS[0].currentAnswer);
assert.equal(findQuestion(-5), undefined);

const w = weakestTopic({ variables: { attempted: 3, correct: 3 }, logic: { attempted: 3, correct: 1 }, loops: { attempted: 1, correct: 1 }, functions: { attempted: 1, correct: 1 }, debugging: { attempted: 1, correct: 1 }, algorithms: { attempted: 1, correct: 1 } });
assert.equal(w, "logic");
assert.equal(weakestTopic({ variables: { attempted: 1, correct: 1 } }) !== "variables", true);

// Level sets the difficulty: LV 1-2 tier 1, LV 3-4 tier 2, LV 5+ tier 3, topic accuracy can drop it by one,
// and just before LV 3 / LV 5 some questions come from the next tier.
assert.deepEqual([1, 2, 3, 4, 5, 12].map(levelTier), [1, 1, 2, 2, 3, 3]);
const never = () => 1;
const always = () => 0;
assert.equal(practiceTier({ level: 1, levelProgress: 99, perf: 3 }, always), 1, "LV1 stays on tier 1 (LV2 unlocks nothing new)");
assert.equal(practiceTier({ level: 2, levelProgress: 10, perf: 3 }, always), 1, "far from LV3: no next tier");
assert.equal(practiceTier({ level: 2, levelProgress: 80, perf: 2 }, always), 2, "near LV3: next tier appears");
assert.equal(practiceTier({ level: 2, levelProgress: 80, perf: 3 }, never), 1);
assert.equal(practiceTier({ level: 4, levelProgress: 80, perf: 3 }, always), 3, "near LV5: next tier appears");
assert.equal(practiceTier({ level: 4, levelProgress: 80, perf: 2 }, always), 2, "only for students ahead of their level");
assert.equal(practiceTier({ level: 5, levelProgress: 99, perf: 3 }, always), 3);
assert.equal(practiceTier({ level: 5, levelProgress: 0, perf: 1 }, always), 2, "struggling LV5 drops one tier");
assert.equal(practiceTier({ level: 3, levelProgress: 0, perf: 1 }, always), 1);
assert.equal(practiceTier({ level: 2, levelProgress: 80, perf: 1 }, always), 1, "struggling student is not pushed up");

const asLevel = (level: number, perf: Tier, levelProgress = 0) => {
  const topic = TOPICS[Math.floor(Math.random() * TOPICS.length)];
  const tier = practiceTier({ level, levelProgress, perf });
  const q = pick({ topic, tier, style: codeStyleForLevel(level), maxTier: tier });
  return { topic, q, tier: tierOf(findQuestion(q.id)!) };
};
for (let i = 0; i < 600; i++) {
  for (const perf of [1, 2, 3] as Tier[]) {
    assert.notEqual(asLevel(1, perf, 99).tier, 3, "LV1 never gets a tier 3 question");
    assert.notEqual(asLevel(2, perf, 99).tier, 3, "LV2 never gets a tier 3 question");
  }
}
let hard = 0;
const N = 600;
for (let i = 0; i < N; i++) if (asLevel(5 + (i % 4), 3).tier >= 2) hard++;
assert(hard / N >= 0.85, `LV5+ should get mostly tier 2-3 (got ${hard}/${N})`);
for (let level = 1; level <= 10; level++) {
  for (const topic of TOPICS) for (const perf of [1, 2, 3] as Tier[]) {
    assert(pickQuestion({ topic, tier: practiceTier({ level, levelProgress: 99, perf }), style: codeStyleForLevel(level) }), `empty pool at LV${level} ${topic}`);
  }
}

// The ceiling holds as seen questions pile up: a LV1 student who has seen every tier 1 question repeats one, never jumps to tier 3.
for (const topic of TOPICS) {
  for (const level of [1, 2]) {
    const seen: number[] = [];
    for (let i = 0; i < 40; i++) {
      const q = pick({ topic, tier: 1, maxTier: 1, style: codeStyleForLevel(level), exclude: seen.slice(-50) });
      assert.equal(tierOf(findQuestion(q.id)!), 1, `${topic} LV${level}: pick ${i + 1} left tier 1`);
      seen.push(q.id);
    }
  }
}

// Pseudocode students are served questions whose text and options read without Python, in every topic.
for (const topic of TOPICS) {
  const readable = ALL.filter((q) => q.topic === topic && isPseudoReadable(q));
  assert(readable.length >= 3, `${topic}: only ${readable.length} questions readable as pseudocode`);
  assert(readable.some((q) => tierOf(q) === 1), `${topic}: no tier 1 question readable as pseudocode`);
  for (let i = 0; i < 40; i++) assert(isPseudoReadable(findQuestion(pick({ topic, tier: 1, style: "pseudo" }).id)!), `${topic}: pseudo style served a Python-only question`);
}

console.log("topic        t1   t2   t3  pseudo-readable");
for (const topic of TOPICS) {
  const c: Record<Tier, number> = { 1: 0, 2: 0, 3: 0 };
  for (const q of ALL.filter((x) => x.topic === topic)) c[tierOf(q)]++;
  const readable = ALL.filter((x) => x.topic === topic && isPseudoReadable(x)).length;
  console.log(`${topic.padEnd(12)} ${String(c[1]).padStart(3)}  ${String(c[2]).padStart(3)}  ${String(c[3]).padStart(3)}  ${String(readable).padStart(3)}`);
  for (const t of [1, 2, 3] as Tier[]) assert(pickQuestion({ topic, tier: t }), `no question for ${topic} tier ${t}`);
}

// The loader caches per instance, shares one fetch between concurrent callers, and never caches an empty table or a failure.
async function checkLoader() {
  let clock = 0;
  let fetches = 0;
  let table = rows;
  let failing = false;
  const load = createQuestionLoader(async () => {
    fetches++;
    if (failing) throw new Error("db down");
    return table;
  }, { ttlMs: 1000, now: () => clock });

  const [a, b] = await Promise.all([load(), load()]);
  assert.equal(fetches, 1, "concurrent callers share one fetch");
  assert.equal(a, b);
  assert.equal(a.length, rows.length);
  assert.equal(await load(), a, "a second call inside the TTL reads the cache");
  assert.equal(fetches, 1);

  clock = 1000;
  failing = true;
  await assert.rejects(load(), /db down/, "a failed refresh surfaces, it does not serve stale answers silently");
  failing = false;
  table = rows.slice(0, 5);
  assert.equal((await load()).length, 5, "an expired cache reloads the edited table");

  const hung = createQuestionLoader(() => new Promise<never>(() => {}), { fetchTimeoutMs: 20 });
  await assert.rejects(hung(), /timed out/, "a stalled fetch times out");
  await assert.rejects(hung(), /timed out/, "a timeout frees the next caller to try again");

  const empty = createQuestionLoader(async () => [], { now: () => clock });
  await assert.rejects(empty(), NoQuestionsError, "an empty table is an error");
  await assert.rejects(empty(), NoQuestionsError, "an empty table is not cached");
}

checkLoader().then(
  () => console.log("all checks passed"),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
