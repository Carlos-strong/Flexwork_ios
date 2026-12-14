/**
 * PARCOURS COMPLET « publication → candidature → validation à 100 % » (2026-12-02).
 *
 * Rejoue, par les VRAIES routes et dans l'ordre exact des écrans, le parcours d'une mission à prix
 * fixe sans jalon (le cas de /missions/[id]/deliverable) :
 *
 *   publication → candidature → acceptation (engagement) → contrat → signature prestataire puis
 *   client → séquestre → preuve + soumission PARTIELLE (60 %) → appréciation + point d'étape 60 % →
 *   nouvelle preuve + soumission À 100 % → appréciation + point d'étape 100 % (clôture auto) →
 *   confirmation PSP.
 *
 * Deux variantes : compte de versement VÉRIFIÉ (nominal) et compte EN VÉRIFICATION à 100 %
 * (versement bloqué, puis débloqué).
 *
 * À chaque étape, l'état est relu par les API que lisent les pages (fiche mission, statut de
 * versement, tableau de bord prestataire, suivi des candidatures) et les incohérences sont
 * relevées avec `expect.soft` : le test va jusqu'au bout et liste TOUT ce qui ne tient pas.
 */

import { describe, expect, it, beforeAll, afterAll, vi } from "vitest";

const mockAuth = vi.fn();
vi.mock("@/auth", () => ({ auth: () => mockAuth() }));

import { POST as missionPost } from "@/app/api/missions/route";
import { GET as missionGet } from "@/app/api/missions/[id]/route";
import { POST as proposalPost, GET as proposalsGet } from "@/app/api/missions/[id]/proposals/route";
import { POST as acceptPost } from "@/app/api/missions/[id]/proposals/[proposalId]/accept/route";
import { POST as contractPost } from "@/app/api/missions/[id]/contract/route";
import { POST as certPost } from "@/app/api/signature/certificate/route";
import { POST as signPost } from "@/app/api/signature/sign/route";
import { POST as escrowHoldPost } from "@/app/api/missions/[id]/escrow/hold/route";
import { POST as deliverablePost } from "@/app/api/missions/[id]/deliverable/route";
import { POST as submitPost } from "@/app/api/missions/[id]/deliverable/submit/route";
import { POST as declarePost } from "@/app/api/missions/[id]/declare-progress/route";
import { POST as appreciationsPost } from "@/app/api/missions/[id]/deliverable/appreciations/route";
import { POST as checkpointPost } from "@/app/api/missions/[id]/checkpoint/route";
import { POST as observePost } from "@/app/api/missions/[id]/observe-progress/route";
import { GET as payoutStatusGet } from "@/app/api/missions/[id]/payout-status/route";
import { GET as providerSummaryGet } from "@/app/api/dashboard/provider-summary/route";
import { GET as myProposalsGet } from "@/app/api/dashboard/my-proposals/route";
import { prisma } from "@/lib/db";
import { escrowBalance } from "@/lib/escrow";
import { checkEscrowInvariants } from "@/lib/escrow-invariants";
import { operateVirtualPsp } from "@/lib/psp-virtual";
import { runTacitAcceptanceForContract } from "@/lib/tacit-acceptance";
import { releaseAwaitingPayouts } from "@/lib/payout-release";
import { isContractFullySigned } from "@/lib/mission-status";
import { givePayoutAccount } from "@/test/payout-fixture";

const RUN = Date.now();
const PASSPHRASE = "passphrase-parcours-100";
const LONG = 120_000;
const PRIX = 45_000;
const ids = { client: "", provider: "", provider2: "", clientCert: "", providerCert: "", provider2Cert: "" };
const missionIds: string[] = [];

// ── Constats ──────────────────────────────────────────────────────────────────────────────────
type Finding = { parcours: string; etape: string; constat: string; attendu: string; obtenu: string };
const findings: Finding[] = [];
const trace: Record<string, unknown>[] = [];

