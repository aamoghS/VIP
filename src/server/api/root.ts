import { coachRouter } from "@/server/api/routers/coach";
import { roomRouter } from "@/server/api/routers/room";
import { createTRPCRouter } from "@/server/api/trpc";

export const appRouter = createTRPCRouter({
  coach: coachRouter,
  room: roomRouter,
});

export type AppRouter = typeof appRouter;
