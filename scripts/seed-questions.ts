import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { questions } from "../src/server/db/schema";
import { bankRows } from "../src/server/questions/seed-rows";

// Table comes from the Drizzle migration (npm run db:push). Direct URL for bulk writes.
const raw = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!raw) throw new Error("DATABASE_URL is not set");

const pool = new Pool({ connectionString: raw, max: 1 });

async function main() {
  const db = drizzle(pool);
  const rows = bankRows();

  // One transaction: the app reads this table, so a failed insert must not leave it empty.
  await db.transaction(async (tx) => {
    await tx.delete(questions);
    for (let i = 0; i < rows.length; i += 40) {
      await tx.insert(questions).values(rows.slice(i, i + 40));
    }
  });

  const { rows: [{ count, critical }] } = await pool.query<{ count: string; critical: string }>(
    "select count(*) as count, count(*) filter (where critical) as critical from public.questions",
  );
  console.log(JSON.stringify({ questions: Number(count), critical: Number(critical) }));
  await pool.end();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
