import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { and, eq, gt, lte } from "drizzle-orm";
import { env } from "@/env";
import { getDb } from "@/server/db";
import { players, sessions, type Role } from "@/server/db/schema";
import { progressAfterWrite } from "./mergeProgress";
import { LIMITED_MESSAGE, SIGN_IN_MAX, TEACHER_CODE_MAX, clearFailures, countAttempt } from "./rateLimit";
import { readProgress } from "./progressShape";

export const SESSION_COOKIE = "vip_session";
const COOKIE = SESSION_COOKIE;

export type PlayerProgress = {
  xp: number;
  unlockedItems: { id: string; name: string; icon: string }[];
  sprintStage: number;
  questionsSolved: number;
  teamMissionsCompleted: number;
  topicStats: Record<string, { attempted: number; correct: number }>;
  explanations: { topic: string; text: string }[];
  generation: number;
};

function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${hash}`;
}

function checkPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const next = scryptSync(password, salt, 32);
  const prev = Buffer.from(hash, "hex");
  if (next.length !== prev.length) return false;
  return timingSafeEqual(next, prev);
}

const DUMMY_HASH = hashPassword("dummy-password-for-timing");

/** Compares hashes so the check takes the same time wherever the codes differ. Ignores case and outer spaces. */
function sameCode(given: string, expected: string) {
  const digest = (value: string) => createHash("sha256").update(value.trim().toLowerCase()).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

function nameKey(name: string) {
  return name.trim().replace(/\s+/g, " ");
}

/** Rate-limit bucket for sign-in attempts on a name. Shared by signIn and the teacher unlock. */
export function signInBucket(name: string) {
  return `signin:${nameKey(name).toLowerCase()}`;
}

const SESSION_MS = 60 * 60 * 24 * 30 * 1000;

async function setSession(playerId: string) {
  const token = randomBytes(24).toString("hex");
  const db = getDb();
  await db.delete(sessions).where(and(eq(sessions.playerId, playerId), lte(sessions.expiresAt, new Date())));
  await db.insert(sessions).values({ token, playerId, expiresAt: new Date(Date.now() + SESSION_MS) });
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
    secure: process.env.NODE_ENV === "production",
  });
}

export async function currentPlayer() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const [found] = await getDb()
    .select({ player: players })
    .from(sessions)
    .innerJoin(players, eq(players.id, sessions.playerId))
    .where(and(eq(sessions.token, token), gt(sessions.expiresAt, new Date())))
    .limit(1);
  const row = found?.player;
  if (!row) return null;
  return { name: row.name, role: row.role, progress: readProgress(row.progress) };
}

export async function currentPlayerId() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const [row] = await getDb()
    .select({ id: players.id })
    .from(sessions)
    .innerJoin(players, eq(players.id, sessions.playerId))
    .where(and(eq(sessions.token, token), gt(sessions.expiresAt, new Date())))
    .limit(1);
  return row?.id ?? null;
}

export async function signUp(name: string, password: string, progress: PlayerProgress, role: Role = "student", teacherCode = "", ip = "unknown") {
  const display = nameKey(name);
  if (display.length < 2 || display.length > 24) return { error: "Use a name, 2 to 24 characters." };
  if (password.length < 4 || password.length > 72) return { error: "Password needs at least 4 characters." };
  if (role === "teacher") {
    const expected = env.TEACHER_CODE?.trim();
    if (!expected) return { error: "Teacher sign-up is closed." };
    const bucket = `teacher-code:${ip}`;
    if (await countAttempt(bucket, TEACHER_CODE_MAX)) return { error: LIMITED_MESSAGE, limited: true };
    if (!sameCode(teacherCode, expected)) return { error: "That teacher code is not right." };
    await clearFailures(bucket);
  }
  const id = randomUUID();
  try {
    await getDb().insert(players).values({
      id,
      name: display,
      nameKey: display.toLowerCase(),
      passwordHash: hashPassword(password),
      role,
      progress: readProgress(progress),
    });
  } catch (error) {
    // drizzle-orm wraps driver errors in DrizzleQueryError, so the Postgres code sits on `cause`.
    const { code, cause } = error as { code?: string; cause?: { code?: string } };
    if ((cause?.code ?? code) === "23505") return { error: "That name is taken." };
    throw error;
  }
  await setSession(id);
  return { name: display, role, progress: readProgress(progress) };
}

export async function signIn(name: string, password: string) {
  const display = nameKey(name);
  if (!display || !password) return { error: "Name and password." };
  const wrong = { error: "Wrong name or password." };
  if (display.length > 24) return wrong;
  const bucket = signInBucket(name);
  const [row] = await getDb()
    .select()
    .from(players)
    .where(eq(players.nameKey, display.toLowerCase()))
    .limit(1);
  if (!row) {
    // Same scrypt cost as a real name, so timing does not reveal which names exist.
    checkPassword(password, DUMMY_HASH);
    return wrong;
  }
  // Count first and decide from the count, so parallel guesses cannot slip past the cap. Only existing names get a row.
  if (await countAttempt(bucket, SIGN_IN_MAX)) return { error: LIMITED_MESSAGE, limited: true };
  if (!checkPassword(password, row.passwordHash)) return wrong;
  await clearFailures(bucket);
  await setSession(row.id);
  return { name: row.name, role: row.role, progress: readProgress(row.progress) };
}

export async function signOut() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) {
    await getDb().delete(sessions).where(eq(sessions.token, token));
  }
  jar.set(COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
}

/**
 * Saves a player's progress and returns what is now stored, or null when not signed in.
 * A normal save merges into the stored copy, so an older tab or device cannot lower anything.
 * `reset` replaces it and bumps the generation, so a save from before that reset cannot merge back.
 */
export async function saveProgress(progress: PlayerProgress, reset = false) {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const [session] = await getDb()
    .select({ playerId: sessions.playerId })
    .from(sessions)
    .where(and(eq(sessions.token, token), gt(sessions.expiresAt, new Date())))
    .limit(1);
  if (!session) return null;
  // The row lock keeps two saves at once from each merging into the same old copy.
  return getDb().transaction(async (tx) => {
    const [row] = await tx.select({ progress: players.progress }).from(players).where(eq(players.id, session.playerId)).for("update");
    if (!row) return null;
    const stored = readProgress(row.progress);
    // `{ reset: true }` is not a progress snapshot. Ignore it, and ignore any save from an older generation.
    // Each side is already capped, but the union can still double that. Shape the result before it is stored.
    const next = readProgress(progressAfterWrite(stored, reset ? stored : readProgress(progress), reset));
    await tx.update(players).set({ progress: next, updatedAt: new Date() }).where(eq(players.id, session.playerId));
    return next;
  });
}
