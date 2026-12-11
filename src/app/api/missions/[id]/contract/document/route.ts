import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { requireContractByMission } from "@/lib/resource-guard";
import type { ContractSnapshot } from "@/lib/contract-clauses";
import { buildContractDocument, type ContractSignatureInput } from "@/lib/contract-model";
import { renderContractHtml } from "@/lib/contract-html";
import { renderContractPdf } from "@/lib/contract-pdf";
import { personFullName } from "@/lib/person-name";

export const dynamic = "force-dynamic";

// Export documentaire du contrat de prestation — réservé aux deux parties (404 pour un tiers).
// Deux formats, un seul modèle (2026-11-30, modèle « Contrat de prestation de services »,
// référence CMWWAZ72) : ?format=html (document autonome imprimable, par défaut) et
// ?format=pdf. Contenu : buildContractSections, la même source que l'écran ; mise en forme :
// src/lib/contract-model.ts, partagée avec l'écran elle aussi.

// Statut affiché sous le nom du signataire. Clés = UserRole réels du schéma.
const SIGNER_ROLE_LABEL: Record<string, string> = {
  artisan: "Artisan indépendant",
  manoeuvre: "Manœuvre indépendant",
  expert_btp_autres: "Entreprise",
  expert_digital: "Travailleur indépendant",
};

type SigRow = {
  id: string;
  signedAt: Date;
  signedDataHash: string;
  certificate: { userId: string; keyFingerprint: string; id: string };
};

// QR de la signature — même payload que src/components/signature-qrcode.tsx (vérifiable via
// /api/signature/verify). Null tant que la partie n'a pas signé.
function qrPayload(contractId: string, row: SigRow | undefined, role: "CLIENT" | "PRESTATAIRE", signer: string): string | null {
  if (!row) return null;
  return JSON.stringify({
    v: 1,
    cid: contractId,
    sid: row.id,
    role,
    signer,
    ts: row.signedAt.toISOString(),
    fingerprint: row.certificate.keyFingerprint,
    hash: row.signedDataHash,
    method: "RSA-SHA256",
    verify: "/api/signature/verify",
  });
}

const QR_OPTS = { width: 240, margin: 1, color: { dark: "#17211E", light: "#FFFFFF" }, errorCorrectionLevel: "M" as const };

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  const userId = (session.user as { id: string }).id;
  const { id: missionId } = await params;

  // F-02 étendu : seules les deux parties peuvent télécharger/voir le document du contrat.
  const guard = await requireContractByMission(missionId, userId);
  if (!guard.ok) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const contract = await prisma.prestationContract.findUnique({
    where: { id: guard.contract.id },
    include: {
      mission: { select: { status: true } },
      // Les parties du CONTRAT (et non la candidature retenue) : une mission issue d'une
      // annonce porte sa candidature sur l'annonce parente.
      client: { select: { id: true, firstname: true, lastname: true } },
      provider: { select: { id: true, firstname: true, lastname: true, role: true } },
      signatures: { include: { certificate: { select: { userId: true, keyFingerprint: true, id: true } } } },
    },
  });
  if (!contract) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const snapshot = contract.termsSnapshot as ContractSnapshot;
  const provider = contract.provider;
  const clientName = personFullName(contract.client) || "Client";
  const providerName = personFullName(provider) || "Prestataire";

  const sigClient = contract.signatures.find((s) => s.certificate.userId === contract.clientId);
  const sigProvider = contract.signatures.find((s) => s.certificate.userId === contract.providerId);
  const toInput = (row: SigRow | undefined): ContractSignatureInput =>
    row ? { signedAt: row.signedAt, fingerprint: row.certificate.keyFingerprint, certId: row.certificate.id } : null;

  const model = buildContractDocument({
    contractId: contract.id,
    snapshot,
    clientName,
    providerName,
    clientRoleLabel: "Client",
    providerRoleLabel: SIGNER_ROLE_LABEL[provider.role] ?? "Travailleur indépendant",
    signatures: { client: toInput(sigClient), provider: toInput(sigProvider) },
    cancelled: contract.mission.status === "annulee",
  });

  const payloads = {
    client: qrPayload(contract.id, sigClient, "CLIENT", model.signatures[0].name),
    provider: qrPayload(contract.id, sigProvider, "PRESTATAIRE", model.signatures[1].name),
  };
  const format = new URL(req.url).searchParams.get("format");
  const filename = `contrat-${model.reference}`;

  if (format === "pdf") {
    // QR dessinés en vectoriel par le moteur PDF : plus de PNG intermédiaire (voir
    // src/lib/contract-pdf.ts::drawQr — l'aller-retour PNG faisait échouer l'export en 500).
    const bytes = await renderContractPdf(model, payloads);
    // Buffer.from : le Uint8Array de pdf-lib n'est pas accepté tel quel comme BodyInit.
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${filename}.pdf"`,
        // Document nominatif (parties, montants, signatures) : jamais mis en cache partagé.
        "Cache-Control": "private, no-store",
      },
    });
  }

  const dataUrl = (p: string | null) => (p ? QRCode.toDataURL(p, QR_OPTS) : Promise.resolve(null));
  const [qrClient, qrProvider] = await Promise.all([dataUrl(payloads.client), dataUrl(payloads.provider)]);
  const html = renderContractHtml(model, { client: qrClient, provider: qrProvider });
  return new NextResponse(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Disposition": `inline; filename="${filename}.html"`,
      "Cache-Control": "private, no-store",
    },
  });
}
