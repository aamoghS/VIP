import { boolean, index, integer, jsonb, pgTable, serial, text, timestamp, unique } from "drizzle-orm/pg-core";
import type { SprintState } from "@/lib/sprint/types";

export type Role = "student" | "teacher";

export const players = pgTable("players", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  nameKey: text("name_key").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").$type<Role>().notNull().default("student"),
  progress: jsonb("progress").$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const sessions = pgTable(
  "sessions",
  {
    token: text("token").primaryKey(),
    playerId: text("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("sessions_player_id_idx").on(t.playerId)],
);

export const rooms = pgTable("rooms", {
  code: text("code").primaryKey(),
  className: text("class_name").notNull(),
  ownerId: text("owner_id").notNull().references(() => players.id, { onDelete: "cascade" }),
  missionId: text("mission_id"),
  state: jsonb("state").$type<SprintState>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const storyResults = pgTable(
  "story_results",
  {
    id: serial("id").primaryKey(),
    roomCode: text("room_code").notNull().references(() => rooms.code, { onDelete: "cascade" }),
    round: integer("round").notNull(),
    team: text("team").notNull(),
    storyIndex: integer("story_index").notNull(),
    missionId: text("mission_id").notNull(),
    topic: text("topic").notNull(),
    objective: integer("objective").notNull(),
    points: integer("points").notNull(),
    correct: boolean("correct").notNull(),
    answer: text("answer").notNull(),
    reason: text("reason").notNull(),
    trace: jsonb("trace").$type<string[][]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique().on(t.roomCode, t.round, t.team, t.storyIndex),
    index("story_results_room_code_idx").on(t.roomCode),
  ],
);

export const roomMembers = pgTable(
  "room_members",
  {
    id: serial("id").primaryKey(),
    roomCode: text("room_code").notNull().references(() => rooms.code, { onDelete: "cascade" }),
    playerId: text("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
    team: text("team").notNull(),
    seat: integer("seat").notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique().on(t.roomCode, t.playerId),
    index("room_members_room_code_idx").on(t.roomCode),
  ],
);

export const reflections = pgTable(
  "reflections",
  {
    id: serial("id").primaryKey(),
    roomCode: text("room_code").notNull().references(() => rooms.code, { onDelete: "cascade" }),
    playerId: text("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
    round: integer("round").notNull(),
    team: text("team").notNull(),
    seat: integer("seat").notNull(),
    wentWell: text("went_well").notNull(),
    improvement: text("improvement").notNull(),
    exitAnswer: text("exit_answer").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique().on(t.roomCode, t.round, t.playerId),
    index("reflections_room_code_idx").on(t.roomCode),
  ],
);

export const questions = pgTable("questions", {
  id: integer("id").primaryKey(),
  topic: text("topic").notNull(),
  type: text("type").notNull(),
  prompt: text("prompt").notNull(),
  options: jsonb("options").$type<string[]>().notNull(),
  currentAnswer: text("current_answer").notNull(),
  reasoning: text("reasoning").notNull(),
  complexity: integer("complexity"),
  bloomLevel: text("bloom_level"),
  critical: boolean("critical").notNull().default(false),
});

/** Failed sign-in and teacher-code attempts. One row per bucket, counted inside a fixed window. Holds no secrets. */
export const authAttempts = pgTable("auth_attempts", {
  bucket: text("bucket").primaryKey(),
  failures: integer("failures").notNull(),
  windowStart: timestamp("window_start", { withTimezone: true }).defaultNow().notNull(),
});
