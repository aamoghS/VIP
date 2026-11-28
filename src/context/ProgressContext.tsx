"use client";

import React, { createContext, useContext, useState, useEffect, useRef, ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { TopicStat } from "@/lib/practice/targeting";
import type { Role } from "@/server/db/schema";

type UnlockedItem = {
  id: string;
  name: string;
  icon: string;
};

export type TopicStats = Record<string, TopicStat>;

export type Explanation = {
  topic: string;
  text: string;
};

type ProgressContextType = {
  xp: number;
  addXp: (amount: number) => void;
  unlockedItems: UnlockedItem[];
  sprintStage: number;
  advanceSprint: () => void;
  questionsSolved: number;
  incrementQuestionsSolved: () => void;
  teamMissionsCompleted: number;
  incrementTeamMissions: () => void;
  topicStats: TopicStats;
  recordAnswer: (topic: string, correct: boolean) => void;
  explanations: Explanation[];
  saveExplanation: (topic: string, text: string) => void;
  resetProgress: () => void;
  playerName: string | null;
  playerRole: Role | null;
  authReady: boolean;
  signIn: (name: string, password: string) => Promise<string | null>;
  signUp: (name: string, password: string, role?: Role, teacherCode?: string) => Promise<string | null>;
  signOut: () => Promise<void>;
  currentLevel: number;
  xpPerLevel: number;
  xpToNext: number;
  levelProgress: number;
};

type AuthPlayer = { name: string; role: Role; progress: SavedProgress };

const STORAGE_KEY = "vip_progress";
// The room code build/page.tsx remembers between visits.
export const SPRINT_ROOM_KEY = "sprint-room";

type SavedProgress = {
  xp: number;
  unlockedItems: UnlockedItem[];
  sprintStage: number;
  questionsSolved: number;
  teamMissionsCompleted: number;
  topicStats: TopicStats;
  explanations: Explanation[];
  generation?: number;
};

const defaultProgress = (): SavedProgress => ({
  xp: 0,
  unlockedItems: [],
  sprintStage: 1,
  questionsSolved: 0,
  teamMissionsCompleted: 0,
  topicStats: {},
  explanations: [],
});

// XP requirements increase with level (exponential curve)
function getXpForLevel(level: number): number {
  // Formula: 500 * (1.2 ^ (level - 1))
  // Level 1: 500, Level 2: 600, Level 3: 720, Level 4: 864, etc.
  return Math.round(500 * Math.pow(1.2, level - 1));
}

function getLevelFromXp(xp: number): number {
  if (!Number.isFinite(xp) || xp <= 0) return 1;
  let level = 1;
  let cumulativeXp = 0;
  while (level < 100) {
    const xpForLevel = getXpForLevel(level);
    if (xp < cumulativeXp + xpForLevel) break;
    cumulativeXp += xpForLevel;
    level++;
  }
  return level;
}

function xpAtStartOfLevel(level: number): number {
  let sum = 0;
  for (let i = 1; i < level; i++) sum += getXpForLevel(i);
  return sum;
}

function getXpProgressForLevel(xp: number, level: number): number {
  if (!Number.isFinite(xp) || xp <= 0) return 0;
  const span = getXpForLevel(level);
  if (span <= 0) return 0;
  const into = xp - xpAtStartOfLevel(level);
  return Math.min(100, Math.max(0, Math.round((into / span) * 100)));
}

function getXpToNext(xp: number, level: number): number {
  if (!Number.isFinite(xp) || xp < 0) return getXpForLevel(1);
  const into = Math.max(0, xp - xpAtStartOfLevel(level));
  return Math.max(0, getXpForLevel(level) - into);
}

function readProgress(): SavedProgress | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SavedProgress) : null;
  } catch {
    return null;
  }
}

function writeProgress(data: SavedProgress) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {}
}

const ProgressContext = createContext<ProgressContextType | undefined>(undefined);

