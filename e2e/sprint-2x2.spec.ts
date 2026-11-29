import { mkdirSync } from "node:fs";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { MISSIONS } from "../src/app/build/missions";
import { ROLES, ROLE_DUTIES } from "../src/lib/sprint/roles";
import { cellId, keyCells, traceLayout } from "../src/lib/sprint/trace";

/**
 * Real-browser run of one class sprint with 1 teacher and 4 students (2 on Team A, 2 on Team B) on 1366x768
 * screens. Everything goes through the UI; no API calls are made by the test.
 *
 * Needs: the app serving at E2E_BASE_URL on a disposable database, with TEACHER_CODE set to E2E_TEACHER_CODE.
 */

const TEACHER_CODE = process.env.E2E_TEACHER_CODE ?? "local-2x2-code";
const MISSION = MISSIONS.find((m) => m.id === (process.env.E2E_MISSION ?? "quick"))!;
const SHOTS = "e2e/screenshots";
const run = Date.now().toString(36).slice(-5);
const PASSWORD = "sprint-pass";

type Seat = { name: string; context: BrowserContext; page: Page };

let issues: string[] = [];
let shotNo = 0;

function watch(page: Page, who: string) {
  page.on("console", (m) => {
    if (m.type() === "error") issues.push(`${who} console error: ${m.text()}`);
  });
  page.on("pageerror", (e) => issues.push(`${who} page error: ${e.message}`));
  page.on("requestfailed", (r) => {
    const reason = r.failure()?.errorText ?? "";
    if (!reason.includes("ERR_ABORTED")) issues.push(`${who} request failed: ${r.method()} ${r.url()} ${reason}`);
  });
  page.on("response", (r) => {
    if (r.status() >= 400) issues.push(`${who} HTTP ${r.status()}: ${r.request().method()} ${r.url()}`);
  });
}

async function open(browser: Browser, who: string): Promise<Seat> {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await context.newPage();
  watch(page, who);
  return { name: `${who}${run}`, context, page };
}

