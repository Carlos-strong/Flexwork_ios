/**
 * Régression (2026-09-09) : une demande de révision pose `MissionProposal.revisionRequestedAt`
 * sans changer `status`. Aucune transition terminale ne remettait ce champ à null — une
 * candidature finalement REFUSÉE (parce que le client en a retenu une autre) ou ACCEPTÉE
 * continuait donc d'afficher « Révision demandée » sur les quatre vues de candidature, et
 * invitait le prestataire à resoumettre un devis déjà hors course.
 *
 * Ce test vérifie le nettoyage sur les trois chemins de sortie de négociation, avec de
 * vraies routes et un état réellement lu en base — la règle d'affichage correspondante est
 * couverte à part par proposal-status.test.ts.
 */
import { describe, expect, it, vi, beforeAll, afterAll } from "vitest";

const mockAuth = vi.fn();
vi.mock("@/auth", () => ({ auth: () => mockAuth() }));

import { POST as devisRejectPost } from "@/app/api/missions/[id]/proposals/[proposalId]/devis/reject/route";
import { POST as devisValidatePost } from "@/app/api/missions/[id]/proposals/[proposalId]/devis/validate/route";
import { POST as requestRevisionPost } from "@/app/api/missions/[id]/proposals/[proposalId]/devis/request-revision/route";
import { acceptProposal } from "@/lib/accept-proposal";
import { prisma } from "@/lib/db";

let clientId = "";
let providerAId = "";
let providerBId = "";
const missionIds: string[] = [];

const DEVIS = { lineItems: [], laborCost: 0, totalHT: 100000, tva: 0, totalTTC: 100000, tvaRate: 0, delay: "", notes: "" };

async function createMissionWithTwoProposals(budgetType: "QUOTE" | "FIXED") {
  const mission = await prisma.mission.create({
    data: {
      clientId,
      titre: `Test nettoyage révision (${budgetType})`,
      description: "Fixture de test — supprimée en fin de suite.",
      domaine: "Plomberie",
      budget: 100000,
      delaiJours: 7,
      budgetType,
      status: "publiee",
      maxRevisionRounds: 3,
    },
  });
  missionIds.push(mission.id);

  // Les DEUX candidatures ont une demande de révision en cours au moment de la transition.
  const [a, b] = await Promise.all([
    prisma.missionProposal.create({
      data: { missionId: mission.id, providerId: providerAId, montant: 100000, status: "en_negociation", roundActuel: 1, devisData: DEVIS, revisionRequestedAt: new Date(), revisionRequestMessage: "Merci de détailler la main-d'œuvre." },
    }),
    prisma.missionProposal.create({
      data: { missionId: mission.id, providerId: providerBId, montant: 120000, status: "en_negociation", roundActuel: 1, devisData: DEVIS, revisionRequestedAt: new Date(), revisionRequestMessage: "Trop cher." },
    }),
  ]);
  return { mission, a, b };
}

const RUN = Date.now();

beforeAll(async () => {
  // Utilisateurs PROPRES au test (2026-10-01) : il empruntait « le premier client KYC vérifié »
  // de la base — des comptes réels de la base de travail, sur lesquels il créait des missions.
  const mk = (key: string, role: "client" | "expert_digital" | "expert_btp_autres", n: number) =>
    prisma.user.create({
      data: { email: `e2e-revclean-${key}-${RUN}@flexwork.test`, tel: `+229${RUN}5${n}`, role, kycStatus: "verifie", telVerified: true, status: "active", country: "BJ" },
    });
  const [client, providerA, providerB] = await Promise.all([
    mk("client", "client", 0),
    mk("a", "expert_digital", 1),
    mk("b", "expert_btp_autres", 2),
  ]);
  clientId = client.id;
  providerAId = providerA.id;
  providerBId = providerB.id;
  mockAuth.mockResolvedValue({ user: { id: clientId } });
});

afterAll(async () => {
  // Cascade : propositions, notifications et révisions partent avec la mission.
  await prisma.mission.deleteMany({ where: { id: { in: missionIds } } });
  await prisma.notification.deleteMany({ where: { userId: { in: [clientId, providerAId, providerBId] } } });
  await prisma.user.deleteMany({ where: { id: { in: [clientId, providerAId, providerBId] } } });
});