/** Vérification NON bloquante : une incohérence est relevée, le parcours continue. */
function check(parcours: string, etape: string, constat: string, ok: boolean, attendu: unknown, obtenu: unknown) {
  if (!ok) findings.push({ parcours, etape, constat, attendu: JSON.stringify(attendu), obtenu: JSON.stringify(obtenu) });
  expect.soft(ok, `[${parcours}] ${etape} — ${constat} (attendu ${JSON.stringify(attendu)}, obtenu ${JSON.stringify(obtenu)})`).toBe(true);
}

// ── Outils ────────────────────────────────────────────────────────────────────────────────────
const authAs = (userId: string) =>
  mockAuth.mockResolvedValue({ user: { id: userId, email: `${userId}@flexwork.test`, name: "Testeur" } });
const postReq = (body: unknown) =>
  new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const getReq = () => new Request("http://localhost/api");
const at = (id: string) => ({ params: Promise.resolve({ id }) });

function proofForm(note: string): Request {
  const fd = new FormData();
  fd.append("category", "photo");
  fd.append("note", note);
  fd.append("file", new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])], "preuve.jpg", { type: "image/jpeg" }));
  return new Request("http://localhost/api", { method: "POST", body: fd });
}

async function ok(res: Response, label: string, codes = [200, 201]) {
  if (!codes.includes(res.status)) throw new Error(`${label} → HTTP ${res.status} : ${await res.clone().text()}`);
  return res;
}

async function pspConfirmsPending(contractId: string): Promise<string[]> {
  const ops = await prisma.pspEscrowOperation.findMany({ where: { contractId, status: "pending" }, orderBy: { instructionSentAt: "asc" } });
  for (const op of ops) {
    const action = op.instructionType === "hold" ? "authorize" : op.instructionType === "refund" ? "refund" : "release";
    expect(await operateVirtualPsp(action as never, op.pspReference!)).toMatchObject({ ok: true });
  }
  return ops.map((o) => o.instructionType);
}

/** Ce que les pages affichent, relu par leurs API. */
async function pages(missionId: string, providerId: string) {
  authAs(providerId);
  const mission = await (await missionGet(getReq(), at(missionId))).json();
  const payout = await payoutStatusGet(getReq(), at(missionId));
  const blockers = payout.ok ? ((await payout.json()).blockers as { code: string; until?: string | null; detail: string }[]) : null;
  const summary = await (await providerSummaryGet()).json();
  const all = [...(summary.inProgress ?? []), ...(summary.completed ?? [])] as {
    id: string;
    payout?: { step: string | null; autoReleaseAt: string | null };
  }[];
  const dash = all.find((m) => m.id === missionId) ?? null;
  const props = await (await myProposalsGet()).json();
  const card = ((props.items ?? []) as { mission: { id: string; status?: string; payoutBlockers?: { code: string }[] } }[]).find(
    (c) => c.mission.id === missionId
  );
  const db = await prisma.mission.findUniqueOrThrow({
    where: { id: missionId },
    select: { status: true, declaredProgress: true, observedProgress: true, submittedAt: true, completeSubmittedAt: true, clientValidatedAt: true },
  });
  return { mission, blockers, dash, card, db };
}

function snap(parcours: string, etape: string, p: Awaited<ReturnType<typeof pages>>, extra: Record<string, unknown> = {}) {
  trace.push({
    parcours,
    etape,
    statut: p.db.status,
    "déclaré/constaté": `${p.db.declaredProgress}/${p.db.observedProgress}`,
    "soumis 100%": p.db.completeSubmittedAt ? "oui" : "non",
    "validé client": p.db.clientValidatedAt ? "oui" : "non",
    "étape versement (dashboard)": p.dash?.payout?.step ?? "—",
    "blocages (page livrables)": p.blockers?.map((b) => b.code).join(",") || "—",
    ...extra,
  });
}

