import { prisma } from "@/lib/db";
import { CONSTAT_CATEGORIES } from "@/lib/constat";

// Révision des preuves (2026-11-25). Quand le client rejette des preuves de la dernière
// soumission, le prestataire ne refait pas une soumission complète : il CORRIGE chaque preuve
// rejetée selon les observations du client (raison + motif). Chaque correction porte
// `replacesId` = la preuve rejetée qu'elle remplace ; les preuves validées de la soumission
// restent acquises et ne sont pas renvoyées.
//
// Garde partagée par les deux routes d'envoi (mission entière et jalon) : la cible doit être
// une preuve REJETÉE du même périmètre, déposée par ce prestataire, et pas déjà corrigée par
// une correction encore en lice (une correction non appréciée se retire avant d'en déposer
// une autre ; une correction elle-même rejetée se corrige à son tour).

export type ReplacementCheck =
  | { ok: true; category: string }
  | { ok: false; error: "replaced_proof_not_found" | "replaced_proof_not_rejected" | "proof_already_replaced"; status: 404 | 409 };

export async function checkReplacement(opts: {
  missionId: string;
  jalonId: string | null;
  providerId: string;
  replacesId: string;
}): Promise<ReplacementCheck> {
  const target = await prisma.missionAttachment.findUnique({ where: { id: opts.replacesId } });
  if (
    !target ||
    target.missionId !== opts.missionId ||
    target.jalonId !== opts.jalonId ||
    target.uploaderId !== opts.providerId ||
    (CONSTAT_CATEGORIES as readonly string[]).includes(target.category ?? "")
  ) {
    return { ok: false, error: "replaced_proof_not_found", status: 404 };
  }
  if (target.appreciation !== "rejetee") {
    return { ok: false, error: "replaced_proof_not_rejected", status: 409 };
  }
  // Une correction déjà déposée et non rejetée (en attente ou validée) remplace déjà cette
  // preuve : en accepter une seconde créerait deux réponses concurrentes au même rejet.
  const existing = await prisma.missionAttachment.findFirst({
    // OR explicite : un NOT SQL écarterait aussi les corrections encore en attente (NULL).
    where: { replacesId: opts.replacesId, OR: [{ appreciation: null }, { appreciation: { not: "rejetee" } }] },
    select: { id: true },
  });
  if (existing) {
    return { ok: false, error: "proof_already_replaced", status: 409 };
  }
  return { ok: true, category: target.category ?? "document" };
}

/** Lit `replacesId` d'un formulaire d'envoi de preuve (champ facultatif). */
export function readReplacesId(formData: FormData): string | null {
  const raw = formData.get("replacesId");
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}
