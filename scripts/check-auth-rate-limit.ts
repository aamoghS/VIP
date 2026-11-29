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
    headers: { "content-type": "application/json", "x-forwarded-for": `${ip}, 10.0.0.1` },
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

// Unknown names fail the same way and are limited the same way.
const ghost = `ghost-${run}`;
for (let i = 0; i < 10; i++) await signIn(ghost, "x", "4.4.4.4");
const ghostLocked = await signIn(ghost, "x", "4.4.4.4");
check("unknown name is limited like a real one", ghostLocked.status === 429);

// Teacher-code guesses are limited per IP.
for (let i = 0; i < 10; i++) {
  const bad = await teacherSignUp(`t${i}-${run}`, "nope", "5.5.5.5");
  if (bad.status !== 400 || bad.body.error !== "That teacher code is not right.") check(`bad code ${i + 1} is 400`, false);
}
const codeLocked = await teacherSignUp(`t-ok-${run}`, teacherCode, "5.5.5.5");
check("11th teacher sign-up with right code is 429", codeLocked.status === 429);
check("another IP is unaffected", (await teacherSignUp(`t-other-${run}`, teacherCode, "6.6.6.6")).status === 200);
check("student sign-up from the locked IP still works", (await post({ mode: "create", name: `s-${run}`, password: "right-pw" }, "5.5.5.5")).status === 200);

process.exit(failed ? 1 : 0);