/** Screenshot plus a check that the page does not scroll sideways at 1366 wide. */
async function shot(page: Page, who: string, stage: string) {
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${String(++shotNo).padStart(2, "0")}-${who}-${stage}.png`, fullPage: true });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (over > 1) issues.push(`${who} ${stage}: page is ${over}px wider than the 1366px screen`);
}

async function createAccount(page: Page, path: string, name: string, teacher: boolean) {
  await page.goto(path);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  if (teacher) await page.getByLabel("Teacher code").fill(TEACHER_CODE);
  await page.getByRole("button", { name: "Create account" }).click();
}

async function join(page: Page, code: string, team: "A" | "B", groupName?: string) {
  await expect(page.getByRole("heading", { name: "Join your class sprint" })).toBeVisible();
  await page.getByLabel(/Room code/).fill(code);
  await page.getByRole("radio", { name: `Team ${team}` }).check();
  if (groupName) await page.getByLabel("Group name").fill(groupName);
  else await expect(page.getByText(new RegExp(`Team ${team} is called`))).toBeVisible();
  await page.getByRole("button", { name: "Join room" }).click();
  await expect(page.getByRole("heading", { name: "Waiting for the sprint to start" })).toBeVisible();
}

async function createRoom(teacher: Seat, className: string) {
  const { page } = teacher;
  await createAccount(page, "/teach", teacher.name, true);
  await page.getByLabel("Class name").fill(className);
  await page.getByRole("button", { name: "Create room" }).click();
  const codeText = page.locator(".join-code");
  await expect(codeText).toHaveText(/^[A-Z0-9]{6}$/);
  return (await codeText.textContent())!.trim();
}

async function startPlanning(teacher: Seat) {
  const { page } = teacher;
  await page.getByRole("listitem").filter({ hasText: MISSION.title }).getByRole("button", { name: "Select" }).click();
  await expect(page.getByRole("button", { name: "Selected" })).toBeVisible();
  await page.getByRole("button", { name: "Start planning" }).click();
  await expect(page.getByText("Tell each team to use one shared screen")).toBeVisible();
}

const questionsOf = (team: "A" | "B") => (team === "A" ? MISSION.groupA : MISSION.groupB).questions;

/** Mat values for a story: the key for every key cell, a dash elsewhere. `wrong` breaks the first key cell. */
function matFor(code: string, key: Record<string, string>, wrong: boolean) {
  const layout = traceLayout(code);
  const keyed = keyCells(layout);
  const cells: { row: number; variable: string; value: string }[] = [];
  layout.lines.forEach((_, r) =>
    layout.variables.forEach((variable) => {
      const k = keyed.find((c) => c.row === r + 1 && c.variable === variable);
      cells.push({ row: r + 1, variable, value: k ? (key[cellId(r + 1, variable)] ?? "-") : "-" });
    }),
  );
  if (wrong) cells.find((c) => c.value !== "-")!.value = "999";
  return cells;
}

/** The two teammates' role cards for the open story: two roles each, duties shown, all four roles between them. */
async function expectRoles(a: Page, b: Page) {
  const held: string[] = [];
  for (const page of [a, b]) {
    const cards = page.getByRole("list", { name: /Roles for this story/ }).getByRole("listitem");
    await expect(cards).toHaveCount(2);
    for (let i = 0; i < 2; i++) {
      const text = (await cards.nth(i).innerText()).replace(/\s+/g, " ");
      const mine = ROLES.filter((role) => text.includes(role));
      expect(mine, `roles on card ${i}: ${text}`).toHaveLength(2);
      for (const role of mine) expect(text).toContain(ROLE_DUTIES[role]);
      if (page === a) held.push(...mine);
    }
  }
  expect([...held].sort()).toEqual([...ROLES].sort());
}

/** One team works through its stories on the reporter's screen. `flagStory` gets the right answer but a wrong mat cell. */
async function workStories(team: "A" | "B", reporter: Seat, mate: Seat, flagStory = -1) {
  const stories = questionsOf(team);
  const who = `${team.toLowerCase()}1`;
  for (let i = 0; i < stories.length; i++) {
    const q = stories[i];
    const { page } = reporter;
    await expect(page.getByRole("heading", { level: 2, name: q.title })).toBeVisible();
    await expect(mate.page.getByRole("heading", { level: 2, name: q.title })).toBeVisible();
    await expectRoles(page, mate.page);
    if (q.code && q.traceKey) {
      for (const c of matFor(q.code, q.traceKey, i === flagStory)) await page.getByLabel(`line ${c.row}, ${c.variable}`, { exact: true }).fill(c.value);
    }
    await page.getByRole("radiogroup").getByRole("radio").nth(q.options.indexOf(q.answer)).check();
    await page.getByLabel(/Why\? Write your reason/).fill(`Team ${team} reason for story ${i + 1}: it follows the code.`);
    if (i === 0) await shot(page, who, `team${team}-story1-filled`);
    await page.getByRole("button", { name: "Check answer" }).click();
    await expect(page.locator(".result-box")).toContainText("Correct");
    // The teammate's own screen gets the result without checking again.
    await expect(mate.page.locator(".result-box")).toContainText("Correct");
    if (i === 0) await shot(page, who, `team${team}-story1-checked`);
    await page.getByRole("button", { name: "Mark done" }).click();
    if (i + 1 < stories.length) await expect(page.getByRole("heading", { level: 2, name: stories[i + 1].title })).toBeVisible();
  }
}

test.describe.configure({ mode: "serial" });

test.beforeEach(() => {
  issues = [];
});

test("2 + 2 class finishes a full sprint", async ({ browser }) => {
  const teacher = await open(browser, "teacher");
  const [a1, a2, b1, b2] = await Promise.all(["a1", "a2", "b1", "b2"].map((n) => open(browser, n)));
  const students = [a1, a2, b1, b2];

  // Teacher: account, room, code.
  const code = await createRoom(teacher, `Period 3 ${run}`);
  await shot(teacher.page, "teacher", "room-created");

  // Students: account, join the room with the code, pick a team.
  for (const [s, team, group] of [
    [a1, "A", `Alpha${run}`],
    [a2, "A", undefined],
    [b1, "B", `Bravo${run}`],
    [b2, "B", undefined],
  ] as const) {
    await createAccount(s.page, "/build", s.name, false);
    await join(s.page, code, team, group);
  }
  for (const s of students) await expect(s.page.getByText("Nobody yet")).toHaveCount(0);
  await shot(a1.page, "a1", "lobby");
  await shot(b2.page, "b2", "lobby");

  // Teacher: pick the mission, start planning. The dashboard shows the mission and both teams.
  await startPlanning(teacher);
  for (const [seat, s] of [[1, a1], [2, a2], [1, b1], [2, b2]] as const) await expect(teacher.page.getByText(`Seat ${seat} · ${s.name}`)).toBeVisible();
  await expect(teacher.page.getByRole("button", { name: "Start work" })).toBeDisabled();
  await expect(teacher.page.getByText("Waiting for both teams to finish planning.")).toBeVisible();
  await shot(teacher.page, "teacher", "planning");

  // Planning: one student per team saves the plan, the teammate sees it.
  for (const [s, mate, team] of [
    [a1, a2, "A"],
    [b1, b2, "B"],
  ] as const) {
    await expect(s.page.getByRole("heading", { name: `Sprint planning: ${MISSION.title}` })).toBeVisible();
    await s.page.getByLabel(/Sprint goal/).fill(`Team ${team} will finish every story and check each answer.`);
    await shot(s.page, `${team.toLowerCase()}1`, "planning");
    await s.page.getByRole("button", { name: "We're planned" }).click();
    await expect(s.page.getByText("Your team is planned. Waiting for the teacher to start work.")).toBeVisible();
    await expect(mate.page.getByText("Your team is planned. Waiting for the teacher to start work.")).toBeVisible();
    await expect(mate.page.getByLabel(/Sprint goal/)).toHaveValue(`Team ${team} will finish every story and check each answer.`);
  }
  await expect(teacher.page.getByText("Both teams are planned.")).toBeVisible();
  await teacher.page.getByRole("button", { name: "Start work" }).click();
  await expect(teacher.page.getByText(/of 12:00/)).toBeVisible();

  // Team A works. Team B waits with a clear message.
  await expect(b1.page.getByRole("heading", { name: /Locked: Team A is working/ })).toBeVisible();
  await expect(b2.page.getByText(/Your stories open when Team A passes you the baton card/)).toBeVisible();
  await shot(b1.page, "b1", "waiting-for-A");
  await workStories("A", a1, a2);

  // Stand-up and baton.
  await expect(b1.page.getByRole("heading", { name: /Baton on its way/ })).toBeVisible();
  await shot(b1.page, "b1", "baton-on-its-way");
  const note = `We finished all of Team A. Watch the seat count on line 3 (${run}).`;
  await expect(a1.page.getByRole("heading", { name: "Stand-up and baton card" })).toBeVisible();
  await expect(a2.page.getByRole("heading", { name: "Stand-up and baton card" })).toBeVisible();
  await a1.page.getByLabel("Baton note").fill(note);
  await shot(a1.page, "a1", "standup");
  await a1.page.getByRole("button", { name: "Pass baton" }).click();
  await expect(a1.page.getByRole("heading", { name: /Locked: Team B is working/ })).toBeVisible();
  await expect(a2.page.getByRole("heading", { name: /Locked: Team B is working/ })).toBeVisible();
  await expect(teacher.page.getByText(note)).toBeVisible();

  // Team B unlocks, sees the baton note, finishes. One story has the right answer but a wrong mat cell.
  const flagIndex = questionsOf("B").findIndex((q) => q.code && q.traceKey);
  expect(flagIndex, "mission needs a Team B story with a trace mat").toBeGreaterThanOrEqual(0);
  for (const s of [b1, b2]) await expect(s.page.getByText(note)).toBeVisible();
  await shot(b1.page, "b1", "baton-card");
  await workStories("B", b1, b2, flagIndex);

  // Review (the leaderboard of the sprint), then retro.
  const velocity = [...questionsOf("A"), ...questionsOf("B")].reduce((n, q) => n + q.points, 0);
  for (const s of students) {
    await expect(s.page.getByRole("heading", { name: "Sprint review" })).toBeVisible();
    await expect(s.page.getByText(`Combined velocity`)).toBeVisible();
  }
  await expect(a1.page.getByRole("main").getByText(new RegExp(`^${velocity}\\s*points?$`))).toBeVisible();
  await expect(a1.page.getByRole("heading", { name: `Team A: Alpha${run}` })).toBeVisible();
  await expect(a1.page.getByRole("heading", { name: `Team B: Bravo${run}` })).toBeVisible();
  await shot(a1.page, "a1", "review");
  await shot(teacher.page, "teacher", "review");
  // Only the teacher can open the retro: students wait.
  for (const s of students) {
    await expect(s.page.getByText("Your teacher will open the retro.")).toBeVisible();
    await expect(s.page.getByRole("button", { name: "Go to retro" })).toHaveCount(0);
  }
  await teacher.page.getByRole("button", { name: "Start retro" }).click();

  for (const s of students) {
    await expect(s.page.getByRole("heading", { name: "Retrospective" })).toBeVisible();
    await s.page.getByLabel(/One improvement for next sprint/).fill(`${s.name} wants clearer turns.`);
    await s.page.getByLabel(/Your answer in one sentence/).fill(`${s.name}: a variable keeps a value under a name.`);
    if (s === a1) await shot(s.page, "a1", "retro");
    await s.page.getByRole("button", { name: "Send to teacher" }).click();
    await expect(s.page.getByRole("heading", { name: `Thank you, ${s.name}` })).toBeVisible();
  }
  await shot(a2.page, "a2", "retro-sent");

  // Teacher dashboard: results, story text, reflections, and the answer-vs-mat flag.
  const { page: t } = teacher;
  await expect(t.getByRole("heading", { name: "Results" })).toBeVisible();
  await expect(t.getByRole("heading", { name: `Team A: Alpha${run}` })).toBeVisible();
  await expect(t.getByRole("heading", { name: `Team B: Bravo${run}` })).toBeVisible();
  await expect(t.getByText(MISSION.title).first()).toBeVisible();
  const resultRows = t.getByRole("table", { name: "Story results" }).locator("tbody tr");
  await expect(resultRows).toHaveCount(questionsOf("A").length + questionsOf("B").length);
  for (const team of ["A", "B"] as const) {
    for (const q of questionsOf(team)) {
      const row = resultRows.filter({ hasText: q.title ?? q.prompt });
      await expect(row).toHaveCount(1);
      await expect(row).toContainText("Correct");
      await expect(row).toContainText(q.prompt.slice(0, 20));
    }
  }
  const flagged = resultRows.filter({ hasText: "Right answer, mat has mistakes" });
  await expect(flagged).toHaveCount(1);
  await expect(flagged).toContainText(questionsOf("B")[flagIndex].title!);
  const reflections = t.getByRole("table", { name: "Reflections" }).locator("tbody tr");
  await expect(reflections).toHaveCount(4);
  await shot(t, "teacher", "results");

  // Shared browser: sign out, sign in as another student, nothing of the first student is left.
  await a1.page.getByRole("button", { name: `Account: ${a1.name}` }).click();
  await a1.page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(a1.page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await a1.page.getByLabel("Name", { exact: true }).fill(b2.name);
  await a1.page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await a1.page.getByRole("button", { name: "Sign in" }).click();
  await expect(a1.page.getByRole("heading", { name: "Join your class sprint" })).toBeVisible();
  await expect(a1.page.getByLabel(/Room code/)).toHaveValue("");
  await expect(a1.page.getByLabel("Group name")).toHaveValue("");
  const stored = await a1.page.evaluate(() => localStorage.getItem("sprint-room"));
  expect(stored).toBeNull();
  const body = await a1.page.locator("body").innerText();
  for (const leftover of [a1.name, `Alpha${run}`, `Period 3 ${run}`, code]) expect(body).not.toContain(leftover);
  await shot(a1.page, "shared", "second-student-empty-form");

  expect(issues, issues.join("\n")).toEqual([]);
  for (const s of [teacher, ...students]) await s.context.close();
});

test("a room with students on one team only cannot start work, and says why", async ({ browser }) => {
  const teacher = await open(browser, "t2");
  const [a1, a2] = await Promise.all(["x1", "x2"].map((n) => open(browser, n)));
  const code = await createRoom(teacher, `Solo ${run}`);
  await createAccount(a1.page, "/build", a1.name, false);
  await join(a1.page, code, "A", `Only${run}`);
  await createAccount(a2.page, "/build", a2.name, false);
  await join(a2.page, code, "A");

  await startPlanning(teacher);
  await a1.page.getByLabel(/Sprint goal/).fill("We plan alone for now.");
  await a1.page.getByRole("button", { name: "We're planned" }).click();
  await expect(a2.page.getByText("Your team is planned. Waiting for the teacher to start work.")).toBeVisible();

  const t = teacher.page;
  await expect(t.getByText("Waiting for students to join Team B. Work cannot start with an empty team.")).toBeVisible();
  await expect(t.getByRole("button", { name: "Start work" })).toBeDisabled();
  await expect(t.getByRole("button", { name: "Start anyway" })).toBeDisabled();
  await shot(t, "teacher", "one-team-cannot-start");
  // The students are told the other team is missing, not left guessing.
  await expect(a1.page.getByText("Nobody has joined Team B yet. Work cannot start until someone does.")).toBeVisible();
  await shot(a1.page, "x1", "one-team-planning");

  expect(issues, issues.join("\n")).toEqual([]);
  for (const s of [teacher, a1, a2]) await s.context.close();
});

test("teacher unlocks a student who is locked out of sign-in", async ({ browser }) => {
  const teacher = await open(browser, "t3");
  const [s, other] = await Promise.all(["l1", "l2"].map((n) => open(browser, n)));
  const code = await createRoom(teacher, `Lockout ${run}`);
  await createAccount(s.page, "/build", s.name, false);
  await join(s.page, code, "A", `Locked${run}`);
  await createAccount(other.page, "/build", other.name, false);
  await join(other.page, code, "B", `Free${run}`);

  const signIn = async (password: string) => {
    await s.page.getByLabel("Name", { exact: true }).fill(s.name);
    await s.page.getByLabel("Password", { exact: true }).fill(password);
    await s.page.getByRole("button", { name: "Sign in" }).click();
  };
  await s.page.getByRole("button", { name: `Account: ${s.name}` }).click();
  await s.page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(s.page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  // Ten wrong passwords are answered normally; the next try is blocked, even with the right password.
  for (let i = 0; i < 10; i++) {
    await signIn("wrong-pass");
    await expect(s.page.getByText("Wrong name or password.")).toBeVisible();
  }
  await signIn(PASSWORD);
  await expect(s.page.getByText("Too many attempts. Try again in a few minutes.")).toBeVisible();

  // The teacher sees each student with an unlock button and clears this one.
  const row = teacher.page.getByRole("listitem").filter({ hasText: s.name });
  await expect(row).toHaveCount(1);
  await row.getByRole("button", { name: "Unlock sign-in" }).click();
  await expect(row.getByText("Unlocked")).toBeVisible();
  await shot(teacher.page, "teacher", "unlocked");

  // Signed in: the form is gone and the student is back at the join screen (sign-out cleared the saved room).
  await signIn(PASSWORD);
  await expect(s.page.getByRole("heading", { name: "Join your class sprint" })).toBeVisible();

  // The expected sign-in failures show up as 400/429 responses and console lines; anything else still fails the test.
  const expected = (m: string) => /HTTP (400|429): POST .*\/api\/auth|Failed to load resource/.test(m);
  const unexpected = issues.filter((m) => !expected(m));
  expect(unexpected, unexpected.join("\n")).toEqual([]);
  for (const x of [teacher, s, other]) await x.context.close();
});
