// Pure logic checks, no DB: bun run check (tsx scripts/check-pseudocode.ts)
import { strict as assert } from "node:assert";
import { MISSIONS } from "../src/app/build/missions";
import { codeStyleForLevel, teamCodeStyle } from "../src/lib/codeStyle";
import { pseudoExplain, pseudoOption, pythonResidue, splitPrompt, toPseudocode } from "../src/lib/pseudocode";
import { judgeAnswer } from "../src/lib/sprint/mission";
import { cellId, keyCells, traceLayout } from "../src/lib/sprint/trace";
import { CRITICAL_THINKING_QUESTIONS, QUESTIONS } from "../src/server/questions/bank";

const lines = (s: string) => s.split("\n").length;
const indent = (s: string) => /^\s*/.exec(s)?.[0].length ?? 0;

// Exact translations.
const T: [string, string][] = [
  ["x = 5", "SET x TO 5"],
  ["total += 5", "ADD 5 TO total"],
  ["lives -= 1", "SUBTRACT 1 FROM lives"],
  ["x *= 2", "MULTIPLY x BY 2"],
  ["remaining_seats = remaining_seats - 8", "SET remaining_seats TO remaining_seats - 8"],
  ["for person in range(5):", "FOR person FROM 0 TO 4"],
  ["for i in range(3):", "FOR i FROM 0 TO 2"],
  ["for day in range(1, 5):", "FOR day FROM 1 TO 4"],
  ["for day in range(1, 6):", "FOR day FROM 1 TO 5"],
  ["for n in range(0, 10, 3):", "FOR n FROM 0 TO 9 STEP 3"],
  ["for n in range(10, 0, -2):", "FOR n FROM 10 TO 2 STEP -2"],
  ["for i in range(len(scores)):", "FOR i FROM 0 TO (LENGTH OF scores) - 1"],
  ["for i in range(n):", "FOR i FROM 0 TO n - 1"],
  ["for f in fruits:", "FOR EACH f IN fruits"],
  ["while tickets > 0:", "WHILE tickets > 0"],
  ["while True:", "WHILE TRUE"],
  ["if age >= 16:", "IF age >= 16 THEN"],
  ["elif age >= 14:", "ELSE IF age >= 14 THEN"],
  ["else:", "ELSE"],
  ['    print("Jump!")', '    DISPLAY "Jump!"'],
  ['print("Meeting day", day)', 'DISPLAY "Meeting day", day'],
  ["if day != 2:", "IF day is not 2 THEN"],
  ["if waiver == True:", "IF waiver is TRUE THEN"],
  ['if item == "a == b":', 'IF item is "a == b" THEN'],
  ["x = len(items)", "SET x TO LENGTH OF items"],
  ["def double(n):", "DEFINE double(n)"],
  ["    return n * 2", "    RETURN n * 2"],
  ["x = 1  # start", "SET x TO 1  # start"],
  ['s = "a # b"', 'SET s TO "a # b"'],
  ["for i in range(n + 1):", "FOR i FROM 0 TO n"],
  ["print(a == b)", "DISPLAY (a is b)"],
  ['print("Total:", total)', 'DISPLAY "Total:", total'],
  ["fold(item)", "fold(item)"],
  ["", ""],
  ["not valid python (((", "not valid python (((" ],
];
for (const [py, want] of T) assert.equal(toPseudocode(py), want, `toPseudocode(${JSON.stringify(py)})`);
assert.equal(toPseudocode("for i in range(5, 1):"), "FOR i FROM 5 TO 0, counting up (never runs)");
assert.equal(toPseudocode(toPseudocode("x = 1")), "SET x TO 1", "an already translated line is left alone");

assert.equal(pseudoOption("True"), "TRUE");
assert.equal(pseudoOption("cell.has_cell_wall is True"), "cell.has_cell_wall is TRUE");
assert.equal(pseudoOption("cell.has_cell_wall == True"), "cell.has_cell_wall is TRUE");
assert.equal(pseudoExplain("range(1, 5) stops before 5."), "In Python, range(1, 5) stops before 5.");
assert.equal(pseudoExplain("Use `x = 1` to store."), "In Python, use `x = 1` to store.");
assert.equal(pseudoExplain("A loop repeats code."), "A loop repeats code.");

// A block keeps its line count and every line's indentation.
const block = "total = 0\nfor n in [2, 2, 2]:\n    if n > 1:\n        total += n\n\nprint(total)";
const out = toPseudocode(block);
assert.equal(lines(out), lines(block));
block.split("\n").forEach((l, i) => assert.equal(indent(out.split("\n")[i]), indent(l), `indent of line ${i + 1}`));

