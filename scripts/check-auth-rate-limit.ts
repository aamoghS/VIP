// Needs a running app on a disposable DB (not part of `check`):
//   DATABASE_URL=<pgx url> TEACHER_CODE=letmein bun run dev
//   BASE_URL=http://localhost:3000 TEACHER_CODE=letmein tsx scripts/check-auth-rate-limit.ts
export {};

const base =process.env.BASE_URL ?? "http://localhost:3000";
const teacherCode = process.env.TEACHER_CODE ?? "letmein";
const run = Date.now().toString(36);

let failed = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok) failed++;
}

async function post(body: Record<string, unknown>, ip: string) {
  const res = await fetch(`${base}/api/auth`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": ip },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as { error?: string } };
}

const signIn = (name: string, password: string, ip: string) => post({ name, password }, ip);
const teacherSignUp = (name: string, code: string, ip: string) =>
  post({ mode: "create", name, password: "secret1", role: "teacher", teacherCode: code }, ip);

const alice = `alice-${run}`;
const bob = `bob-${run}`;
const carol = `carol-${run}`;
for (const name of [alice, bob, carol]) {
  const made = await post({ mode: "create", name, password: "right-pw" }, "9.9.9.9");
  check(`create ${name}`, made.status === 200);
}

// 10 bad sign-ins, then the 11th with the right password is refused.
for (let i = 0; i < 10; i++) {
  const bad = await signIn(alice, "wrong", "1.1.1.1");
  if (bad.status !== 400 || bad.body.error !== "Wrong name or password.") check(`bad guess ${i + 1} is 400`, false);
}
const locked = await signIn(alice, "right-pw", "1.1.1.1");
check("11th sign-in with right password is 429", locked.status === 429 && locked.body.error === "Too many attempts. Try again in a few minutes.");
check("name is locked from another IP too", (await signIn(alice.toUpperCase(), "right-pw", "2.2.2.2")).status === 429);

// Other names unaffected; a success clears its own bucket.
check("other name still signs in", (await signIn(bob, "right-pw", "1.1.1.1")).status === 200);
for (let i = 0; i < 9; i++) await signIn(carol, "wrong", "3.3.3.3");
check("9 failures then success signs in", (await signIn(carol, "right-pw", "3.3.3.3")).status === 200);
for (let i = 0; i < 9; i++) await signIn(carol, "wrong", "3.3.3.3");
check("success cleared the count (9 more failures still allow sign-in)", (await signIn(carol, "right-pw", "3.3.3.3")).status === 200);

// Unknown and over-long names fail like a wrong password and are never counted (no rows written).
const ghost = `ghost-${run}`;
for (let i = 0; i < 12; i++) await signIn(ghost, "x", "4.4.4.4");
const ghostAgain = await signIn(ghost, "x", "4.4.4.4");
check("unknown name never 429s", ghostAgain.status === 400 && ghostAgain.body.error === "Wrong name or password.");
const longName = await signIn("x".repeat(5000), "x", "4.4.4.4");
check("over-long name is a plain wrong-password 400", longName.status === 400 && longName.body.error === "Wrong name or password.");

// Teacher-code guesses are limited per IP.
for (let i = 0; i < 30; i++) {
  const bad = await teacherSignUp(`t${i}-${run}`, "nope", "5.5.5.5");
  if (bad.status !== 400 || bad.body.error !== "That teacher code is not right.") check(`bad code ${i + 1} is 400`, false);
}
const codeLocked = await teacherSignUp(`t-ok-${run}`, teacherCode, "5.5.5.5");
check("31st teacher sign-up with right code is 429", codeLocked.status === 429);
check("another IP is unaffected", (await teacherSignUp(`t-other-${run}`, teacherCode, "6.6.6.6")).status === 200);
check("student sign-up from the locked IP still works", (await post({ mode: "create", name: `s-${run}`, password: "right-pw" }, "5.5.5.5")).status === 200);

// 30 parallel wrong guesses for one name: at most 10 may get past the cap.
const dave = `dave-${run}`;
await post({ mode: "create", name: dave, password: "right-pw" }, "9.9.9.9");
const burst = await Promise.all(Array.from({ length: 30 }, () => signIn(dave, "wrong", "7.7.7.7")));
const passed = burst.filter((r) => r.status !== 429).length;
console.log(`burst: ${passed} not-429, ${30 - passed} 429`);
check("at most 10 of 30 parallel guesses get past the cap", passed <= 10);
check("right password after the burst is 429", (await signIn(dave, "right-pw", "7.7.7.7")).status === 429);

process.exit(failed ? 1 : 0);
