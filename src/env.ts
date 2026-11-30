import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const env = createEnv({
  server: {
    DATABASE_URL: z.string().url(),
    // Invite code a new teacher account must present. Unset means teacher sign-up is closed.
    TEACHER_CODE: z.string().optional(),
    // Gemini key for hints and Why feedback. Unset turns the AI off; everything else works as before.
    GEMINI_API_KEY: z.string().optional(),
  },
  client: {},
  runtimeEnv: {
    DATABASE_URL: process.env.DATABASE_URL,
    TEACHER_CODE: process.env.TEACHER_CODE,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  },
  skipValidation: !!process.env.SKIP_ENV_VALIDATION,
  emptyStringAsUndefined: true,
});
