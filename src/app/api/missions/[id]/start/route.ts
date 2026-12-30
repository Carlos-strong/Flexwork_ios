import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { confirmMissionStart, markMissionStarted, startConfig } from "@/lib/mission-start";
import { isStartSecured, tacitStartAt } from "@/lib/mission-start-rules";
import { dateAlreadyChanged } from "@/lib/non-start";
import { canReportNonStart, hasNonStartClause } from "@/lib/non-start-rules";
import { partyFile } from "@/lib/start-alerts";

// Démarrage de la mission (2026-12-29, src/lib/mission-start.ts), réservé aux deux parties du
// contrat. GET : l'état, pour le bandeau. POST : le geste de l'appelant selon son rôle — le
// prestataire déclare qu'il a démarré, le client le confirme.
async function loadParty(params: Promise<{ id: string }>) {
  const session = await auth();
  if (!session?.user) return { ok: false as const, error: NextResponse.json({ error: "unauthenticated" }, { status: 401 }) };
  const userId = (session.user as typeof session.user & { id: string }).id;
  const { id } = await params;
  const mission = await prisma.mission.findUnique({
    where: { id },
    select: {
      id: true, status: true, observedProgress: true, parentMissionId: true, startDueAt: true, startedAt: true, startConfirmedAt: true,
      contract: { select: { id: true, termsSnapshot: true, clientId: true, providerId: true, jalons: { select: { status: true, observedProgress: true } } } },
    },
  });
  const c = mission?.contract;
  if (!mission || !c || (c.clientId !== userId && c.providerId !== userId)) {
    return { ok: false as const, error: NextResponse.json({ error: "not_found" }, { status: 404 }) };
  }
  return { ok: true as const, mission, userId, role: c.clientId === userId ? ("client" as const) : ("provider" as const) };
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const p = await loadParty(params);
  if (!p.ok) return p.error;
  const cfg = startConfig();
  const m = p.mission;
  const secured = isStartSecured(m, cfg);
  // Signalement en cours, ou celui qui a mis fin au contrat (src/lib/non-start.ts).
  const report = await prisma.mediation.findFirst({
    where: { contractId: m.contract!.id, kind: "non_demarrage", outcome: { in: ["en_cours", "non_demarrage_constate"] } },
    orderBy: { createdAt: "desc" },
  });
  const clientFile = report ? partyFile(report.clientElements, report.id, 0) : null;
  return NextResponse.json({
    role: p.role,
    status: m.status,
    startDueAt: m.startDueAt,
    startedAt: m.startedAt,
    startConfirmedAt: m.startConfirmedAt,
    tacitAt: m.startedAt ? tacitStartAt(m.startedAt, cfg) : null,
    secured,
    canReport: p.role === "client" && canReportNonStart(m, secured),
    report: report && {
      open: report.outcome === "en_cours",
      responseDueAt: report.responseDueAt,
      response: report.providerResponse,
      proposedStartAt: report.proposedStartAt,
      dateDeclined: !!report.dateDeclinedAt,
      canProposeDate: !(await dateAlreadyChanged(m.contract!.id)),
      clause: hasNonStartClause(m.contract!.termsSnapshot),
      clientFile,
      providerFile: partyFile(report.providerElements, report.id, clientFile?.pieces.length ?? 0),
      decisionReason: report.decisionReason,
      resolutionProposed: !!report.proposedResolution,
      // Remplacer le prestataire se fait sur les candidatures de l'annonce.
      annonceId: p.role === "client" ? m.parentMissionId : null,
    },
  });
}

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const p = await loadParty(params);
  if (!p.ok) return p.error;
  if (p.role === "provider") {
    if (p.mission.startedAt || p.mission.status !== "fonds_sous_sequestre") {
      return NextResponse.json({ error: "not_startable", message: "Le démarrage ne peut être déclaré qu'une fois les fonds sous séquestre, et une seule fois." }, { status: 409 });
    }
    await markMissionStarted(p.mission.id);
    // Relu : markMissionStarted ne rejette pas, un échec ne doit pas passer pour un succès.
    const after = await prisma.mission.findUnique({ where: { id: p.mission.id }, select: { startedAt: true } });
    if (!after?.startedAt) return NextResponse.json({ error: "start_failed", message: "Le démarrage n'a pas pu être enregistré. Réessayez." }, { status: 500 });
    return NextResponse.json({ ok: true });
  }
  if (!(await confirmMissionStart(p.mission.id, p.userId))) {
    return NextResponse.json({ error: "not_confirmable", message: "Il n'y a pas de démarrage à confirmer sur cette mission." }, { status: 409 });
  }
  return NextResponse.json({ ok: true });
}
