import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { Client } from "pg";
import { MISSIONS } from "../src/app/build/missions";
import { PSEUDO_HINT } from "../src/lib/codeStyle";
import { pythonResidue } from "../src/lib/pseudocode";
import { cellId, keyCells, traceLayout } from "../src/lib/sprint/trace";

/**
 * Code style follows level: LV 1-2 pseudocode only, LV 3-4 pseudocode with Python, LV 5+ Python only.
 * A team sees the style of its lowest-level member. Accounts are made through the UI; XP is raised
 * directly in the disposable test database (DATABASE_URL), the same number a student would earn.
 *
 * Needs: the app serving at E2E_BASE_URL on that database, TEACHER_CODE on the server = E2E_TEACHER_CODE here.
 */

const TEACHER_CODE = process.env.E2E_TEACHER_CODE ?? "local-2x2-code";
const PASSWORD = "sprint-pass";
const run = Date.now().toString(36).slice(-5);
const MISSION = MISSIONS.find((m) => m.id === "variables")!;

const XP_LV1 = 0;
const XP_LV3 = 1100; // 500 + 600
const XP_LV7 = 5000; // past 500 + 600 + 720 + 864 + 1037 + 1244

type Seat = { name: string; context: BrowserContext; page: Page };

async function open(browser: Browser, who: string): Promise<Seat> {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await context.newPage();
  page.on("pageerror", (e) => {
    throw new Error(`${who} page error: ${e.message}`);
  });
  return { name: `${who}${run}`, context, page };
}

async function createAccount(page: Page, path: string, name: string, teacher = false) {
  await page.goto(path);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  if (teacher) await page.getByLabel("Teacher code").fill(TEACHER_CODE);
  await page.getByRole("button", { name: "Create account" }).click();
}

async function setXp(name: string, xp: number) {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const res = await client.query("UPDATE players SET progress = jsonb_set(progress, '{xp}', to_jsonb($2::int)) WHERE name_key = lower($1)", [name, xp]);
    expect(res.rowCount).toBe(1);
  } finally {
    await client.end();
  }
}

const sidebarMode = (page: Page) => page.getByTestId("code-mode");

/** Reload the loops practice page until a question with a code block shows up. */
async function codeQuestion(page: Page) {
  for (let i = 0; i < 20; i++) {
    await page.goto("/practice?topic=loops");
    await expect(page.getByRole("group", { name: "Answer options" })).toBeVisible();
    if ((await page.locator(".fade-up pre.code-block").count()) > 0) return;
  }
  throw new Error("no loops question with code in 20 tries");
}

test.describe.configure({ mode: "serial" });

