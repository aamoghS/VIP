import { ipAddress } from "@vercel/functions";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/server/db";
import { authAttempts } from "@/server/db/schema";

export const SIGN_IN_MAX = 10;
export const TEACHER_CODE_MAX = 30;
export const WINDOW_MINUTES = 15;
export const LIMITED_MESSAGE = "Too many attempts. Try again in a few minutes.";

/** Vercel's client address (x-real-ip), else x-vercel-forwarded-for, else "unknown". Never reads x-forwarded-for. */
export function clientIp(request: Request) {
  return ipAddress(request) ?? request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

/**
 * Counts one attempt in a single upsert and returns true when the bucket is over `max` for the current window.
 * Counting first, then deciding from the returned count, keeps parallel requests from slipping past the cap.
 * A row whose window has lapsed restarts at 1. Rows are only created for existing player names and teacher-code IPs.
 */
export async function countAttempt(bucket: string, max: number) {
  const lapsed = sql`${authAttempts.windowStart} <= now() - make_interval(mins => ${WINDOW_MINUTES})`;
  const [row] = await getDb()
    .insert(authAttempts)
    .values({ bucket, failures: 1 })
    .onConflictDoUpdate({
      target: authAttempts.bucket,
      set: {
        failures: sql`case when ${lapsed} then 1 else ${authAttempts.failures} + 1 end`,
        windowStart: sql`case when ${lapsed} then now() else ${authAttempts.windowStart} end`,
      },
    })
    .returning({ failures: authAttempts.failures });
  return row.failures > max;
}

/** True when the bucket has reached `max` inside the current window, so the next attempt would be refused. Counts nothing. */
export async function isLockedOut(bucket: string, max: number) {
  const [row] = await getDb()
    .select({ failures: authAttempts.failures })
    .from(authAttempts)
    .where(and(eq(authAttempts.bucket, bucket), sql`${authAttempts.windowStart} > now() - make_interval(mins => ${WINDOW_MINUTES})`));
  return (row?.failures ?? 0) >= max;
}

export async function clearFailures(bucket: string) {
  await getDb().delete(authAttempts).where(eq(authAttempts.bucket, bucket));
}
