import { Pool } from "pg";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type { PgColumn } from "drizzle-orm/pg-core";
import { questions } from "../src/server/db/schema";
import { bankRows } from "../src/server/questions/seed-rows";

// Table comes from the Drizzle migrations (pnpm db:migrate). Direct URL for bulk writes.
const raw = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!raw) throw new Error("DATABASE_URL is not set");

const pool = new Pool({ connectionString: raw, max: 1 });

const incoming = (column: PgColumn) => sql.raw(`excluded."${column.name}"`);

async function main() {
  const db = drizzle(pool);
  const rows = bankRows();

  // Upsert by id: safe to re-run, never drops rows.
  for (let i = 0; i < rows.length; i += 40) {
    await db
      .insert(questions)
      .values(rows.slice(i, i + 40))
      .onConflictDoUpdate({
        target: questions.id,
        set: {
          topic: incoming(questions.topic),
          type: incoming(questions.type),
          prompt: incoming(questions.prompt),
          options: incoming(questions.options),
          currentAnswer: incoming(questions.currentAnswer),
          reasoning: incoming(questions.reasoning),
          complexity: incoming(questions.complexity),
          bloomLevel: incoming(questions.bloomLevel),
          critical: incoming(questions.critical),
        },
      });
  }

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
