import { NextResponse } from "next/server";
import { clientIp } from "@/server/auth/rateLimit";
import { currentPlayer, saveProgress, signIn, signOut, signUp, type PlayerProgress } from "@/server/auth/players";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const player = await currentPlayer();
    return NextResponse.json({ player });
  } catch {
    return NextResponse.json({ error: "Score book is down." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const name = String(body.name ?? "");
    const password = String(body.password ?? "");
    const result = body.mode === "create"
      ? await signUp(name, password, body.progress as PlayerProgress, body.role === "teacher" ? "teacher" : "student", String(body.teacherCode ?? ""), clientIp(request.headers))
      : await signIn(name, password);
    if ("error" in result && result.error) {
      const limited = "limited" in result && result.limited;
      return NextResponse.json({ error: result.error }, { status: limited ? 429 : 400 });
    }
    return NextResponse.json({ player: result });
  } catch {
    return NextResponse.json({ error: "Score book is down." }, { status: 503 });
  }
}

export async function PUT(request: Request) {
  try {
    const body = await request.json();
    const progress = await saveProgress(body as PlayerProgress, body.reset === true);
    if (!progress) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    return NextResponse.json({ ok: true, progress });
  } catch {
    return NextResponse.json({ error: "Score book is down." }, { status: 503 });
  }
}

export async function DELETE() {
  try {
    await signOut();
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Score book is down." }, { status: 503 });
  }
}