// ── Préparation ───────────────────────────────────────────────────────────────────────────────
beforeAll(async () => {
  process.env.NEXT_PUBLIC_APP_ENV = "development";
  delete process.env.ESCROW_STUB_AUTOCONFIRM;
  const mk = (key: string, extra: Record<string, unknown>) =>
    prisma.user.create({
      data: {
        email: `p100-${key}-${RUN}@flexwork.test`,
        tel: `+229${String(RUN).slice(-8)}${key.length}`,
        status: "active",
        country: "BJ",
        firstname: "Parcours",
        lastname: key,
        kycStatus: "verifie", telVerified: true,
        role: "client",
        ...extra,
      },
    });
  ids.client = (await mk("client", {})).id;
  ids.provider = (await mk("prestataire", { role: "expert_digital" })).id;
  ids.provider2 = (await mk("prestataire-b", { role: "expert_digital" })).id;
  await givePayoutAccount(ids.provider);
  await givePayoutAccount(ids.provider2);
  await prisma.featureFlag.upsert({
    where: { key_zone: { key: "psp_montage_valide", zone: "BJ" } },
    update: { enabled: true },
    create: { key: "psp_montage_valide", zone: "BJ", enabled: true },
  });
  for (const [who, key] of [
    [ids.client, "clientCert"],
    [ids.provider, "providerCert"],
    [ids.provider2, "provider2Cert"],
  ] as const) {
    authAs(who);
    const res = await ok(await certPost(postReq({ commonName: `Parcours ${key}`, email: `${key}-${RUN}@flexwork.test`, passphrase: PASSPHRASE })), key, [201]);
    ids[key] = (await res.json()).data.id;
  }
}, LONG);

