import { NextResponse } from "next/server";
import type { EscrowInstructionType, Prisma } from "@prisma/client";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { personFullName } from "@/lib/person-name";

// GET /api/dashboard/client-payments/history (2026-11-29) — historique des paiements du client.
//
// Chaque mouvement du séquestre qui le concerne, du plus récent au plus ancien : ses dépôts, les
// versements aux prestataires (retenue de garantie comprise), ses remboursements, les gels et
// dégels liés à un litige. Missions ARCHIVÉES comprises — l'historique est complet, contrairement
// à la liste des contrats en cours — et commandes d'offres (Gigs), payées par le même séquestre.
//
// Source : PspEscrowOperation, la seule écriture de l'argent (rien n'est recalculé ni résumé).
// Pagination par curseur (`?cursor=<id>`), filtre facultatif `?kind=depot|versement|remboursement|gel`.

const PAGE = 30;

const KINDS: Record<string, EscrowInstructionType[]> = {
  depot: ["hold"],
  versement: ["release", "retention_release"],
  remboursement: ["refund"],
  gel: ["freeze", "unfreeze"],
};

export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  const userId = (session.user as typeof session.user & { id: string }).id;

  const url = new URL(req.url);
  const cursor = url.searchParams.get("cursor");
  const kind = url.searchParams.get("kind");
  const types = kind ? KINDS[kind] : undefined;
  if (kind && !types) return NextResponse.json({ error: "invalid_kind" }, { status: 400 });

  const where: Prisma.PspEscrowOperationWhereInput = {
    OR: [{ contract: { clientId: userId } }, { order: { clientId: userId } }],
    ...(types ? { instructionType: { in: types } } : {}),
  };

  const person = { select: { id: true, firstname: true, lastname: true } } as const;
  const rows = await prisma.pspEscrowOperation.findMany({
    where,
    orderBy: [{ instructionSentAt: "desc" }, { id: "desc" }],
    take: PAGE + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: {
      id: true,
      instructionType: true,
      status: true,
      amount: true,
      currency: true,
      pspReference: true,
      instructionSentAt: true,
      pspConfirmedAt: true,
      jalon: { select: { titre: true, ordre: true } },
      contract: {
        select: {
          missionId: true,
          provider: person,
          mission: { select: { titre: true, status: true, parentMission: { select: { titre: true } } } },
        },
      },
      order: { select: { id: true, provider: person, gig: { select: { titre: true } } } },
    },
  });

  const hasMore = rows.length > PAGE;
  const page = rows.slice(0, PAGE);
  const items = page.map((o) => {
    const provider = o.contract?.provider ?? o.order?.provider ?? null;
    return {
      id: o.id,
      type: o.instructionType,
      status: o.status,
      amount: o.amount,
      currency: o.currency,
      reference: o.pspReference,
      // Date du dénouement quand il est connu, sinon de l'instruction.
      date: (o.pspConfirmedAt ?? o.instructionSentAt).toISOString(),
      sentAt: o.instructionSentAt.toISOString(),
      subject: o.contract
        ? {
            kind: "mission" as const,
            href: `/missions/${o.contract.missionId}`,
            titre: o.contract.mission.parentMission?.titre ?? o.contract.mission.titre,
            archived: o.contract.mission.status === "cloturee",
          }
        : o.order
          ? { kind: "offre" as const, href: `/client/offres`, titre: o.order.gig.titre, archived: false }
          : null,
      jalon: o.jalon ? `Jalon ${o.jalon.ordre} — ${o.jalon.titre}` : null,
      provider: provider ? { id: provider.id, name: personFullName(provider) || "Prestataire" } : null,
    };
  });

  return NextResponse.json({ items, nextCursor: hasMore ? page[page.length - 1].id : null });
}
