import { eq, sql } from "drizzle-orm";
import { getDb } from "@/server/db";
import { authAttempts } from "@/server/db/schema";

export const MAX_FAILURES = 10;
export const WINDOW_MINUTES = 15;
export const LIMITED_MESSAGE = "Too many attempts. Try again in a few minutes.";

/** First address in x-forwarded-for (set by Vercel), else x-real-ip, else "unknown". */
export function clientIp(headers: Headers) {
  const first = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return first || headers.get("x-real-ip")?.trim() || "unknown";
}

/** True when the bucket already has too many failures in the current window. */
export async function isLimited(bucket: string) {
  const [row] = await getDb()
    .select({ failures: authAttempts.failures })
    .from(authAttempts)
    .where(sql`${authAttempts.bucket} = ${bucket} and ${authAttempts.windowStart} > now() - make_interval(mins => ${WINDOW_MINUTES})`)
    .limit(1);
  return (row?.failures ?? 0) >= MAX_FAILURES;
}

/** Counts one failure in a single upsert. A row whose window has lapsed restarts at 1, which also prunes it. */
export async function recordFailure(bucket: string) {
  const lapsed = sql`${authAttempts.windowStart} <= now() - make_interval(mins => ${WINDOW_MINUTES})`;
  await getDb()
    .insert(authAttempts)
    .values({ bucket, failures: 1 })
    .onConflictDoUpdate({
      target: authAttempts.bucket,
      set: {
        failures: sql`case when ${lapsed} then 1 else ${authAttempts.failures} + 1 end`,
        windowStart: sql`case when ${lapsed} then now() else ${authAttempts.windowStart} end`,
      },
    });
}

export async function clearFailures(bucket: string) {
  await getDb().delete(authAttempts).where(eq(authAttempts.bucket, bucket));
}
