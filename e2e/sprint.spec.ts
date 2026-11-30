import { mkdirSync } from "node:fs";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { MISSIONS } from "../src/app/build/missions";
import { sprintBudgetMinutes } from "../src/lib/sprint/budget";
import { toPublicMission } from "../src/lib/sprint/mission";
import { ROLES, ROLE_DUTIES, rolesFor } from "../src/lib/sprint/roles";
import { cellId, keyCells, traceLayout } from "../src/lib/sprint/trace";

/**
 * Real-browser run of one class sprint with 1 teacher and 2 teams of 2 (4 students) or of 3 (6 students) on 1366x768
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

/** The role strip for the open story on every teammate's screen: one card per seat with that seat's roles and duties; together all four roles. */
async function expectRoles(pages: Page[], storyIndex: number) {
  const size = pages.length;
  for (const page of pages) {
    const cards = page.getByRole("list", { name: /Roles for this story/ }).getByRole("listitem");
    await expect(cards).toHaveCount(size);
    const held: string[] = [];
    for (let i = 0; i < size; i++) {
      const text = (await cards.nth(i).innerText()).replace(/\s+/g, " ");
      const want = rolesFor(i, storyIndex, size);
      const mine = ROLES.filter((role) => text.includes(role));
      expect([...mine].sort(), `roles on card ${i}: ${text}`).toEqual([...want].sort());
      for (const role of mine) expect(text).toContain(ROLE_DUTIES[role]);
      held.push(...mine);
    }
    expect([...held].sort()).toEqual([...ROLES].sort());
  }
}

/** One team works through its stories on the reporter's screen. `flagStory` gets the right answer but a wrong mat cell. */
async function workStories(team: "A" | "B", reporter: Seat, mates: Seat[], who: string, flagStory = -1) {
  const stories = questionsOf(team);
  for (let i = 0; i < stories.length; i++) {
    const q = stories[i];
    const { page } = reporter;
    await expect(page.getByRole("heading", { level: 2, name: q.title })).toBeVisible();
    for (const mate of mates) await expect(mate.page.getByRole("heading", { level: 2, name: q.title })).toBeVisible();
    await expectRoles([page, ...mates.map((m) => m.page)], i);
    if (q.code && q.traceKey) {
      for (const c of matFor(q.code, q.traceKey, i === flagStory)) await page.getByLabel(`line ${c.row}, ${c.variable}`, { exact: true }).fill(c.value);
    }
    await page.getByRole("radiogroup").getByRole("radio").nth(q.options.indexOf(q.answer)).check();
    await page.getByLabel(/Why\? Write your reason/).fill(`Team ${team} reason for story ${i + 1}: it follows the code.`);
    if (i === 0) await shot(page, who, `team${team}-story1-filled`);
    await page.getByRole("button", { name: "Check answer" }).click();
    await expect(page.locator(".result-box")).toContainText("Correct");
    // Each teammate's own screen gets the result without checking again.
    for (const mate of mates) await expect(mate.page.locator(".result-box")).toContainText("Correct");
    if (i === 0) await shot(page, who, `team${team}-story1-checked`);
    await page.getByRole("button", { name: "Mark done" }).click();
    if (i + 1 < stories.length) await expect(page.getByRole("heading", { level: 2, name: stories[i + 1].title })).toBeVisible();
  }
}

test.describe.configure({ mode: "serial" });

test.beforeEach(() => {
  issues = [];
});