describe("Sortie de négociation — la demande de révision ne survit pas au statut terminal", () => {
  it("rejet explicite du devis → refusee ET revisionRequestedAt remis à null", async () => {
    const { mission, a } = await createMissionWithTwoProposals("QUOTE");
    // Rejet permis seulement une fois les rounds de révision épuisés (2026-12-19) : devis
    // initial + 3 révisions = version 4. Demande restée en base avant la règle (ligne héritée).
    await prisma.missionProposal.update({ where: { id: a.id }, data: { roundActuel: 4 } });

    const res = await devisRejectPost(
      new Request("http://localhost/x", { method: "POST", body: JSON.stringify({ reason: "Montant hors budget." }) }),
      { params: Promise.resolve({ id: mission.id, proposalId: a.id }) }
    );
    expect(res.status).toBe(200);

    const after = await prisma.missionProposal.findUniqueOrThrow({ where: { id: a.id } });
    expect(after.status).toBe("refusee");
    expect(after.revisionRequestedAt).toBeNull();
    expect(after.revisionRequestMessage).toBeNull();
  });

  it("validation du devis → la retenue ET les écartées sont nettoyées", async () => {
    const { mission, a, b } = await createMissionWithTwoProposals("QUOTE");
    // Le prestataire retenu a livré sa révision ; l'écarté a encore une demande en cours.
    await prisma.missionProposal.update({ where: { id: a.id }, data: { revisionRequestedAt: null, revisionRequestMessage: null, roundActuel: 2 } });

    const res = await devisValidatePost(new Request("http://localhost/x", { method: "POST" }), {
      params: Promise.resolve({ id: mission.id, proposalId: a.id }),
    });
    expect(res.status).toBe(200);

    const retenue = await prisma.missionProposal.findUniqueOrThrow({ where: { id: a.id } });
    expect(retenue.status).toBe("devis_valide");
    expect(retenue.revisionRequestedAt).toBeNull();

    // La seule place est pourvue : l'annonce est fermée aussitôt (2026-12-14,
    // src/lib/annonce-close.ts) et l'autre devis est refusé — et nettoyé : le cas qui
    // produisait le pire affichage était une candidature écartée encore marquée « Révision
    // demandée ».
    const ecartee = await prisma.missionProposal.findUniqueOrThrow({ where: { id: b.id } });
    expect(ecartee.status).toBe("refusee");
    expect(ecartee.revisionRequestedAt).toBeNull();
  });

  it("acceptation d'une candidature (prix fixe) → retenue et écartées nettoyées", async () => {
    const { mission, a, b } = await createMissionWithTwoProposals("FIXED");
    // État réel d'une candidature à prix fixe encore ouverte.
    await prisma.missionProposal.updateMany({ where: { missionId: mission.id }, data: { status: "envoyee" } });
    await prisma.missionProposal.update({ where: { id: a.id }, data: { revisionRequestedAt: null, revisionRequestMessage: null } });

    await acceptProposal(mission.id, a.id);

    const retenue = await prisma.missionProposal.findUniqueOrThrow({ where: { id: a.id } });
    expect(retenue.status).toBe("acceptee");
    expect(retenue.revisionRequestedAt).toBeNull();

    // Refusée et nettoyée dès que la dernière place est pourvue (2026-12-14).
    const ecartee = await prisma.missionProposal.findUniqueOrThrow({ where: { id: b.id } });
    expect(ecartee.status).toBe("refusee");
    expect(ecartee.revisionRequestedAt).toBeNull();
  });
});

// Règles de négociation (2026-12-19), vérifiées sur les vraies routes.
describe("Négociation — révision en attente et rounds de révision", () => {
  it("révision demandée : le client ne peut pas valider le devis en cours (il attend la nouvelle version)", async () => {
    const { mission, a } = await createMissionWithTwoProposals("QUOTE");
    const res = await devisValidatePost(new Request("http://localhost/x", { method: "POST" }), {
      params: Promise.resolve({ id: mission.id, proposalId: a.id }),
    });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("revision_pending");
    expect((await prisma.missionProposal.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("en_negociation");
  });

  it("révision demandée : acceptProposal refuse aussi (prix fixe)", async () => {
    const { mission, a } = await createMissionWithTwoProposals("FIXED");
    await prisma.missionProposal.updateMany({ where: { missionId: mission.id }, data: { status: "envoyee" } });
    const result = await acceptProposal(mission.id, a.id);
    expect(result).toMatchObject({ ok: false, error: "revision_pending" });
  });

  it("négociation engagée, rounds restants : le client ne peut pas écarter ce prestataire", async () => {
    const { mission, a } = await createMissionWithTwoProposals("QUOTE");
    const res = await devisRejectPost(
      new Request("http://localhost/x", { method: "POST", body: JSON.stringify({ reason: "Je préfère un autre." }) }),
      { params: Promise.resolve({ id: mission.id, proposalId: a.id }) }
    );
    expect(res.status).toBe(409);
    expect((await prisma.missionProposal.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("en_negociation");
  });

  it("nouvelle révision seulement après la réponse du prestataire, et jamais au-delà des rounds", async () => {
    const { mission, a } = await createMissionWithTwoProposals("QUOTE");
    const ask = () =>
      requestRevisionPost(new Request("http://localhost/x", { method: "POST", body: JSON.stringify({}) }), {
        params: Promise.resolve({ id: mission.id, proposalId: a.id }),
      });
    // Demande déjà en attente : refusée.
    expect((await ask()).status).toBe(409);
    // Le prestataire a répondu (version 3 = 2 révisions) : une 3ᵉ révision est possible.
    await prisma.missionProposal.update({ where: { id: a.id }, data: { revisionRequestedAt: null, roundActuel: 3 } });
    expect((await ask()).status).toBe(200);
    // Version 4 = 3 révisions : rounds épuisés, plus de demande — le prestataire reste choisissable.
    await prisma.missionProposal.update({ where: { id: a.id }, data: { revisionRequestedAt: null, roundActuel: 4 } });
    expect((await ask()).status).toBe(409);
    const res = await devisValidatePost(new Request("http://localhost/x", { method: "POST" }), {
      params: Promise.resolve({ id: mission.id, proposalId: a.id }),
    });
    expect(res.status).toBe(200);
  });
});
