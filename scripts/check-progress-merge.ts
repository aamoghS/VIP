// Pure logic checks, no DB: pnpm exec tsx scripts/check-progress-merge.ts
import { mergeProgress, progressAfterWrite } from "../src/server/auth/mergeProgress";
import { MAX_EXPLANATION, readProgress } from "../src/server/auth/progressShape";
import type { PlayerProgress } from "../src/server/auth/players";

let failed = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok) failed++;
}

const progress = (over: Partial<PlayerProgress> = {}): PlayerProgress => ({
  xp: 0,
  unlockedItems: [],
  sprintStage: 1,
  questionsSolved: 0,
  teamMissionsCompleted: 0,
  topicStats: {},
  explanations: [],
  generation: 0,
  ...over,
});
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// counters
const stale = mergeProgress(
  progress({ xp: 300, sprintStage: 3, questionsSolved: 12, teamMissionsCompleted: 2 }),
  progress({ xp: 100, sprintStage: 2, questionsSolved: 4, teamMissionsCompleted: 1 }),
);
check("an older save cannot lower any counter", stale.xp === 300 && stale.sprintStage === 3 && stale.questionsSolved === 12 && stale.teamMissionsCompleted === 2);
const ahead = mergeProgress(progress({ xp: 100, questionsSolved: 4 }), progress({ xp: 250, questionsSolved: 9, sprintStage: 2 }));
check("a newer save raises the counters", ahead.xp === 250 && ahead.questionsSolved === 9 && ahead.sprintStage === 2);
const split = mergeProgress(progress({ xp: 300, questionsSolved: 1 }), progress({ xp: 50, questionsSolved: 7 }));
check("each counter is merged on its own", split.xp === 300 && split.questionsSolved === 7);

// topicStats
const topics = mergeProgress(
  progress({ topicStats: { loops: { attempted: 5, correct: 5 }, logic: { attempted: 2, correct: 1 } } }),
  progress({ topicStats: { loops: { attempted: 8, correct: 2 }, debugging: { attempted: 3, correct: 3 } } }),
);
check("topicStats take the larger attempted and the larger correct per topic", same(topics.topicStats.loops, { attempted: 8, correct: 5 }));
check("a topic only one side has is kept", same(topics.topicStats.logic, { attempted: 2, correct: 1 }) && same(topics.topicStats.debugging, { attempted: 3, correct: 3 }));
const odd = mergeProgress(
  progress({ topicStats: { loops: { attempted: 2, correct: 9 } } }),
  progress({ topicStats: { loops: { attempted: 1, correct: 1 }, logic: { attempted: "x", correct: null } as never } }),
);
check("correct never exceeds attempted", same(odd.topicStats.loops, { attempted: 2, correct: 2 }));
check("a non-numeric stat counts as zero", same(odd.topicStats.logic, { attempted: 0, correct: 0 }));
const proto = mergeProgress(progress(), progress({ topicStats: JSON.parse('{"__proto__":{"attempted":1,"correct":1}}') }));
check(
  "a __proto__ topic stays an own key and changes no prototype",
  Object.getPrototypeOf(proto.topicStats) === Object.prototype && Object.keys(proto.topicStats).join() === "__proto__",
);

// unlockedItems
const item = (id: string, name = id) => ({ id, name, icon: "star" });
const items = mergeProgress(
  progress({ unlockedItems: [item("a"), item("b", "old b")] }),
  progress({ unlockedItems: [item("b", "new b"), item("c")] }),
);
check("unlockedItems are the union by id", items.unlockedItems.map((i) => i.id).join() === "b,c,a");
check("unlockedItems keep the incoming copy of a shared id", items.unlockedItems.find((i) => i.id === "b")?.name === "new b");

// explanations
const explanations = mergeProgress(
  progress({ explanations: [{ topic: "loops", text: "stored loops" }, { topic: "logic", text: "stored logic" }] }),
  progress({ explanations: [{ topic: "loops", text: "incoming loops" }, { topic: "functions", text: "incoming functions" }] }),
);
check("explanations are the union by topic", explanations.explanations.map((e) => e.topic).sort().join() === "functions,logic,loops");
check("the incoming explanation wins a shared topic", explanations.explanations.find((e) => e.topic === "loops")?.text === "incoming loops");

// shape
const full = progress({
  xp: 120,
  unlockedItems: [item("a")],
  sprintStage: 2,
  questionsSolved: 6,
  teamMissionsCompleted: 1,
  topicStats: { loops: { attempted: 4, correct: 3 }, logic: { attempted: 2, correct: 2 } },
  explanations: [{ topic: "loops", text: "why" }],
});
const behind = progress({ xp: 60, questionsSolved: 3, topicStats: { loops: { attempted: 2, correct: 1 } } });
check("a save already ahead of the stored copy comes back unchanged", same(mergeProgress(behind, full), full));
check("merging a copy with itself changes nothing", same(mergeProgress(full, full), full));
const before = JSON.stringify([behind, full]);
mergeProgress(behind, full);
check("the inputs are not changed", JSON.stringify([behind, full]) === before);