test("practice: pseudocode at LV1, both at LV3, Python at LV7", async ({ browser }) => {
  const s = await open(browser, "levels");
  const { page } = s;
  await createAccount(page, "/build", s.name);
  await expect(page.getByRole("heading", { name: "Join your class sprint" })).toBeVisible();

  // LV1: every question card is free of Python, the hint shows, code is labelled Pseudocode.
  await page.goto("/practice");
  await expect(sidebarMode(page)).toHaveText("Code: Pseudocode");
  for (let i = 0; i < 8; i++) {
    await page.goto(i % 2 ? "/practice" : "/practice?topic=logic");
    await expect(page.getByRole("group", { name: "Answer options" })).toBeVisible();
    await expect(page.getByTestId("pseudo-hint")).toHaveText("This is pseudocode: plain-English steps a computer follows. You'll see real Python as you level up.");
    expect(PSEUDO_HINT).toContain("plain-English steps");
    const text = (await page.locator(".fade-up").innerText()).replace(PSEUDO_HINT, "");
    expect(pythonResidue(text, true), `LV1 card shows Python:\n${text}`).toEqual([]);
  }
  await codeQuestion(page);
  // The Hint button always answers: Gemini's hint with a key, the fixed nudge without one.
  const hintButton = page.getByRole("button", { name: "Hint" });
  await hintButton.click();
  await expect(hintButton.locator("xpath=following-sibling::p")).toHaveText(/\S{3,}/);
  await expect(page.locator(".fade-up figcaption")).toHaveText(["Pseudocode"]);
  const pseudo = await page.locator(".fade-up pre.code-block").innerText();
  expect(pseudo).toMatch(/\b(FOR|WHILE|SET|IF|DISPLAY)\b/);
  expect(pythonResidue(pseudo)).toEqual([]);

  // LV3: pseudocode with the Python after it, labelled.
  await setXp(s.name, XP_LV3);
  await codeQuestion(page);
  await expect(sidebarMode(page)).toHaveText("Code: Pseudocode + Python");
  await expect(page.locator(".fade-up figcaption")).toHaveText(["Pseudocode", "Python"]);
  await expect(page.getByTestId("pseudo-hint")).toHaveCount(0);

  // LV7: Python only.
  await setXp(s.name, XP_LV7);
  await codeQuestion(page);
  await expect(sidebarMode(page)).toHaveText("Code: Python");
  await expect(page.locator(".fade-up figcaption")).toHaveCount(0);
  expect(await page.locator(".fade-up pre.code-block").innerText()).toMatch(/\b(for|while)\b.*:|range\(|print\(/);
});

async function createRoom(teacher: Seat) {
  const { page } = teacher;
  await createAccount(page, "/teach", teacher.name, true);
  await page.getByLabel("Class name").fill(`Levels ${run}`);
  await page.getByRole("button", { name: "Create room" }).click();
  const codeText = page.locator(".join-code");
  await expect(codeText).toHaveText(/^[A-Z0-9]{6}$/);
  return (await codeText.textContent())!.trim();
}

async function join(page: Page, code: string, team: "A" | "B", groupName?: string) {
  await expect(page.getByRole("heading", { name: "Join your class sprint" })).toBeVisible();
  await page.getByLabel(/Room code/).fill(code);
  await page.getByRole("radio", { name: `Team ${team}` }).check();
  if (groupName) await page.getByLabel("Group name").fill(groupName);
  await page.getByRole("button", { name: "Join room" }).click();
  await expect(page.getByRole("heading", { name: "Waiting for the sprint to start" })).toBeVisible();
}

function matFor(code: string, key: Record<string, string>) {
  const layout = traceLayout(code);
  const keyed = keyCells(layout);
  return layout.lines.flatMap((_, r) =>
    layout.variables.map((variable) => {
      const k = keyed.find((c) => c.row === r + 1 && c.variable === variable);
      return { row: r + 1, variable, value: k ? (key[cellId(r + 1, variable)] ?? "-") : "-" };
    }),
  );
}

test("sprint: a team gets the style of its lowest-level member, and the mat still checks against the Python key", async ({ browser }) => {
  const teacher = await open(browser, "teacher");
  const [a1, a2, b1, b2] = await Promise.all(["pa1", "pa2", "pb1", "pb2"].map((n) => open(browser, n)));
  const code = await createRoom(teacher);

  for (const [s, team, group, xp] of [
    [a1, "A", `Alpha${run}`, XP_LV1],
    [a2, "A", undefined, XP_LV7],
    [b1, "B", `Bravo${run}`, XP_LV3],
    [b2, "B", undefined, XP_LV7],
  ] as const) {
    await createAccount(s.page, "/build", s.name);
    await expect(s.page.getByRole("heading", { name: "Join your class sprint" })).toBeVisible();
    await setXp(s.name, xp);
    await join(s.page, code, team, group);
  }

  const { page: t } = teacher;
  await t.getByRole("listitem").filter({ hasText: MISSION.title }).getByRole("button", { name: "Select" }).click();
  await expect(t.getByRole("button", { name: "Selected" })).toBeVisible();
  await t.getByRole("button", { name: "Start planning" }).click();
  for (const [s, team] of [[a1, "A"], [b1, "B"]] as const) {
    await s.page.getByLabel(/Sprint goal/).fill(`Team ${team} will finish every story and check each answer.`);
    await s.page.getByRole("button", { name: "We're planned" }).click();
    await expect(s.page.getByText("Your team is planned. Waiting for the teacher to start work.")).toBeVisible();
  }
  await expect(t.getByText("Both teams are planned.")).toBeVisible();
  await t.getByRole("button", { name: "Start work" }).click();

  // Team A: LV1 + LV7 is pseudocode for both seats. The hint shows on the first story only.
  const stories = MISSION.groupA.questions;
  const variantSeen: string[] = [];
  for (let i = 0; i < stories.length; i++) {
    const q = stories[i];
    for (const s of [a1, a2]) await expect(s.page.getByRole("heading", { level: 2, name: q.title })).toBeVisible();
    const hint = a1.page.getByTestId("pseudo-hint");
    await expect(hint).toHaveCount(i === 0 ? 1 : 0);
    await expect(a2.page.getByTestId("pseudo-hint")).toHaveCount(i === 0 ? 1 : 0);

    if (q.code && q.traceKey) {
      const first = q.code.split("\n")[0]; // remaining_seats = 120
      const mat = a1.page.locator(".mat-code");
      await expect(mat.first()).toContainText(`SET ${first.replace(/\s*=\s*/, " TO ")}`);
      await expect(mat.first()).not.toContainText(first);
      await expect(a2.page.locator(".mat-code").first()).toContainText("SET ");
      expect(pythonResidue(await mat.allInnerTexts().then((x) => x.join("\n").replace(/^\d+\n/gm, "")))).toEqual([]);
      for (const c of matFor(q.code, q.traceKey)) await a1.page.getByLabel(`line ${c.row}, ${c.variable}`, { exact: true }).fill(c.value);
    }
    // A story with a pseudocode variant shows exactly its options, all in pseudocode, on both seats; the right one checks as Correct.
    if (q.pseudo) {
      for (const page of [a1.page, a2.page]) {
        await expect(page.getByRole("radiogroup").getByRole("radio")).toHaveCount(q.pseudo.options.length);
        for (const o of q.pseudo.options) await expect(page.getByRole("radio", { name: o, exact: true })).toBeVisible();
        await expect(page.getByRole("radiogroup")).not.toContainText("int remaining_seats");
        await expect(page.getByRole("radiogroup")).not.toContainText("==");
      }
      variantSeen.push(q.title ?? "");
    }
    await a1.page.getByRole("radiogroup").getByRole("radio").nth(q.options.indexOf(q.answer)).check();
    await a1.page.getByLabel(/Why\? Write your reason/).fill(`Team A reason for story ${i + 1}: it follows the code.`);
    await a1.page.getByRole("button", { name: "Check answer" }).click();
    await expect(a1.page.locator(".result-box")).toContainText("Correct");
    if (q.traceKey) await expect(a1.page.locator(".result-box")).toContainText(`Trace mat: ${Object.keys(q.traceKey).length} of ${Object.keys(q.traceKey).length} key cells match`);
    await a1.page.getByRole("button", { name: "Mark done" }).click();
  }

  expect(variantSeen).toContain("Store seats in a variable");
  await expect(a1.page.getByRole("heading", { name: "Stand-up and baton card" })).toBeVisible();
  await a1.page.getByLabel("Baton note").fill("Seat count is on line 3.");
  await a1.page.getByRole("button", { name: "Pass baton" }).click();

  // Team B: LV3 + LV7 is both. Pseudocode first, the Python under it, no hint.
  const first = MISSION.groupB.questions[0];
  for (const s of [b1, b2]) await expect(s.page.getByRole("heading", { level: 2, name: first.title })).toBeVisible();
  const cell = b1.page.locator(".mat-code").first();
  await expect(cell).toContainText("SET remaining_seats TO 120");
  await expect(cell).toContainText("remaining_seats = 120");
  await expect(b1.page.getByTestId("pseudo-hint")).toHaveCount(0);
});
