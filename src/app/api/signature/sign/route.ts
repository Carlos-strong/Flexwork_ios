import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { kycBlockFor } from "@/lib/kyc-policy";
import { InvalidPassphraseError, SignatureService } from "@/lib/signature";
import { requireContractParty } from "@/lib/resource-guard";
import {
  counterSignatureDueFrom,
  DEADLINE_EXPIRED_MESSAGE,
  enforceDeadlineNow,
  deadlineConfig,
  fundingDueForClient,
} from "@/lib/engagement-deadlines";
import { notifyMissionParties } from "@/lib/mission-notify";
import { personFullName } from "@/lib/person-name";

export const dynamic = "force-dynamic";

// POST /api/signature/sign — Signe un contrat avec le certificat de l'utilisateur
export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  const userId = (session.user as typeof session.user & { id: string }).id;

  try {
    const body = await req.json();
    const { contractId, certificateId, passphrase } = body;

    if (!contractId || !certificateId || !passphrase) {
      return NextResponse.json(
        { error: "contractId, certificateId et passphrase sont requis" },
        { status: 400 }
      );
    }

    // F-02 étendu : seules les deux parties au contrat peuvent le signer. Un tiers reçoit
    // 404 (indistinguable d'un contrat inexistant) au lieu d'un 403 (qui révélerait son
    // existence).
    const guard = await requireContractParty(contractId, userId);
    if (!guard.ok) {
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }
    // Signer engage, et la contre-signature du client déclenche le séquestre : identité
    // vérifiée exigée des deux parties (src/lib/kyc-policy.ts).
    const kycBlock = await kycBlockFor(userId, "signer");
    if (kycBlock) {
      return NextResponse.json(kycBlock, { status: 403 });
    }

    // Ordre de signature (modèle mission) imposé côté serveur : le PRESTATAIRE signe en
    // premier (il accepte l'offre), le CLIENT contre-signe en dernier (il scelle l'accord).
    // Avant ce correctif, la séquence n'était qu'un indice visuel côté UI — un appel API
    // direct pouvait signer dans n'importe quel ordre.
    const order = await prisma.prestationContract.findUnique({
      where: { id: contractId },
      select: { clientId: true, providerId: true, clientSignedAt: true, providerSignedAt: true, missionId: true, mission: { select: { status: true } } },
    });
    if (!order) {
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }
    // Échéance de signature ou de contre-signature dépassée (2026-11-27) : la signature est
    // refusée et la sélection annulée tout de suite, sans attendre le passage planifié
    // (src/lib/engagement-deadlines.ts).
    const expiredKind = await enforceDeadlineNow(order.missionId);
    if (expiredKind) {
      return NextResponse.json(
        { error: "signature_deadline_expired", kind: expiredKind, message: DEADLINE_EXPIRED_MESSAGE[expiredKind] },
        { status: 409 }
      );
    }
    // Engagement annulé (désistement ou retrait, 2026-11-11, src/lib/engagement-withdrawal.ts) :
    // son contrat ne peut plus être signé.
    if (order.mission.status === "annulee") {
      return NextResponse.json(
        { error: "engagement_annule", message: "Cet engagement a été annulé (désistement) : le contrat ne peut plus être signé." },
        { status: 409 }
      );
    }
    const signerIsClient = userId === order.clientId;
    if (signerIsClient) {
      if (order.clientSignedAt) {
        return NextResponse.json(
          { error: "already_signed", message: "Vous avez déjà signé ce contrat." },
          { status: 409 }
        );
      }
      if (order.providerSignedAt) {
        // Le prestataire a signé (1/2) : l'échéance de contre-signature est contrôlée plus haut.
      } else {
        return NextResponse.json(
          { error: "provider_must_sign_first", message: "Le prestataire doit signer le contrat en premier." },
          { status: 409 }
        );
      }
    } else {
      if (order.providerSignedAt) {
        return NextResponse.json(
          { error: "already_signed", message: "Vous avez déjà signé ce contrat." },
          { status: 409 }
        );
      }
      if (order.clientSignedAt) {
        return NextResponse.json(
          { error: "signature_order_invalid", message: "Ordre de signature invalide — le prestataire doit signer en premier." },
          { status: 409 }
        );
      }
    }

    // Vérifier que le certificat appartient bien à l'utilisateur
    const cert = await prisma.digitalCertificate.findUnique({
      where: { id: certificateId },
      select: { userId: true },
    });
    if (!cert) {
      return NextResponse.json({ error: "Certificat introuvable" }, { status: 404 });
    }
    if (cert.userId !== userId) {
      return NextResponse.json({ error: "Ce certificat ne vous appartient pas" }, { status: 403 });
    }

    const result = await SignatureService.signContract({
      contractId,
      certificateId,
      passphrase,
      signerIp: req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip") || undefined,
      signerUserAgent: req.headers.get("user-agent") || undefined,
    });

    // Après signature : mettre à jour le statut de la mission si les deux parties ont signé,
    // puis notifier l'autre partie (⚠️ 7 du modèle — étapes de signature).
    const signedContract = await prisma.prestationContract.findUnique({
      where: { id: contractId },
      select: {
        missionId: true,
        mission: { select: { titre: true } },
        clientId: true,
        providerId: true,
        clientSignedAt: true,
        providerSignedAt: true,
        client: { select: { firstname: true, lastname: true } },
        provider: { select: { firstname: true, lastname: true } },
      },
    });

    const bothSigned = !!signedContract?.clientSignedAt && !!signedContract?.providerSignedAt;
    // Échéances (2026-11-27) : la signature du prestataire ouvre le délai de contre-signature,
    // la double signature ouvre le délai de financement. Posées une fois, jamais recalculées.
    if (bothSigned) {
      await prisma.mission.update({
        where: { id: signedContract!.missionId },
        // Délai réduit pour un client au palier 3 du compteur d'abandons (fundingDueForClient).
        data: { status: "contrat_signe", fundingDueAt: await fundingDueForClient(signedContract!.clientId) },
      });
    } else if (signedContract?.providerSignedAt && !signedContract.clientSignedAt) {
      await prisma.mission.update({
        where: { id: signedContract.missionId },
        data: { counterSignatureDueAt: counterSignatureDueFrom() },
      });
    }


    if (bothSigned && signedContract) {
      // Financement (2026-11-25) : la contre-signature NE déclenche PLUS le séquestre. Elle le
      // faisait automatiquement (« workflow étape 5 ») : le HOLD partait sans que le client ait
      // vu la page de dépôt ni consenti au débit, et la PSP virtuelle le confirmait aussitôt —
      // « fonds sous séquestre » sans paiement visible. Le client est désormais redirigé vers la
      // page séquestre (contract/page.tsx, handleCloseSigning), seule à instruire le HOLD après
      // son accord explicite. Une seule phrase pour les deux parties (asymétrie = litige).
      const escrowLine =
        "Prochaine étape : le client dépose les fonds sous séquestre depuis la page de financement de la mission. Le prestataire démarre une fois les fonds sécurisés.";

      // 2/2 — la mission est engagée : les DEUX parties sont prévenues (avant 2026-09-09,
      // seul le prestataire l'était ; le client ne recevait un signal que si le séquestre
      // automatique aboutissait juste après).
      const engagedMessage = `Mission engagée — contrat signé par les deux parties pour « ${signedContract.mission.titre} »`;
      const engagedEmail = {
        subject: "Mission engagée — contrat signé",
        text: `Les deux parties ont signé le contrat pour la mission « ${signedContract.mission.titre} ». La mission est engagée. ${escrowLine}`,
        html: `<p>Les deux parties ont signé le contrat pour la mission <strong>${signedContract.mission.titre}</strong>.</p><p>La mission est engagée. ${escrowLine}</p>`,
      };
      await notifyMissionParties({
        missionId: signedContract.missionId,
        type: "contract_locked",
        counterpart: {
          userId: signedContract.providerId,
          message: `${engagedMessage} — ${escrowLine}`,
          email: engagedEmail,
        },
        actor: {
          userId: signedContract.clientId,
          message: `${engagedMessage} — ${escrowLine}`,
          email: engagedEmail,
        },
      });
    } else if (signedContract?.providerSignedAt && !signerIsClient) {
      // 1/2 — le prestataire vient de signer : le client doit contre-signer avant l'échéance
      // (src/lib/engagement-deadlines.ts), sinon la sélection est annulée et l'abandon enregistré.
      const h = deadlineConfig().counterSignatureHours;
      const who = personFullName(signedContract.provider) || "L'utilisateur";
      const titre = signedContract.mission.titre;
      await notifyMissionParties({
        missionId: signedContract.missionId,
        type: "provider_signed",
        counterpart: {
          userId: signedContract.clientId,
          message: `${who} a signé le contrat — contre-signez sous ${h} h pour « ${titre} »`,
          email: {
            subject: `Contre-signature requise sous ${h} h`,
            text: `${who} a signé le contrat pour la mission « ${titre} ». Vous disposez de ${h} heures pour contre-signer. Passé ce délai, la sélection est annulée et un abandon est enregistré sur votre compte.`,
            html: `<p>${who} a signé le contrat pour la mission <strong>${titre}</strong>.</p><p>Vous disposez de <strong>${h} heures</strong> pour contre-signer. Passé ce délai, la sélection est annulée et un abandon est enregistré sur votre compte.</p>`,
          },
        },
        actor: {
          userId,
          message: `Votre signature a été enregistrée pour « ${titre} » — le client doit contre-signer sous ${h} h.`,
          email: {
            subject: `Signature enregistrée — ${titre}`,
            text: `Votre signature du contrat pour la mission « ${titre} » a bien été enregistrée. Le client dispose de ${h} heures pour contre-signer ; sans contre-signature, la sélection est annulée sans aucune pénalité pour vous et vous êtes libéré.`,
          },
        },
      });
    }

    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    if (error instanceof InvalidPassphraseError) {
      return NextResponse.json({ error: error.message, code: "invalid_passphrase" }, { status: 400 });
    }
    console.error("Error signing contract:", error);
    const message = error instanceof Error ? error.message : "Erreur lors de la signature";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