// readProgress caps
const many = <T>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i));
const capped = readProgress({
  unlockedItems: many(250, (i) => item(`i${i}`)),
  explanations: many(250, (i) => ({ topic: `t${i}`, text: "why" })),
  topicStats: Object.fromEntries(many(250, (i) => [`t${i}`, { attempted: 1, correct: 1 }])),
});
check("lists and topics are cut to 200", capped.unlockedItems.length === 200 && capped.explanations.length === 200 && Object.keys(capped.topicStats).length === 200);
const long = readProgress({
  unlockedItems: [item("x".repeat(101)), { id: "a", name: "A", icon: 5 }, item("ok")],
  explanations: [
    { topic: "t".repeat(101), text: "why" },
    { topic: "loops", text: "x".repeat(MAX_EXPLANATION + 1) },
    { topic: "logic", text: 7 },
    { topic: "kept", text: "x".repeat(MAX_EXPLANATION) },
  ],
  topicStats: { ["t".repeat(101)]: { attempted: 1, correct: 1 }, loops: 5, logic: { attempted: "x" }, ok: { attempted: 2, correct: 1 } },
});
check("items with a long or non-string field are dropped", long.unlockedItems.map((i) => i.id).join() === "ok");
const extra = readProgress({ unlockedItems: [{ id: "a", name: "A", icon: "star", payload: "x".repeat(10000), nested: { a: 1 } }] });
check("unlocked items keep only id, name, and icon", same(extra.unlockedItems, [{ id: "a", name: "A", icon: "star" }]) && Object.keys(extra.unlockedItems[0] ?? {}).join() === "id,name,icon");
const side = (prefix: string) =>
  progress({
    unlockedItems: many(200, (i) => item(`${prefix}${i}`)),
    explanations: many(200, (i) => ({ topic: `${prefix}${i}`, text: "why" })),
    topicStats: Object.fromEntries(many(200, (i) => [`${prefix}${i}`, { attempted: 1, correct: 1 }])),
  });
const joined = readProgress(mergeProgress(side("a"), side("b")));
check(
  "a merge of two full saves is cut back to 200",
  joined.unlockedItems.length === 200 && joined.explanations.length === 200 && Object.keys(joined.topicStats).length === 200,
);
check("explanations with a long topic or non-string field are dropped", long.explanations.map((e) => e.topic).join() === "loops,kept");
check("a long explanation is cut to the limit, not dropped", long.explanations[0]?.text.length === MAX_EXPLANATION);
check("topicStats keep only short keys with object values", Object.keys(long.topicStats).sort().join() === "logic,ok" && same(long.topicStats.logic, { attempted: 0, correct: 0 }));
check("a non-object comes back as empty progress", same(readProgress(null), progress()) && same(readProgress("x"), progress()));

// reset generation
const rich = progress({
  xp: 200,
  questionsSolved: 5,
  teamMissionsCompleted: 1,
  sprintStage: 3,
  unlockedItems: [item("a")],
  explanations: [{ topic: "loops", text: "why" }],
  topicStats: { loops: { attempted: 4, correct: 3 } },
});
const wiped = progressAfterWrite(rich, rich, true);
check(
  "reset replaces the row and bumps the generation",
  wiped.generation === 1 &&
    wiped.xp === 0 &&
    wiped.questionsSolved === 0 &&
    wiped.teamMissionsCompleted === 0 &&
    wiped.sprintStage === 1 &&
    wiped.unlockedItems.length === 0 &&
    wiped.explanations.length === 0 &&
    Object.keys(wiped.topicStats).length === 0,
);
check("a save from before the reset cannot merge back", same(progressAfterWrite(wiped, rich), wiped));
const earned = progressAfterWrite(wiped, progress({ xp: 15, questionsSolved: 1, generation: 1 }));
check("a save from the new generation still merges upward", earned.xp === 15 && earned.questionsSolved === 1 && earned.generation === 1);
check("the same generation still cannot lower a counter", progressAfterWrite(progress({ xp: 40, generation: 1 }), progress({ xp: 10, generation: 1 })).xp === 40);
check("resetting again bumps the generation", progressAfterWrite(wiped, wiped, true).generation === 2);
check("a missing generation on an old row still merges", progressAfterWrite(progress({ xp: 40 }), progress({ xp: 55 })).xp === 55);

if (failed) {
  console.log(`${failed} FAILED`);
  process.exit(1);
}
console.log("all checks passed");
