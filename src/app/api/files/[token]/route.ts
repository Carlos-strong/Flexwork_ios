import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { readStoredFile, verifyPrivateFileToken } from "@/lib/storage";
import { parsePieceTokenId, readMediationElements } from "@/lib/mediation-opening";
import { verifiedThirdPartyMayRead } from "@/lib/mission-spec";

// Sert les fichiers privés (documents de déclaration Phase 3) via URL signée à durée
// limitée, après vérification des droits d'accès (propriétaire de la déclaration,
// participant à une mission en cours avec ce prestataire, ou admin).
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  const decoded = verifyPrivateFileToken(token);
  if (!decoded) {
    return NextResponse.json({ error: "invalid_or_expired_token" }, { status: 403 });
  }

  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  const requesterId = (session.user as typeof session.user & { id: string }).id;
  const requester = await prisma.user.findUnique({ where: { id: requesterId } });

  if (decoded.kind === "declaration_document") {
    const doc = await prisma.declarationDocument.findUnique({
      where: { id: decoded.id },
      include: { declaration: { include: { profile: true } } },
    });
    if (!doc) return NextResponse.json({ error: "not_found" }, { status: 404 });

    // Consultable par le propriétaire, par tout utilisateur authentifié (déclaration
    // publique par nature, modele-skillafrica-v3-Flexwork.md §5) et par les admins.
    const isOwner = doc.declaration.profile.userId === requesterId;
    if (!isOwner && !requester) {
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    }

    const buffer = await readStoredFile(doc.filePath);
    return new NextResponse(new Uint8Array(buffer), {
      headers: { "Content-Type": "application/octet-stream" },
    });
  }

  // Pièces jointes de mission (cahier des charges, livrable...) — même route/URL signée que
  // les documents de déclaration, restreinte au client et au(x) prestataire(s) liés à la
  // mission (candidature envoyée ou acceptée), pas "tout utilisateur authentifié".
  if (decoded.kind === "mission_attachment") {
    const attachment = await prisma.missionAttachment.findUnique({
      where: { id: decoded.id },
      include: {
        mission: {
          include: {
            proposals: { where: { providerId: requesterId }, select: { id: true } },
            contract: { select: { validationMode: true, siteManagerId: true } },
          },
        },
      },
    });
    if (!attachment) return NextResponse.json({ error: "not_found" }, { status: 404 });

    // Le responsable de chantier désigné (mode OPR, 2026-10-01) doit voir les preuves qu'il
    // vérifie — et seulement celles des missions qui lui sont confiées.
    const contrat = attachment.mission.contract;
    const isSiteManager = !!contrat && contrat.validationMode === "opr" && contrat.siteManagerId === requesterId;
    const isParticipant =
      attachment.mission.clientId === requesterId || attachment.mission.proposals.length > 0 || isSiteManager;
    // Cahier des charges (2026-12-16) : lisible aussi par un compte à l'identité vérifiée tant
    // que l'annonce est publiée — et SEULEMENT les pièces marquées isSpec, jamais un livrable.
    const isVerifiedSpecReader =
      attachment.isSpec && verifiedThirdPartyMayRead(attachment.mission.status, requester?.kycStatus);
    if (!isParticipant && !isVerifiedSpecReader) {
      // 404 (pas 403) : un tiers ne doit pas savoir que la pièce jointe existe.
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }

    const buffer = await readStoredFile(attachment.filePath);
    // Content-Type réel + affichage inline (2026-09-03) : sans ça, le client ne pouvait pas
    // RELIRE une preuve dans la modale de validation (image/vidéo/PDF) — "application/
    // octet-stream" forçait un téléchargement à l'aveugle même pour une simple photo. Même
    // logique que message_file ci-dessous (mimeType absent → repli attachment, comportement
    // historique inchangé pour les pièces jointes créées avant ce champ).
    const inlineType = attachment.mimeType?.startsWith("image/") || attachment.mimeType?.startsWith("video/") || attachment.mimeType === "application/pdf";
    const nom = attachment.fileName ?? attachment.filePath.split("/").pop() ?? "fichier";
    const disposition = `${inlineType ? "inline" : "attachment"}; filename="${encodeURIComponent(nom)}"`;
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": attachment.mimeType ?? "application/octet-stream",
        "Content-Disposition": disposition,
      },
    });
  }

  // Pièce jointe d'un BROUILLON de mission — la mission n'existe pas encore, il n'y a donc
  // ni client ni prestataire à comparer : seul celui qui a déposé le fichier peut le relire.
  // C'est aussi la règle la plus stricte possible, et elle cesse de s'appliquer d'elle-même
  // à la création, où la ligne devient un MissionAttachment traité juste au-dessus.
  if (decoded.kind === "mission_draft_attachment") {
    const draft = await prisma.missionDraftAttachment.findUnique({ where: { id: decoded.id } });
    // 404 et non 403 pour un tiers : il ne doit pas apprendre que ce fichier existe.
    if (!draft || draft.uploaderId !== requesterId) {
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }

    const buffer = await readStoredFile(draft.filePath);
    const inline = draft.mimeType.startsWith("image/") || draft.mimeType === "application/pdf";
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": draft.mimeType,
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${encodeURIComponent(draft.fileName)}"`,
      },
    });
  }

  // Fichier joint à un message de chat — restreint au client et au(x) prestataire(s)
  // liés à la mission, comme les pièces jointes de mission.
  if (decoded.kind === "message_file") {
    const message = await prisma.message.findUnique({
      where: { id: decoded.id },
      include: { mission: { include: { proposals: { where: { providerId: requesterId }, select: { id: true } } } } },
    });
    if (!message || !message.filePath) return NextResponse.json({ error: "not_found" }, { status: 404 });

    const isParticipant = message.mission.clientId === requesterId || message.mission.proposals.length > 0;
    if (!isParticipant) {
      // 404 (pas 403) : un tiers ne doit pas savoir que le fichier existe.
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }

    const buffer = await readStoredFile(message.filePath);
    const inline = message.mimeType?.startsWith("image/");
    const disposition = inline
      ? `inline; filename="${encodeURIComponent(message.fileName ?? "fichier")}"`
      : `attachment; filename="${encodeURIComponent(message.fileName ?? "fichier")}"`;

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": message.mimeType ?? "application/octet-stream",
        "Content-Disposition": disposition,
      },
    });
  }

  // Pièce d'un dossier de litige (2026-11-27). Plus stricte que les pièces de mission : seuls
  // les deux signataires du contrat et les admins médiation/superviseur — un candidat écarté
  // n'a rien à lire dans un différend entre le client et le prestataire retenu.
  if (decoded.kind === "mediation_piece") {
    const ref = parsePieceTokenId(decoded.id);
    const mediation = ref
      ? await prisma.mediation.findUnique({
          where: { id: ref.mediationId },
          include: { contract: { select: { clientId: true, providerId: true } } },
        })
      : null;
    if (!ref || !mediation) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const isParty = mediation.contract.clientId === requesterId || mediation.contract.providerId === requesterId;
    const isMediator = requester?.adminRole === "mediation" || requester?.adminRole === "superviseur";
    if (!isParty && !isMediator) return NextResponse.json({ error: "not_found" }, { status: 404 });

    // Même ordre que GET /api/missions/[id]/mediation : pièces du client, puis du prestataire.
    const all = [
      ...(readMediationElements(mediation.clientElements)?.pieces ?? []),
      ...(readMediationElements(mediation.providerElements)?.pieces ?? []),
    ];
    const piece = all[ref.index];
    if (!piece) return NextResponse.json({ error: "not_found" }, { status: 404 });

    const buffer = await readStoredFile(piece.path);
    const inline = piece.mimeType.startsWith("image/") || piece.mimeType.startsWith("video/") || piece.mimeType === "application/pdf";
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": piece.mimeType || "application/octet-stream",
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${encodeURIComponent(piece.name)}"`,
      },
    });
  }

  return NextResponse.json({ error: "unknown_kind" }, { status: 400 });
}