for (const size of [2, 3] as const) {
  test(`${size} + ${size} class finishes a full sprint`, async ({ browser }) => {
    const tag = `${size}${run}`;
    const id = (team: "a" | "b", n: number) => `s${size}${team}${n}`;
    const teacher = await open(browser, `tch${size}`);
    const nums = Array.from({ length: size }, (_, i) => i + 1);
    const teamA = await Promise.all(nums.map((n) => open(browser, id("a", n))));
    const teamB = await Promise.all(nums.map((n) => open(browser, id("b", n))));
    const [a1] = teamA;
    const [b1] = teamB;
    const bLast = teamB[size - 1];
    const matesA = teamA.slice(1);
    const matesB = teamB.slice(1);
    const students = [...teamA, ...teamB];

    // Teacher: account, room, code.
    const code = await createRoom(teacher, `Period 3 ${tag}`);
    await shot(teacher.page, `tch${size}`, "room-created");

    // Students: account, join the room with the code, pick a team. The first of each team names the group.
    for (const [team, members, group] of [
      ["A", teamA, `Alpha${tag}`],
      ["B", teamB, `Bravo${tag}`],
    ] as const) {
      for (const [i, s] of members.entries()) {
        await createAccount(s.page, "/build", s.name, false);
        await join(s.page, code, team, i === 0 ? group : undefined);
      }
    }
    for (const s of students) await expect(s.page.getByText("Nobody yet")).toHaveCount(0);
    await shot(a1.page, id("a", 1), "lobby");
    await shot(bLast.page, id("b", size), "lobby");

    // Teacher: pick the mission, start planning. The dashboard shows the mission and both teams, seats 1..size.
    await startPlanning(teacher);
    for (const members of [teamA, teamB]) {
      for (const [i, s] of members.entries()) await expect(teacher.page.getByText(`Seat ${i + 1} · ${s.name}`)).toBeVisible();
    }
    await expect(teacher.page.getByRole("button", { name: "Start work" })).toBeDisabled();
    await expect(teacher.page.getByText("Waiting for both teams to finish planning.")).toBeVisible();
    await shot(teacher.page, `tch${size}`, "planning");

    // Planning: one student per team saves the plan, every teammate sees it.
    for (const [s, mates, team] of [
      [a1, matesA, "A"],
      [b1, matesB, "B"],
    ] as const) {
      await expect(s.page.getByRole("heading", { name: `Sprint planning: ${MISSION.title}` })).toBeVisible();
      await s.page.getByLabel(/Sprint goal/).fill(`Team ${team} will finish every story and check each answer.`);
      await shot(s.page, id(team === "A" ? "a" : "b", 1), "planning");
      await s.page.getByRole("button", { name: "We're planned" }).click();
      await expect(s.page.getByText("Your team is planned. Waiting for the teacher to start work.")).toBeVisible();
      for (const mate of mates) {
        await expect(mate.page.getByText("Your team is planned. Waiting for the teacher to start work.")).toBeVisible();
        await expect(mate.page.getByLabel(/Sprint goal/)).toHaveValue(`Team ${team} will finish every story and check each answer.`);
      }
    }
    await expect(teacher.page.getByText("Both teams are planned.")).toBeVisible();
    await teacher.page.getByRole("button", { name: "Start work" }).click();
    await expect(teacher.page.getByText(`of ${sprintBudgetMinutes(toPublicMission(MISSION), 2 * size)}:00`)).toBeVisible();

    // Team A works. Team B waits with a clear message.
    await expect(b1.page.getByRole("heading", { name: /Locked: Team A is working/ })).toBeVisible();
    await expect(bLast.page.getByText(/Your stories open when Team A passes you the baton card/)).toBeVisible();
    await shot(b1.page, id("b", 1), "waiting-for-A");
    await workStories("A", a1, matesA, id("a", 1));

    // Stand-up and baton.
    await expect(b1.page.getByRole("heading", { name: /Baton on its way/ })).toBeVisible();
    await shot(b1.page, id("b", 1), "baton-on-its-way");
    const note = `We finished all of Team A. Watch the seat count on line 3 (${tag}).`;
    for (const s of teamA) await expect(s.page.getByRole("heading", { name: "Stand-up and baton card" })).toBeVisible();
    await a1.page.getByLabel("Baton note").fill(note);
    await shot(a1.page, id("a", 1), "standup");
    await a1.page.getByRole("button", { name: "Pass baton" }).click();
    for (const s of teamA) await expect(s.page.getByRole("heading", { name: /Locked: Team B is working/ })).toBeVisible();
    await expect(teacher.page.getByText(note)).toBeVisible();

    // Team B unlocks, sees the baton note, finishes. One story has the right answer but a wrong mat cell.
    const flagIndex = questionsOf("B").findIndex((q) => q.code && q.traceKey);
    expect(flagIndex, "mission needs a Team B story with a trace mat").toBeGreaterThanOrEqual(0);
    for (const s of teamB) await expect(s.page.getByText(note)).toBeVisible();
    await shot(b1.page, id("b", 1), "baton-card");
    await workStories("B", b1, matesB, id("b", 1), flagIndex);

    // Review (the leaderboard of the sprint), then retro.
    const velocity = [...questionsOf("A"), ...questionsOf("B")].reduce((n, q) => n + q.points, 0);
    for (const s of students) {
      await expect(s.page.getByRole("heading", { name: "Sprint review" })).toBeVisible();
      await expect(s.page.getByText(`Combined velocity`)).toBeVisible();
    }
    await expect(a1.page.getByRole("main").getByText(new RegExp(`^${velocity}\\s*points?$`))).toBeVisible();
    await expect(a1.page.getByRole("heading", { name: `Team A: Alpha${tag}` })).toBeVisible();
    await expect(a1.page.getByRole("heading", { name: `Team B: Bravo${tag}` })).toBeVisible();
    await shot(a1.page, id("a", 1), "review");
    await shot(teacher.page, `tch${size}`, "review");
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
      if (s === a1) await shot(s.page, id("a", 1), "retro");
      await s.page.getByRole("button", { name: "Send to teacher" }).click();
      await expect(s.page.getByRole("heading", { name: `Thank you, ${s.name}` })).toBeVisible();
    }
    await shot(teamA[1].page, id("a", 2), "retro-sent");

    // Teacher dashboard: results, story text, reflections from every student, and the answer-vs-mat flag.
    const { page: t } = teacher;
    await expect(t.getByRole("heading", { name: "Results" })).toBeVisible();
    await expect(t.getByRole("heading", { name: `Team A: Alpha${tag}` })).toBeVisible();
    await expect(t.getByRole("heading", { name: `Team B: Bravo${tag}` })).toBeVisible();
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
    await expect(reflections).toHaveCount(students.length);
    for (const s of students) await expect(reflections.filter({ hasText: s.name })).toHaveCount(1);
    await shot(t, `tch${size}`, "results");

    // Shared browser: sign out, sign in as another student, nothing of the first student is left.
    await a1.page.getByRole("button", { name: `Account: ${a1.name}` }).click();
    await a1.page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(a1.page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await a1.page.getByLabel("Name", { exact: true }).fill(bLast.name);
    await a1.page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await a1.page.getByRole("button", { name: "Sign in" }).click();
    await expect(a1.page.getByRole("heading", { name: "Join your class sprint" })).toBeVisible();
    await expect(a1.page.getByLabel(/Room code/)).toHaveValue("");
    await expect(a1.page.getByLabel("Group name")).toHaveValue("");
    const stored = await a1.page.evaluate(() => localStorage.getItem("sprint-room"));
    expect(stored).toBeNull();
    const body = await a1.page.locator("body").innerText();
    for (const leftover of [a1.name, `Alpha${tag}`, `Period 3 ${tag}`, code]) expect(body).not.toContain(leftover);
    await shot(a1.page, "shared", "second-student-empty-form");

    expect(issues, issues.join("\n")).toEqual([]);
    for (const s of [teacher, ...students]) await s.context.close();
  });
}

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
