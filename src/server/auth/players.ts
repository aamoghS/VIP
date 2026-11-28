import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { and, eq, gt, lte } from "drizzle-orm";
import { env } from "@/env";
import { getDb } from "@/server/db";
import { players, sessions, type Role } from "@/server/db/schema";
import { progressAfterWrite, progressGeneration } from "./mergeProgress";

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

const emptyProgress = (): PlayerProgress => ({
  xp: 0,
  unlockedItems: [],
  sprintStage: 1,
  questionsSolved: 0,
  teamMissionsCompleted: 0,
  topicStats: {},
  explanations: [],
  generation: 0,
});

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

/** Compares hashes so the check takes the same time wherever the codes differ. Ignores case and outer spaces. */
function sameCode(given: string, expected: string) {
  const digest = (value: string) => createHash("sha256").update(value.trim().toLowerCase()).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

function nameKey(name: string) {
  return name.trim().replace(/\s+/g, " ");
}

/** Keeps only object elements, so a null or junk entry cannot break the merge for every later save. */
function objects<T>(list: unknown): T[] {
  return Array.isArray(list) ? list.filter((item) => item && typeof item === "object") : [];
}

function readProgress(value: unknown): PlayerProgress {
  if (!value || typeof value !== "object") return emptyProgress();
  const row = value as Partial<PlayerProgress>;
  return {
    xp: Number.isFinite(row.xp) ? Number(row.xp) : 0,
    unlockedItems: objects(row.unlockedItems),
    sprintStage: Number.isFinite(row.sprintStage) ? Number(row.sprintStage) : 1,
    questionsSolved: Number.isFinite(row.questionsSolved) ? Number(row.questionsSolved) : 0,
    teamMissionsCompleted: Number.isFinite(row.teamMissionsCompleted) ? Number(row.teamMissionsCompleted) : 0,
    topicStats: row.topicStats && typeof row.topicStats === "object" ? row.topicStats : {},
    explanations: objects(row.explanations),
    generation: progressGeneration(row.generation),
  };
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

export async function signUp(name: string, password: string, progress: PlayerProgress, role: Role = "student", teacherCode = "") {
  const display = nameKey(name);
  if (display.length < 2 || display.length > 24) return { error: "Use a name, 2 to 24 characters." };
  if (password.length < 4 || password.length > 72) return { error: "Password needs at least 4 characters." };
  if (role === "teacher") {
    const expected = env.TEACHER_CODE?.trim();
    if (!expected) return { error: "Teacher sign-up is closed." };
    if (!sameCode(teacherCode, expected)) return { error: "That teacher code is not right." };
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
  const [row] = await getDb()
    .select()
    .from(players)
    .where(eq(players.nameKey, display.toLowerCase()))
    .limit(1);
  if (!row || !checkPassword(password, row.passwordHash)) return { error: "Wrong name or password." };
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
    const next = progressAfterWrite(stored, reset ? stored : readProgress(progress), reset);
    await tx.update(players).set({ progress: next, updatedAt: new Date() }).where(eq(players.id, session.playerId));
    return next;
  });
}
