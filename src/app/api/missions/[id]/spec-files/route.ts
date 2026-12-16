import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { specFilesFor } from "@/lib/mission-spec";

// Pièces du cahier des charges d'une mission (2026-12-16) — règles dans src/lib/mission-spec.ts.
// Ouverte aux visiteurs : ils n'en reçoivent que le nombre. 404 quand la mission ne leur est
// pas lisible (même réponse qu'une mission inexistante).
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id ?? null;
  const { id } = await params;
  const view = await specFilesFor(id, userId);
  if (!view) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json(view, { headers: { "Cache-Control": "private, no-store" } });
}