// Levels.
assert.deepEqual([1, 2, 3, 4, 5, 9].map(codeStyleForLevel), ["pseudo", "pseudo", "both", "both", "python", "python"]);
assert.equal(teamCodeStyle([6, 1, 9]), "pseudo");
assert.equal(teamCodeStyle([4, 5]), "both");
assert.equal(teamCodeStyle([5, 7]), "python");
assert.equal(teamCodeStyle([]), "pseudo");

// Every question in the bank: the code block keeps its line count and shows no Python.
let blocks = 0;
for (const q of [...QUESTIONS, ...CRITICAL_THINKING_QUESTIONS]) {
  const split = splitPrompt(q.question);
  if (split) {
    blocks++;
    const pseudo = toPseudocode(split.code);
    assert.equal(lines(pseudo), lines(split.code), `question ${q.id}: line count`);
    assert.deepEqual(pythonResidue(pseudo), [], `question ${q.id}: Python left in\n${pseudo}`);
  }
  for (const o of q.options) assert.equal(lines(pseudoOption(o)), lines(o), `question ${q.id}: option line count`);
}

// Every mission: story code, exit ticket code, and the trace mat/key still line up line for line.
let stories = 0;
for (const m of MISSIONS) {
  const codes = [m.exitTicket.code, ...[m.groupA, m.groupB].flatMap((g) => g.questions.map((q) => q.code))].filter((c): c is string => !!c);
  for (const code of codes) {
    const pseudo = toPseudocode(code);
    assert.equal(lines(pseudo), lines(code), `${m.id}: line count`);
    assert.deepEqual(pythonResidue(pseudo), [], `${m.id}: Python left in\n${pseudo}`);
    const layout = traceLayout(code);
    assert.deepEqual(layout.lines.map((l) => toPseudocode(l)).length, layout.lines.length);
    layout.lines.forEach((l, i) => assert.equal(indent(toPseudocode(l)), indent(l), `${m.id} mat line ${i + 1}`));
  }
  for (const q of [...m.groupA.questions, ...m.groupB.questions]) {
    for (const o of q.options) assert.equal(lines(pseudoOption(o)), 1);
    // What a pseudocode team is shown must read the same way throughout: a pseudocode variant, or options that all translate.
    if (q.pseudo) {
      const p = q.pseudo;
      assert.equal(p.options.length, q.options.length, `${m.id}/${q.title}: pseudo options count`);
      assert.equal(p.options.indexOf(p.answer), q.options.indexOf(q.answer), `${m.id}/${q.title}: pseudo answer sits where the Python answer does`);
      assert.equal(new Set(p.options).size, p.options.length, `${m.id}/${q.title}: duplicate pseudo options`);
      assert(!q.options.includes(p.answer), `${m.id}/${q.title}: the pseudo answer equals a Python option`);
      assert.deepEqual(pythonResidue([p.prompt ?? "", ...p.options, p.explanation].join("\n"), true), [], `${m.id}/${q.title}: Python in the pseudo wording`);
      assert.equal(pseudoExplain(p.explanation), p.explanation, `${m.id}/${q.title}: pseudo explanation quotes Python syntax`);
      const verdict = judgeAnswer(q, p.answer);
      assert(verdict.valid && verdict.correct && verdict.explanation === p.explanation, `${m.id}/${q.title}: pseudo answer is not judged correct`);
      for (const o of p.options) if (o !== p.answer) assert(!judgeAnswer(q, o).correct, `${m.id}/${q.title}: wrong pseudo option judged correct`);
    } else {
      const shown = q.options.map(pseudoOption);
      const changed = shown.map((s, i) => s !== q.options[i] && !/^(TRUE|FALSE|NOTHING)$/.test(s));
      const stillCode = shown.map((s, i) => !changed[i] && /(?<![<>!=])=(?!=)|:\s*$|^(if|while|for|def)\b/.test(s));
      assert(!(changed.some(Boolean) && stillCode.some(Boolean)), `${m.id}/${q.title}: options mix pseudocode and Python: ${JSON.stringify(shown)}`);
      // The word "Python" in an option is wording, not syntax; syntax is what pseudocode students must not meet.
      assert.deepEqual(pythonResidue(shown.join("\n"), true).filter((r) => r !== "Python"), [],`${m.id}/${q.title}: Python left in options: ${JSON.stringify(shown)}`);
    }
    assert(judgeAnswer(q, q.answer).correct);
    if (!q.code) continue;
    stories++;
    const cells = new Set(keyCells(traceLayout(q.code)).map((c) => cellId(c.row, c.variable)));
    for (const id of Object.keys(q.traceKey ?? {})) assert(cells.has(id), `${m.id}: trace key ${id} is not a cell of the mat`);
  }
}

console.log(`pseudocode: ${blocks} question code blocks and ${stories} mission stories keep their lines and show no Python`);
console.log("all checks passed");