export function ProgressProvider({ children }: { children: ReactNode }) {
  const [xp, setXp] = useState(0);
  const [unlockedItems, setUnlockedItems] = useState<UnlockedItem[]>([]);
  const [sprintStage, setSprintStage] = useState(1);
  const [questionsSolved, setQuestionsSolved] = useState(0);
  const [teamMissionsCompleted, setTeamMissionsCompleted] = useState(0);
  const [topicStats, setTopicStats] = useState<TopicStats>({});
  const [explanations, setExplanations] = useState<Explanation[]>([]);
  const [generation, setGeneration] = useState(0);
  // Bumped when a reset settles so a save held back for it still goes out.
  const [saveNonce, setSaveNonce] = useState(0);
  const [playerName, setPlayerName] = useState<string | null>(null);
  const [playerRole, setPlayerRole] = useState<Role | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // Calculate level and XP progress
  const currentLevel = getLevelFromXp(xp);
  const xpPerLevel = getXpForLevel(currentLevel);
  const xpToNext = getXpToNext(xp, currentLevel);
  const levelProgress = getXpProgressForLevel(xp, currentLevel);

  const applyProgress = (saved: SavedProgress) => {
    if (typeof saved.generation === "number" && Number.isFinite(saved.generation)) setGeneration(saved.generation);
    setXp(Number.isFinite(saved.xp) ? saved.xp : 0);
    setUnlockedItems(saved.unlockedItems || []);
    setSprintStage(saved.sprintStage || 1);
    setQuestionsSolved(saved.questionsSolved || 0);
    setTeamMissionsCompleted(saved.teamMissionsCompleted || 0);
    setTopicStats(saved.topicStats || {});
    setExplanations(saved.explanations || []);
  };

  const queryClient = useQueryClient();

  const playerQuery = useQuery({
    queryKey: ["auth", "player"],
    queryFn: async (): Promise<AuthPlayer | null> => {
      const res = await fetch("/api/auth");
      if (!res.ok) throw new Error("Could not load player");
      const data = await res.json();
      return data.player ?? null;
    },
    retry: false,
    staleTime: Infinity,
  });

  // Apply the server (or localStorage) state once the player query settles.
  useEffect(() => {
    if (playerQuery.isPending) return;
    const player = playerQuery.data;
    if (player) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      applyProgress(player.progress);
      setPlayerName(player.name);
      setPlayerRole(player.role);
    } else {
      applyProgress(readProgress() ?? defaultProgress());
      setPlayerName(null);
      setPlayerRole(null);
    }
    setHydrated(true);
  }, [playerQuery.isPending, playerQuery.data]);

  // The server merges each save into what it already holds and sends the result back, so a tab
  // that fell behind another device catches up. `{ reset: true }` replaces the saved copy and
  // bumps its generation, so a save from before that reset is dropped instead of merged back.
  // Bumped on sign-out, so a save queued for the account that left is dropped instead of sent.
  const account = useRef(0);
  // The last snapshot handed to a save. Local edits clear it immediately: this effect records the
  // new one only after paint, and a reply can land in that gap and still match the old snapshot.
  const latestSnapshot = useRef("");
  // Resets still waiting on the server. A normal save waits too: it would merge this tab's
  // defaults (or a stale copy) back onto the row before the new generation is known.
  const pendingResets = useRef(0);
  const edited = () => {
    latestSnapshot.current = "";
  };
  const saveMutation = useMutation({
    // One save at a time, so a reset cannot be overtaken by a save sent before it.
    scope: { id: "progress" },
    mutationFn: async ({ body, epoch }: { body: SavedProgress | { reset: true }; epoch: number }): Promise<SavedProgress | null> => {
      if (epoch !== account.current) return null;
      const res = await fetch("/api/auth", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error("Could not save progress");
      return (await res.json()).progress;
    },
  });
  const saveProgress = saveMutation.mutate;

  useEffect(() => {
    if (!hydrated) return;
    const snapshot = { xp, unlockedItems, sprintStage, questionsSolved, teamMissionsCompleted, topicStats, explanations };
    if (!playerName) {
      writeProgress(snapshot);
      return;
    }
    if (pendingResets.current > 0) return;
    // Only a reply that differs from what was sent has something new from another device. A reply to
    // a snapshot that local state has since moved past is skipped: the newer save brings the merge back.
    const sent = JSON.stringify({ ...snapshot, generation });
    const epoch = account.current;
    latestSnapshot.current = sent;
    const timer = setTimeout(() => {
      saveProgress({ body: { ...snapshot, generation }, epoch }, {
        onSuccess: (saved) => {
          if (!saved || epoch !== account.current || latestSnapshot.current !== sent) return;
          if (JSON.stringify(saved) !== sent) applyProgress(saved);
        },
      });
    }, 400);
    return () => clearTimeout(timer);
  }, [xp, unlockedItems, sprintStage, questionsSolved, teamMissionsCompleted, topicStats, explanations, generation, saveNonce, hydrated, playerName, saveProgress]);

  const addXp = (amount: number) => {
    edited();
    setXp(prev => prev + amount);
  };

  const advanceSprint = () => {
    edited();
    setSprintStage(prev => Math.min(prev + 1, 3));
  };

  const incrementQuestionsSolved = () => {
    edited();
    setQuestionsSolved(prev => prev + 1);
  };

  const incrementTeamMissions = () => {
    edited();
    setTeamMissionsCompleted(prev => prev + 1);
  };

  const recordAnswer = (topic: string, correct: boolean) => {
    edited();
    setTopicStats(prev => {
      const existing = prev[topic] ?? { attempted: 0, correct: 0 };
      return {
        ...prev,
        [topic]: {
          attempted: existing.attempted + 1,
          correct: existing.correct + (correct ? 1 : 0),
        },
      };
    });
  };

  const saveExplanation = (topic: string, text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    edited();
    setExplanations((prev) => {
      const rest = prev.filter((item) => item.topic !== topic);
      return [...rest, { topic, text: trimmed }];
    });
  };

  const resetProgress = () => {
    // Clear before the state update so a save already in flight cannot write the pre-reset snapshot back.
    edited();
    if (playerName) pendingResets.current += 1;
    applyProgress(defaultProgress());
    if (!playerName) return;
    const epoch = account.current;
    const settled = (saved: SavedProgress | null) => {
      if (epoch !== account.current) return;
      pendingResets.current = Math.max(0, pendingResets.current - 1);
      if (saved && typeof saved.generation === "number" && Number.isFinite(saved.generation)) {
        const next = saved.generation;
        setGeneration((current) => Math.max(current, next));
      }
      if (pendingResets.current === 0) setSaveNonce((n) => n + 1);
    };
    saveProgress({ body: { reset: true }, epoch }, { onSuccess: settled, onError: () => settled(null) });
  };

  const authMutation = useMutation({
    mutationFn: async (body: Record<string, unknown>): Promise<{ error?: string; player?: AuthPlayer }> => {
      try {
        const res = await fetch("/api/auth", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        const data = await res.json();
        return res.ok ? { player: data.player } : { error: data.error };
      } catch {
        // Network failure or a non-JSON (HTML 500) reply: the caller shows its fallback message.
        return {};
      }
    },
  });

  // Forget what the previous account saw: cached tRPC data (rooms) and the remembered sprint room.
  // Keeps the auth query (set by the caller) and practice questions (public, and swapping one mid-answer is jarring).
  const clearAccountData = () => {
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "auth" && q.queryKey[0] !== "question" });
    try {
      localStorage.removeItem(SPRINT_ROOM_KEY);
    } catch {}
  };

  const submitAuth = async (body: Record<string, unknown>, fallback: string) => {
    const result = await authMutation.mutateAsync(body);
    if (!result.player) return result.error || fallback;
    clearAccountData();
    queryClient.setQueryData(["auth", "player"], result.player);
    await queryClient.invalidateQueries({ queryKey: ["auth", "player"] });
    return null;
  };

  const signIn = (name: string, password: string) =>
    submitAuth({ mode: "login", name, password }, "Could not sign in.");

  const signUp = (name: string, password: string, role: Role = "student", teacherCode = "") =>
    submitAuth(
      { mode: "create", name, password, role, teacherCode, progress: { xp, unlockedItems, sprintStage, questionsSolved, teamMissionsCompleted, topicStats, explanations } },
      "Could not create that player.",
    );

  const signOutMutation = useMutation({
    mutationFn: async () => {
      await fetch("/api/auth", { method: "DELETE" });
    },
  });

  const signOut = async () => {
    // Saves queued or in flight belong to the account that is leaving: drop them and ignore their replies.
    account.current++;
    pendingResets.current = 0;
    await signOutMutation.mutateAsync();
    const fresh = defaultProgress();
    writeProgress(fresh);
    clearAccountData();
    queryClient.setQueryData(["auth", "player"], null);
    applyProgress(fresh);
    setPlayerName(null);
    setPlayerRole(null);
  };

  return (
    <ProgressContext.Provider value={{
      xp, addXp, unlockedItems, sprintStage, advanceSprint,
      questionsSolved, incrementQuestionsSolved, teamMissionsCompleted, incrementTeamMissions,
      topicStats, recordAnswer, explanations, saveExplanation, resetProgress,
      playerName, playerRole, authReady: hydrated, signIn, signUp, signOut,
      currentLevel, xpPerLevel, xpToNext, levelProgress,
    }}>
      {children}
    </ProgressContext.Provider>
  );
}

export function useProgress() {
  const context = useContext(ProgressContext);
  if (context === undefined) throw new Error("useProgress must be used within a ProgressProvider");
  return context;
}