afterAll(async () => {
  if (trace.length) {
    console.log("\n══ PARCOURS publication → 100 % — état vu par les pages, étape par étape ══");
    console.table(trace);
  }
  console.log(`\n══ INCOHÉRENCES RELEVÉES : ${findings.length} ══`);
  if (findings.length) console.table(findings);

  const users = [ids.client, ids.provider, ids.provider2].filter(Boolean);
  const contractIds = (await prisma.prestationContract.findMany({ where: { missionId: { in: missionIds } }, select: { id: true } })).map((c) => c.id);
  await prisma.pspEventLog.deleteMany({ where: { contractId: { in: contractIds } } });
  await prisma.contractAuditEntry.deleteMany({ where: { contractId: { in: contractIds } } });
  await prisma.contractSignature.deleteMany({ where: { contractId: { in: contractIds } } });
  await prisma.missionNotification.deleteMany({ where: { missionId: { in: missionIds } } });
  await prisma.notification.deleteMany({ where: { userId: { in: users } } });
  const engagements = (await prisma.mission.findMany({ where: { parentMissionId: { in: missionIds } }, select: { id: true } })).map((m) => m.id);
  await prisma.mission.deleteMany({ where: { id: { in: [...engagements, ...missionIds] } } });
  await prisma.digitalCertificate.deleteMany({ where: { userId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
}, LONG);

// ── Le parcours ───────────────────────────────────────────────────────────────────────────────
async function parcours(P: string, providerId: string, providerCert: string, opts: { accountPendingAt100: boolean }) {
  // 1. Publication
  authAs(ids.client);
  const pub = await ok(
    await missionPost(
      postReq({
        titre: `Parcours 100 ${P} ${RUN}`,
        description: "Climatisation : pose et mise en service de deux splits, parcours complet de test.",
        domaine: "developpement",
        mode: "distance",
        currency: "XOF",
        delaiJours: 5,
        professionalType: "EXPERT_DIGITAL",
        level: "Senior",
        budgetType: "FIXED",
        budget: PRIX,
        status: "publiee",
      })
    ),
    "publication"
  );
  const annonceId = (await pub.json()).id as string;
  missionIds.push(annonceId);
  const annonce = await prisma.mission.findUniqueOrThrow({ where: { id: annonceId } });
  check(P, "publication", "l'annonce est publiée", annonce.status === "publiee", "publiee", annonce.status);

  // 2. Candidature
  authAs(providerId);
  const prop = await ok(await proposalPost(postReq({ montant: PRIX, message: "Je peux intervenir cette semaine." }), at(annonceId)), "candidature");
  const proposalId = (await prop.json()).id as string;
  const mine = await (await myProposalsGet()).json();
  check(P, "candidature", "la candidature apparaît dans « Suivi de mes candidatures »",
    (mine.items ?? []).some((c: { mission: { id: string } }) => c.mission.id === annonceId), true, false);

  // 3. Acceptation → engagement
  authAs(ids.client);
  const list = await proposalsGet(getReq(), at(annonceId));
  check(P, "acceptation", "le client lit les candidatures de son annonce", list.ok, 200, list.status);
  const acc = await ok(await acceptPost(postReq({}), { params: Promise.resolve({ id: annonceId, proposalId }) }), "acceptation");
  const engagementId = (await acc.json()).engagementId as string;
  check(P, "acceptation", "un engagement distinct est créé", !!engagementId && engagementId !== annonceId, "id ≠ annonce", engagementId);
  const parent = await prisma.mission.findUniqueOrThrow({ where: { id: annonceId } });
  // Seule place pourvue : l'annonce est fermée aussitôt (2026-12-14, src/lib/annonce-close.ts).
  check(P, "acceptation", "l'annonce est fermée, sa seule place étant pourvue", parent.status === "annonce_close", "annonce_close", parent.status);

  // 4. Contrat + signatures (prestataire d'abord)
  let contract = await prisma.prestationContract.findUnique({ where: { missionId: engagementId } });
  check(P, "contrat", "le contrat est généré automatiquement à l'acceptation (prix fixe sans jalon)", !!contract, "contrat", null);
  if (!contract) {
    authAs(ids.client);
    await ok(await contractPost(postReq({}), at(engagementId)), "génération contrat");
    contract = await prisma.prestationContract.findUniqueOrThrow({ where: { missionId: engagementId } });
  }
  const contractId = contract.id;
  check(P, "contrat", "montant du contrat = montant de la candidature", Math.abs(((contract.termsSnapshot as { prix?: number })?.prix ?? PRIX) - PRIX) < 1, PRIX, (contract.termsSnapshot as { prix?: number })?.prix);
  authAs(ids.client);
  const tooEarly = await signPost(postReq({ contractId, certificateId: ids.clientCert, passphrase: PASSPHRASE }));
  check(P, "signature", "le client ne peut pas signer avant le prestataire", tooEarly.status >= 400, "refus", tooEarly.status);
  authAs(providerId);
  await ok(await signPost(postReq({ contractId, certificateId: providerCert, passphrase: PASSPHRASE })), "signature prestataire");
  authAs(ids.client);
  await ok(await signPost(postReq({ contractId, certificateId: ids.clientCert, passphrase: PASSPHRASE })), "signature client");
  let p = await pages(engagementId, providerId);
  snap(P, "contrat signé", p);
  check(P, "signature", "statut « contrat signé » reconnu par la fiche mission (bouton pilotage)", isContractFullySigned(p.db.status), "contrat signé", p.db.status);

  // 5. Séquestre
  if ((await prisma.pspEscrowOperation.count({ where: { contractId, instructionType: "hold" } })) === 0) {
    authAs(ids.client);
    await ok(await escrowHoldPost(postReq({}), at(engagementId)), "financement");
  }
  await pspConfirmsPending(contractId);
  p = await pages(engagementId, providerId);
  snap(P, "fonds séquestrés", p);
  check(P, "séquestre", "mission « fonds sous séquestre »", p.db.status === "fonds_sous_sequestre", "fonds_sous_sequestre", p.db.status);
  check(P, "séquestre", "aucun blocage de versement affiché avant toute livraison", (p.blockers ?? []).length === 0, [], p.blockers?.map((b) => b.code));

  // 6. Soumission PARTIELLE (60 %)
  authAs(providerId);
  await ok(await deliverablePost(proofForm("Pose des unités intérieures"), at(engagementId)), "preuve 1");
  await ok(await declarePost(postReq({ progress: 60 }), at(engagementId)), "déclaration 60 %");
  await ok(await submitPost(postReq({}), at(engagementId)), "soumission 60 %");
  p = await pages(engagementId, providerId);
  snap(P, "soumis à 60 %", p);
  check(P, "soumission 60 %", "pas de délai de libération automatique pour une soumission partielle", !p.db.completeSubmittedAt && !p.dash?.payout?.autoReleaseAt, null, p.dash?.payout?.autoReleaseAt ?? p.db.completeSubmittedAt);

  // 7. Client : appréciation + point d'étape 60 %
  authAs(ids.client);
  const lot1 = await prisma.missionAttachment.findMany({ where: { missionId: engagementId, appreciation: null }, select: { id: true } });
  await ok(await appreciationsPost(postReq({ decisions: lot1.map((a) => ({ attachmentId: a.id, action: "validee" })) }), at(engagementId)), "appréciation lot 1");
  await ok(await checkpointPost(postReq({ progress: 60 }), at(engagementId)), "point d'étape 60 %");
  p = await pages(engagementId, providerId);
  snap(P, "constaté 60 %", p);
  check(P, "point d'étape 60 %", "rien n'est versé en financement unique sous 100 %", (await escrowBalance(contractId)).released === 0, 0, (await escrowBalance(contractId)).released);

  // 8. Soumission À 100 %
  authAs(providerId);
  const up2 = await deliverablePost(proofForm("Mise en service et essais"), at(engagementId));
  check(P, "soumission 100 %", "le prestataire peut ajouter une preuve après un point d'étape partiel", up2.ok, 200, up2.status);
  const decl = await declarePost(postReq({ progress: 100 }), at(engagementId));
  check(P, "soumission 100 %", "le prestataire peut déclarer 100 %", decl.ok, 200, decl.status);
  const sub2 = await submitPost(postReq({}), at(engagementId));
  check(P, "soumission 100 %", "le prestataire peut resoumettre à 100 %", sub2.ok, 200, sub2.status);
  p = await pages(engagementId, providerId);
  snap(P, "soumis à 100 %", p, { "libération auto": p.dash?.payout?.autoReleaseAt ?? "—" });
  check(P, "soumission 100 %", "le délai de libération automatique démarre", !!p.db.completeSubmittedAt, "date", p.db.completeSubmittedAt);
  check(P, "soumission 100 %", "le tableau de bord annonce la libération automatique", !!p.dash?.payout?.autoReleaseAt, "date", p.dash?.payout?.autoReleaseAt ?? null);

  if (opts.accountPendingAt100) await prisma.payoutAccount.update({ where: { userId: providerId }, data: { status: "en_attente" } });

  // 9. Client : appréciation + point d'étape 100 % (« Enregistrer et terminer la mission »)
  authAs(ids.client);
  const lot2 = await prisma.missionAttachment.findMany({ where: { missionId: engagementId, appreciation: null }, select: { id: true } });
  await ok(await appreciationsPost(postReq({ decisions: lot2.map((a) => ({ attachmentId: a.id, action: "validee" })) }), at(engagementId)), "appréciation lot 2");
  const cp = await ok(await checkpointPost(postReq({ progress: 100 }), at(engagementId)), "point d'étape 100 %");
  const cpBody = await cp.json();
  p = await pages(engagementId, providerId);
  const balance = await escrowBalance(contractId);
  const pendingRelease = await prisma.pspEscrowOperation.count({ where: { contractId, instructionType: "release", status: "pending" } });
  snap(P, "validé à 100 %", p, { "validation finale": cpBody.finalValidation?.httpStatus, "release en vol": pendingRelease });
  check(P, "validation 100 %", "la validation du client est tracée (clientValidatedAt)", !!p.db.clientValidatedAt, "date", p.db.clientValidatedAt);
  // Le statut reste « livrable soumis » jusqu'à la confirmation du versement : les pages lisent
  // `clientValidatedAt` pour ne plus rien demander au client (bouton Valider, bandeau de
  // libération automatique) et afficher « Validée — versement en cours ».
  check(P, "validation 100 %", "la fiche mission expose la validation du client (plus de décision attendue)", !!p.mission.clientValidatedAt, "date", p.mission.clientValidatedAt ?? null);
  const notif = await prisma.notification.findFirst({
    where: { userId: providerId, message: { contains: "Point d'étape confirmé à 100%" } },
    orderBy: { createdAt: "desc" },
    select: { message: true },
  });
  const annonceVersement = !!notif?.message.includes("versement du solde est déclenché");
  check(P, "validation 100 %", "la notification du prestataire dit vrai sur le versement",
    opts.accountPendingAt100 ? !annonceVersement && !!notif?.message.includes("compte de versement") : annonceVersement,
    opts.accountPendingAt100 ? "versement en attente du compte" : "versement déclenché", notif?.message ?? null);

  if (!opts.accountPendingAt100) {
    check(P, "validation 100 %", "le versement est transmis au PSP dans la foulée", pendingRelease === 1, 1, pendingRelease);
    const attente = p.blockers?.find((b) => b.code === "psp_attente");
    check(P, "validation 100 %", "la page livrables annonce le versement sous 72 h", !!attente?.until, "échéance", attente?.until ?? null);
    check(P, "validation 100 %", "le tableau de bord montre « versement en cours »", p.dash?.payout?.step === "en_cours", "en_cours", p.dash?.payout?.step ?? null);
    check(P, "validation 100 %", "plus de libération automatique annoncée une fois validé", !p.dash?.payout?.autoReleaseAt, null, p.dash?.payout?.autoReleaseAt ?? null);
  } else {
    check(P, "validation 100 % (compte en vérification)", "aucun versement ne part vers un compte non vérifié", pendingRelease === 0 && balance.released === 0, 0, pendingRelease);
    const codes = p.blockers?.map((b) => b.code) ?? [];
    check(P, "validation 100 % (compte en vérification)", "la page livrables affiche le blocage « compte en vérification »", codes.includes("compte_en_attente"), "compte_en_attente", codes);
    const acct = p.blockers?.find((b) => b.code === "compte_en_attente");
    check(P, "validation 100 % (compte en vérification)", "le blocage précise que les 72 h ne démarrent qu'une fois levé", !!acct?.detail.includes("72 h"), "mention 72 h", acct?.detail ?? null);
    check(P, "validation 100 % (compte en vérification)", "pas de libération automatique annoncée (le client a déjà validé)", !p.dash?.payout?.autoReleaseAt, null, p.dash?.payout?.autoReleaseAt ?? null);
    check(P, "validation 100 % (compte en vérification)", "le suivi des candidatures montre le même blocage", (p.card?.mission.payoutBlockers ?? []).some((b) => b.code === "compte_en_attente"), "compte_en_attente", p.card?.mission.payoutBlockers?.map((b) => b.code));

    // Le balayage de libération ne doit rien faire de plus (ni doublon, ni erreur).
    const sweep = await runTacitAcceptanceForContract(contractId);
    check(P, "balayage (compte en vérification)", "le balayage ne retraite pas une mission déjà validée", sweep.examined === 0, 0, sweep);

    // Le compte est vérifié : le versement part.
    await prisma.payoutAccount.update({ where: { userId: providerId }, data: { status: "verifie" } });
    await releaseAwaitingPayouts(providerId);
    const after = await prisma.pspEscrowOperation.count({ where: { contractId, instructionType: "release", status: "pending" } });
    check(P, "compte vérifié", "le versement part dès la vérification du compte", after === 1, 1, after);
    p = await pages(engagementId, providerId);
    snap(P, "compte vérifié", p);
    const attente = p.blockers?.find((b) => b.code === "psp_attente");
    check(P, "compte vérifié", "le délai de 72 h démarre à la transmission", !!attente?.until, "échéance", attente?.until ?? null);
  }

  // 10. Confirmation PSP
  await pspConfirmsPending(contractId);
  p = await pages(engagementId, providerId);
  const final = await escrowBalance(contractId);
  snap(P, "versement confirmé", p, { versé: final.released, détenu: final.held });
  check(P, "versement confirmé", "règles d'or du séquestre respectées", (await checkEscrowInvariants(contractId)).length === 0, [], await checkEscrowInvariants(contractId));
  check(P, "versement confirmé", "le prestataire a reçu le prix intégral", Math.abs(final.released - PRIX) < 1, PRIX, final.released);
  check(P, "versement confirmé", "la mission est clôturée", ["cloturee", "validee"].includes(p.db.status), "cloturee", p.db.status);
  check(P, "versement confirmé", "plus aucun blocage affiché sur la page livrables", (p.blockers ?? []).length === 0, [], p.blockers?.map((b) => b.code));
  // Clôturée et payée : la mission quitte le tableau de bord pour les Archives (mission-archive.ts).
  check(P, "versement confirmé", "la mission payée quitte le tableau de bord (Archives) ou y figure « versement effectué »",
    p.dash === null || p.dash.payout?.step === "effectue", "archivée ou effectue", p.dash?.payout?.step ?? null);
  const parentEnd = await prisma.mission.findUniqueOrThrow({ where: { id: annonceId } });
  check(P, "versement confirmé", "l'annonce parente n'est pas affectée par la clôture de l'engagement", ["publiee", "annonce_close"].includes(parentEnd.status), "publiee", parentEnd.status);
}

describe("Parcours publication → candidature → validation à 100 %", () => {
  it("A — compte de versement vérifié : versement transmis puis confirmé", async () => {
    await parcours("A", ids.provider, ids.providerCert, { accountPendingAt100: false });
  }, LONG);

  it("B — compte de versement en vérification à 100 % : versement bloqué, puis débloqué", async () => {
    await parcours("B", ids.provider2, ids.provider2Cert, { accountPendingAt100: true });
  }, LONG);

  it("C — 100 % constatés pour 75 % déclarés : le délai de libération automatique démarre", async () => {
    const P = "C";
    authAs(ids.client);
    const pub = await ok(await missionPost(postReq({
      titre: `Parcours 100 ${P} ${RUN}`, description: "Constat supérieur à la déclaration du prestataire.", domaine: "developpement",
      mode: "distance", currency: "XOF", delaiJours: 5, professionalType: "EXPERT_DIGITAL", level: "Senior",
      budgetType: "FIXED", budget: PRIX, status: "publiee",
    })), "publication");
    const annonceId = (await pub.json()).id as string;
    missionIds.push(annonceId);
    authAs(ids.provider);
    const proposalId = (await (await ok(await proposalPost(postReq({ montant: PRIX }), at(annonceId)), "candidature")).json()).id as string;
    authAs(ids.client);
    const engagementId = (await (await ok(await acceptPost(postReq({}), { params: Promise.resolve({ id: annonceId, proposalId }) }), "acceptation")).json()).engagementId as string;
    const contractId = (await prisma.prestationContract.findUniqueOrThrow({ where: { missionId: engagementId } })).id;
    authAs(ids.provider);
    await ok(await signPost(postReq({ contractId, certificateId: ids.providerCert, passphrase: PASSPHRASE })), "signature prestataire");
    authAs(ids.client);
    await ok(await signPost(postReq({ contractId, certificateId: ids.clientCert, passphrase: PASSPHRASE })), "signature client");
    if ((await prisma.pspEscrowOperation.count({ where: { contractId, instructionType: "hold" } })) === 0) await ok(await escrowHoldPost(postReq({}), at(engagementId)), "financement");
    await pspConfirmsPending(contractId);
    authAs(ids.provider);
    await ok(await deliverablePost(proofForm("Travaux"), at(engagementId)), "preuve");
    await ok(await declarePost(postReq({ progress: 75 }), at(engagementId)), "déclaration 75 %");
    await ok(await submitPost(postReq({}), at(engagementId)), "soumission 75 %");
    authAs(ids.client);
    await ok(await observePost(postReq({ progress: 100 }), at(engagementId)), "constat 100 %");
    const m = await prisma.mission.findUniqueOrThrow({ where: { id: engagementId }, select: { completeSubmittedAt: true } });
    check(P, "constat 100 %", "le délai de libération automatique démarre au constat de 100 %", !!m.completeSubmittedAt, "date", m.completeSubmittedAt);
  }, LONG);
});
