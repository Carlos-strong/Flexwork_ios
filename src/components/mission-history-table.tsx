"use client";

import { PROFESSIONAL_TYPE_LABELS } from "@/lib/provider-options";

// Modèle partagé "Historique des soumissions" (règle R03) — factorisé le 2026-09-05 depuis
// missions/[id]/deliverable/page.tsx (vue PRESTATAIRE) pour être réutilisé À L'IDENTIQUE côté
// CLIENT (ValidationClientView) : même en-tête de carte (badge domaine + statut + preuves
// total), même montant + conversion EUR + barre bicolore ferme/hachurée + légende, même
// dropdown Version/Type/Preuves/%cumulé/Statut/Action, même bandeau récapitulatif. Les DEUX
// vues restent des composants séparés (permissions différentes : le prestataire soumet, le
// client valide/rejette) — seul CE bloc de présentation partagé, via `canSubmitProofs` (false
// côté client, qui n'a jamais le bouton "Soumettre preuve").
import { useState } from "react";
import Link from "next/link";
import { ArrowRight, BadgeCheck, Check, ExternalLink, Hourglass, Images, PenLine, Upload } from "lucide-react";
import { buildHistoryRows, type HistoryAttachment, type HistoryRow, type Rejection } from "@/lib/history-rows";

export { buildHistoryRows };
export type { HistoryAttachment, HistoryRow, Rejection };
import { MISSION_STATUS_STYLE } from "@/lib/mission-status";
import { parseLatLng } from "@/lib/proof-format";
import { PROOF_KIND_LABEL, ProofStatusBadge, ProofThumb, ProofViewer, proofKind } from "@/components/proofs/ProofViewer";

// Même libellés que missions/[id]/page.tsx (PROFESSIONAL_TYPE_LABEL) — badge domaine de
// l'en-tête carte.
export const PROFESSIONAL_TYPE_LABEL: Record<string, string> = {
  EXPERT_DIGITAL: PROFESSIONAL_TYPE_LABELS.EXPERT_DIGITAL,
  EXPERT_BTP: PROFESSIONAL_TYPE_LABELS.EXPERT_BTP,
  ARTISAN: "Artisan",
  MANOEUVRE: "Manœuvre",
};

// Parité fixe FCFA/EUR (peg officiel BCEAO/BCEAC, invariable) — badge de conversion informatif
// sous le montant XOF de l'en-tête carte.
const XOF_PER_EUR = 655.957;
function xofToEur(amountXof: number): number {
  return Math.round(amountXof / XOF_PER_EUR);
}

// Catégories de preuves — mêmes libellés que le formulaire de soumission (prestataire), utilisé
// ici uniquement pour REGROUPER un lot en lecture seule (ReadOnlyProofCategories), jamais pour
// en ajouter (l'ajout reste une action prestataire, hors de ce module).

// Aperçu LECTURE SEULE d'un lot de preuves historique — ouvert par le bouton "Voir" du dropdown
// "Historique" (vue prestataire, missions/[id]/deliverable). Une CARTE par preuve, même forme
// que ProofCard côté client (icône catégorie, aperçu réel par type, badge de statut, motif de
// rejet) — SANS aucune action Valider/Rejeter (l'appréciation reste une décision du client) ni
// aucun contrôle d'ajout : un lot déjà écoulé (borné par une validation/un rejet, ou remplacé
// par un lot plus récent) ne peut plus être modifié depuis ici.
// Galerie (2026-11-24) : une tuile par preuve (miniature réelle, statut, motif de rejet), ouverte
// dans la visionneuse plein écran (src/components/proofs/ProofViewer.tsx).
export function ReadOnlyProofCategories({
  attachments,
  showStatus = true,
  compact = false,
}: {
  attachments: HistoryAttachment[];
  /** Vignettes plus petites et plus nombreuses par ligne (2026-11-25) — vue « Voir ». */
  compact?: boolean;
  /** false (2026-11-25) : pas de bilan ni de badge d'appréciation — pour les preuves de
   *  CONSTAT du client, qui ne sont jamais appréciées. */
  showStatus?: boolean;
}) {
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const sorted = [...attachments].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  if (sorted.length === 0) {
    return <p className="text-[13px] text-[#9A93A8] text-center py-3">Aucune preuve dans ce lot.</p>;
  }
  const counts = {
    validee: sorted.filter((a) => a.appreciation === "validee").length,
    rejetee: sorted.filter((a) => a.appreciation === "rejetee").length,
    attente: sorted.filter((a) => !a.appreciation).length,
  };
  return (
    <div>
      {/* Bilan du lot */}
      <div className="mb-3 flex flex-wrap items-center gap-1.5 text-[13px]">
        {showStatus && counts.validee > 0 && <span className="rounded-full bg-[#E7F7EF] px-2.5 py-1 font-semibold text-[#047857]">{counts.validee} validée{counts.validee > 1 ? "s" : ""}</span>}
        {showStatus && counts.rejetee > 0 && <span className="rounded-full bg-[#FEECEB] px-2.5 py-1 font-semibold text-[#991B1B]">{counts.rejetee} rejetée{counts.rejetee > 1 ? "s" : ""}</span>}
        {showStatus && counts.attente > 0 && <span className="rounded-full bg-[#EFEAF8] px-2.5 py-1 font-semibold text-[#4A4258]">{counts.attente} en attente</span>}
        {!compact && <span className="ml-auto text-[#9A93A8]">Cliquez sur une preuve pour l&apos;ouvrir</span>}
      </div>

      {/* Galerie : une tuile par preuve, ouverte dans la visionneuse */}
      <ul className={compact ? "grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5" : "grid grid-cols-2 sm:grid-cols-3 gap-3"}>
        {sorted.map((a, i) => {
          const kind = proofKind(a);
          const coords = kind === "geolocation" ? parseLatLng(a.note) : null;
          const when = new Date(a.createdAt).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
          const caption =
            kind === "text"
              ? a.note || "(preuve sans contenu lisible)"
              : kind === "geolocation" && coords
                ? `${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`
                : a.fileName ?? PROOF_KIND_LABEL[kind];
          return (
            <li key={a.id} className="min-w-0">
              <button
                type="button"
                onClick={() => setViewerIndex(i)}
                aria-label={`Ouvrir la preuve ${i + 1} : ${PROOF_KIND_LABEL[kind]}${a.fileName ? `, ${a.fileName}` : ""}`}
                className={`group flex w-full flex-col overflow-hidden rounded-xl border bg-white text-left transition hover:shadow-[0_6px_18px_rgba(25,18,36,0.10)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4C1D95]/40 ${
                  a.appreciation === "rejetee" ? "border-[#FECACA]" : "border-[#E7E2F0] hover:border-[#4C1D95]/40"
                }`}
              >
                <span className={`relative block w-full overflow-hidden bg-[#F6F5FA] ${compact ? "aspect-square" : "aspect-[4/3]"}`}>
                  {kind === "text" ? (
                    <span className="block h-full w-full bg-[#FFFBF0] p-3 text-[13px] leading-snug text-[#4A4258] line-clamp-6 whitespace-pre-wrap">{caption}</span>
                  ) : (
                    <ProofThumb a={a} />
                  )}
                  <span className="absolute left-2 top-2 grid h-6 min-w-6 place-items-center rounded-full bg-white/90 px-1.5 text-[12px] font-bold text-[#191224] shadow-sm tabular-nums">
                    {i + 1}
                  </span>
                  {showStatus && (
                    <span className="absolute right-2 top-2">
                      <ProofStatusBadge appreciation={a.appreciation} />
                    </span>
                  )}
                  <span className="absolute inset-0 bg-[#191224]/0 transition group-hover:bg-[#191224]/10" aria-hidden />
                </span>
                <span className={`block ${compact ? "px-2 py-1.5" : "px-2.5 py-2"}`}>
                  <span className={`block font-semibold text-[#191224] ${compact ? "text-[12px]" : "text-[13px]"}`}>{PROOF_KIND_LABEL[kind]}</span>
                  {!compact && <span className="block truncate text-[12px] text-[#6B6478]">{kind === "text" ? when : `${caption} · ${when}`}</span>}
                  {a.appreciation === "rejetee" && (
                    <span className="mt-1 block truncate text-[12px] font-semibold text-[#B42318]">{a.rejectionReason ?? "Preuve non conforme"}</span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {viewerIndex !== null && (
        <ProofViewer attachments={sorted} index={viewerIndex} onIndexChange={setViewerIndex} onClose={() => setViewerIndex(null)} />
      )}
    </div>
  );
}


// Statut d'une version (règle de synchronisation prestataire/client) : src/lib/history-row-status.ts.
export { getRowTypeStatus, normalizeJalonSubmissionStatus, normalizeMissionSubmissionStatus, type SubmissionStatus } from "@/lib/history-row-status";
import { getRowTypeStatus, OPEN_BADGE, type SubmissionStatus } from "@/lib/history-row-status";


/** Séparé du cumul confirmé (checkpoints) pour la barre bicolore de l'en-tête de carte :
 *  "ferme" = état cumulé juste avant le lot de preuves COURANT (la dernière ligne "preuve" de
 *  l'historique COMPLET, non filtré) ; "partiel hachuré" = ce que la validation la plus récente
 *  a ajouté depuis. Prend toujours `buildHistoryRows` au complet (jamais la liste déjà filtrée
 *  par kind d'une vue) — la barre doit refléter le cumul réel, indépendamment de ce que CETTE
 *  vue choisit d'afficher comme lignes. */
export function firmAndPartialPercent(historyRows: HistoryRow[], totalPercent: number): { firmPercent: number; partialPercent: number } {
  // `firmBase` (cumul consolidé au DÉBUT du dernier lot) et non `percentPartial` (incrément
  // validé par le client sur ce lot, affiché en colonne) : le "ferme" reste le cumul AVANT le
  // lot courant — la validation la plus récente reste "hachurée" tant que le lot suivant ne
  // l'a pas consolidée en démarrant.
  const lastProofRow = [...historyRows].reverse().find((r) => r.kind === "preuve");
  const firmPercent = Math.min(lastProofRow?.firmBase ?? 0, totalPercent);
  const partialPercent = Math.max(0, totalPercent - firmPercent);
  return { firmPercent, partialPercent };
}

// Rendu du dropdown "Historique" — même en-tête bg-[#F8FAF9]/uppercase, même taille de texte
// et de padding partout, pour se lire comme un simple prolongement de la carte plutôt que
// comme un composant visuellement différent. Colonnes justifiées (numériques/montants à
// droite, badges/action centrés, texte à gauche) et compactées pour tenir sans défilement dans
// une carte de largeur standard (max-w-[860px]).
//
// Bandeau récapitulatif en pied de tableau (fond sombre, barre orange) : Total jalon / Validé /
// Reste calculés depuis `totalPercent` (le cumul RÉEL, fourni par l'appelant — jamais déduit de
// `rows[rows.length-1]`) : une vue peut filtrer `rows` pour n'afficher qu'un sous-ensemble de
// versions (signalé 2026-09-05 — la page prestataire ne liste que les soumissions, la vue
// client que ses validations), auquel cas la dernière ligne AFFICHÉE ne porte plus forcément le
// cumul le plus à jour (ex. une soumission déjà validée depuis, mais dont la ligne "-val" a été
// filtrée) — le bandeau doit rester exact malgré ce filtrage.
//
// "Soumettre preuve" — UNIQUEMENT sur la ligne de la DERNIÈRE version affichée (le cycle en
// cours), jamais au niveau du titre : `canSubmitProofs` détermine si l'action est possible
// (toujours false côté client, qui ne soumet jamais de preuve), `submitLabel`/`onSubmit` sont
// fournis par l'appelant. Sans historique du tout (toute première soumission), l'état vide
// propose directement ce bouton plutôt que de renvoyer ailleurs.
// Bouton de la colonne « Détails » : ouvre la fiche mission, rechargée à l'arrivée, avec le
// bandeau d'évolution (suivi et pilotage) à jour.
function DetailsLink({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-1 rounded-full border border-[#E7E2F0] bg-white px-2.5 py-1 text-[13px] font-semibold text-[#4C1D95] hover:border-[#4C1D95] hover:bg-[#F0EAFF] transition-colors"
      style={{ textDecoration: "none" }}
      title="Voir le suivi et le pilotage de la mission"
    >
      Suivi <ArrowRight className="w-3 h-3" aria-hidden />
    </Link>
  );
}

// Nom du projet (colonne « Projet ») : lien vers la fiche publique quand `href` est fourni.
function ProjectName({ label, href, className }: { label: string; href?: string; className: string }) {
  if (!href) return <div className={className} title={label}>{label}</div>;
  return (
    <Link
      href={href}
      title={`${label} — voir la fiche de la mission`}
      className={`${className} block hover:text-[#4C1D95] hover:underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4C1D95]/40 rounded`}
      style={{ textDecoration: "none" }}
    >
      {label}
    </Link>
  );
}

export function RowHistoryTable({
  rows,
  montant,
  currency,
  totalPercent,
  onViewBatch,
  canSubmitProofs,
  submitLabel,
  onSubmit,
  view,
  currentStatus,
  reviewOpenedAt,
  projectLabel,
  projectHref,
  detailsHref,
  emptyVersion,
  awaitingFunding = false,
  onRevise,
  reviseRowId,
  onReadOnly,
  onResumeDraft,
}: {
  /** Lignes "preuve" uniquement (un lot de soumission = une version "01-V1"…) — les DEUX vues
   *  passent désormais le MÊME filtre (`r.kind === "preuve"`), voir la règle de synchronisation
   *  au-dessus de `getRowTypeStatus` : même correspondance ligne à ligne entre le tableau
   *  Soumission (prestataire) et le tableau Validation (client), seuls Type/Statut diffèrent. */
  rows: HistoryRow[];
  montant: number;
  currency: string;
  /** Cumul RÉEL (0-100), indépendant du filtrage de `rows` — voir latestCheckpointProgress côté
   *  appelant. */
  totalPercent: number;
  onViewBatch: (attachments: HistoryAttachment[]) => void;
  canSubmitProofs: boolean;
  submitLabel: string;
  onSubmit: () => void;
  /** Vue appelante — détermine le Type ("Soumission"/"Validation") et les libellés de Statut
   *  (voir getRowTypeStatus). */
  view: "prestataire" | "client";
  /** État normalisé du jalon/de la mission (voir normalizeJalonSubmissionStatus /
   *  normalizeMissionSubmissionStatus) — ne pèse que sur la ligne COURANTE (dernière du
   *  tableau) ; les lots déjà clos gardent le statut figé par leur `outcome`. */
  currentStatus: SubmissionStatus;
  /** Jalon.reviewOpenedAt / Mission.reviewOpenedAt — distingue "En attente" de "En cours" côté
   *  client tant que `currentStatus === "submitted"`. Sans effet côté prestataire. */
  reviewOpenedAt: string | null;
  /** Colonne « Projet » (2026-11-24) : nom du jalon, ou de la mission sans jalon. Omise → pas de colonne. */
  projectLabel?: string;
  /** Lien du nom de projet (2026-11-25) — fiche publique de la mission. Omis → texte simple. */
  projectHref?: string;
  /** Colonne « Détails » (2026-11-24) : lien vers la fiche mission (suivi et pilotage à jour).
   *  Omis → pas de colonne. */
  detailsHref?: string;
  /** Tableau affiché AVANT toute soumission (2026-11-25) : version de la future première
   *  soumission (« 01-V1 »), rendue comme une ligne « À soumettre ». Omis → simple message vide. */
  emptyVersion?: string;
  /** Jalon (ou mission sans jalon) pas encore financé (2026-12-31) : cette ligne d'attente dit
   *  « En attente de financement » — rien n'est à soumettre tant que les fonds ne sont pas là. */
  awaitingFunding?: boolean;
  /** Vue PRESTATAIRE (2026-11-25) : révision demandée par le client. L'Action de la ligne
   *  `reviseRowId` (version rejetée, ou brouillon de sa révision) devient « Réviser » et
   *  appelle `onRevise`. Omis → « Voir » comme avant. */
  onRevise?: () => void;
  reviseRowId?: string | null;
  /** Vues CLIENT et PRESTATAIRE (2026-11-25) : une version déjà décidée s'ouvre
   *  en LECTURE SEULE via ce rappel, au lieu de rouvrir la modale d'appréciation. Reçoit les
   *  preuves CUMULÉES de toutes les versions jusqu'à celle-ci incluse (l'appelant n'en garde
   *  que les validées), et le libellé de la version. Omis → `onViewBatch` comme avant. */
  onReadOnly?: (attachments: HistoryAttachment[], version: string, outcome: HistoryRow["outcome"]) => void;
  /** Vue PRESTATAIRE (2026-12-01) : reprise d'un BROUILLON — preuves déposées mais pas encore
   *  soumises. L'Action de la ligne courante en brouillon devient « Continuer » et rouvre la
   *  modale de soumission (au lieu d'un simple aperçu qui laissait le prestataire sans issue).
   *  Omis → « Voir » comme avant. */
  onResumeDraft?: () => void;
}) {
  // Suivi LOCAL (par ouverture du dropdown) des lots déjà consultés — bascule le libellé
  // Action de "Voir" à "Ouvert ✓" après un premier clic, sans persister au-delà de cette
  // session d'affichage (se réinitialise si le dropdown est replié puis redéplié).
  const [openedIds, setOpenedIds] = useState<Record<string, boolean>>({});

  const SubmitButton = () => (
    <button
      onClick={onSubmit}
      className="inline-flex items-center gap-1 text-[#6d28d9] text-[13px] font-semibold hover:underline whitespace-nowrap"
    >
      <Upload className="w-3 h-3" />
      {submitLabel}
    </button>
  );

  if (rows.length === 0 && emptyVersion) {
    const money0 = (v: number) => `${v.toLocaleString("fr-FR")} ${currency}`;
    const funding = MISSION_STATUS_STYLE.contrat_signe;
    const pendingBadge = awaitingFunding ? `${funding.bg} ${funding.text}` : "bg-[#F6F5FA] text-[#6B6478] border border-[#E7E3EF]";
    const pendingLabel = awaitingFunding ? funding.label : view === "client" ? "En attente des preuves" : "À soumettre";
    const action = canSubmitProofs ? <SubmitButton /> : <span className="text-[#9A93A8] text-[13px]">—</span>;
    return (
      <div>
        <div className="hidden sm:block">
          <div className="overflow-x-auto [-webkit-overflow-scrolling:touch]">
            <table className={`rt w-full ${projectLabel || detailsHref ? "min-w-[760px]" : "min-w-[600px]"} text-[13px]`}>
              <thead>
                <tr className="bg-[#F6F5FA] text-[12px] tracking-wide text-[#6B6478] uppercase">
                  {projectLabel && <th className="text-left font-semibold py-1.5 px-1.5 whitespace-nowrap">Projet</th>}
                  <th className="text-left font-semibold py-1.5 px-1.5 whitespace-nowrap">Version</th>
                  <th className="hidden md:table-cell text-center font-semibold py-1.5 px-1.5 whitespace-nowrap">Type</th>
                  <th className="hidden md:table-cell text-right font-semibold py-1.5 px-1.5 whitespace-nowrap">Preuves</th>
                  <th className="text-right font-semibold py-1.5 px-1.5 whitespace-nowrap">% partielle</th>
                  {detailsHref && <th className="text-center font-semibold py-1.5 px-1.5 whitespace-nowrap">Détails</th>}
                  <th className="text-center font-semibold py-1.5 px-1.5 whitespace-nowrap">Statut</th>
                  <th className="text-center font-semibold py-1.5 px-1.5 whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-t border-[#EFEAF8]">
                  {projectLabel && (
                    <td className="py-1.5 px-1.5 max-w-[200px]" title={projectLabel}>
                      <ProjectName label={projectLabel} href={projectHref} className="truncate font-medium text-[#191224]" />
                    </td>
                  )}
                  <td className="py-1.5 px-1.5 whitespace-nowrap">
                    <div className="font-mono font-semibold text-[#191224]">{emptyVersion}</div>
                    <div className="text-[12px] text-[#9A93A8] mt-0.5">Première soumission</div>
                  </td>
                  <td className="hidden md:table-cell py-1.5 px-1.5 text-center">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[12px] font-medium whitespace-nowrap ${OPEN_BADGE}`}>
                      {view === "client" ? "Validation" : "Soumission"}
                    </span>
                  </td>
                  <td className="hidden md:table-cell py-1.5 px-1.5 text-right whitespace-nowrap text-[#6B6478]">0 preuve</td>
                  <td className="py-1.5 px-1.5 text-right font-bold text-[#191224] whitespace-nowrap">0%</td>
                  {detailsHref && (
                    <td className="py-1.5 px-1.5 text-center whitespace-nowrap">
                      <DetailsLink href={detailsHref} />
                    </td>
                  )}
                  <td className="py-1.5 px-1.5 text-center">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[12px] font-medium whitespace-nowrap ${pendingBadge}`}>
                      {pendingLabel}
                    </span>
                  </td>
                  <td className="py-1.5 px-1.5 text-center whitespace-nowrap">{action}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <div className="sm:hidden px-3.5 py-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              {projectLabel && <ProjectName label={projectLabel} href={projectHref} className="truncate text-[12px] font-medium text-[#6B6478]" />}
              <div className="font-mono font-semibold text-[#191224] text-[14px]">{emptyVersion}</div>
              <div className="text-[12px] text-[#9A93A8] mt-0.5">Première soumission</div>
            </div>
            <div className="flex flex-col items-end gap-1.5 shrink-0">
              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[12px] font-medium whitespace-nowrap ${pendingBadge}`}>
                {pendingLabel}
              </span>
              {action}
            </div>
          </div>
        </div>
        <div className="bg-[#191224] text-white px-4 py-3 flex flex-wrap items-center gap-3">
          <span className="text-[13px]">
            Total jalon <strong>{money0(montant)}</strong> — Validé <strong>0%</strong> {money0(0)} libéré — Reste <strong>100%</strong> {money0(montant)}
          </span>
          <div className="flex-1 min-w-[120px] h-2 rounded-full bg-white/15 overflow-hidden" />
        </div>
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="py-4 text-center">
        <p className="text-[13px] text-[#9A93A8]">Aucune preuve ni validation partielle pour l&apos;instant.</p>
        {canSubmitProofs && (
          <div className="mt-2">
            <SubmitButton />
          </div>
        )}
      </div>
    );
  }

  // Libellé de la colonne Action (2026-11-24). Côté PRESTATAIRE, un lot sur lequel le client
  // ne s'est pas encore prononcé (outcome « envoyee ») affiche « En attente » : c'est la réponse
  // du client qui conditionne la suite. Une fois tranché (validé / rejeté) : « Voir ». Côté
  // client, bascule « Voir » → « Ouvert ✓ » après consultation.
  // Pendant CÔTÉ CLIENT (2026-11-24) : un lot non tranché est À SON tour → « À apprécier » (mis
  // en avant) ; le DERNIER lot rejeté attend la version corrigée du prestataire → « En attente ».
  const lastRowId = rows[rows.length - 1]?.id;
  // Lot déposé mais NON SOUMIS (2026-11-29) : la ligne courante « envoyée » d'une portée encore
  // en brouillon (fonds séquestrés, en cours, rejet). Personne n'attend le client : c'est au
  // prestataire de soumettre. Sans cette garde, le client voyait « À apprécier » sur des preuves
  // qu'il ne pouvait pas apprécier, et le prestataire « En attente » du client.
  const isDraft = (r: HistoryRow) => r.outcome === "envoyee" && r.id === lastRowId && currentStatus === "draft";
  const clientDraft = (r: HistoryRow) => view === "client" && isDraft(r);
  const awaitingClient = (r: HistoryRow) => view === "prestataire" && r.outcome === "envoyee" && !isDraft(r);
  const clientToReview = (r: HistoryRow) => view === "client" && r.outcome === "envoyee" && !isDraft(r);
  const clientAwaitingProvider = (r: HistoryRow) => view === "client" && r.outcome === "rejetee" && r.id === lastRowId;
  // Révision demandée par le client : la ligne désignée par l'appelant (version rejetée, ou
  // brouillon de sa révision) ouvre la correction au lieu de l'aperçu.
  const providerToRevise = (r: HistoryRow) =>
    view === "prestataire" && !!onRevise && !!reviseRowId && r.kind === "preuve" && r.id === reviseRowId;
  // Brouillon côté prestataire (2026-12-01) : la ligne mène à la modale de soumission, seul
  // endroit où le brouillon peut être complété puis envoyé. La révision garde la priorité.
  const providerResumeDraft = (r: HistoryRow) =>
    view === "prestataire" && !!onResumeDraft && isDraft(r) && !providerToRevise(r);
  // Ouverture d'un lot : lecture seule côté client pour une version déjà décidée, modale
  // d'appréciation pour la version « À apprécier ».
  const openBatch = (r: HistoryRow) => {
    // Version déjà DÉCIDÉE par le client (validée ou rejetée), dans les deux vues : la version
    // encore « envoyée » garde son propre lot (à apprécier côté client, en attente côté
    // prestataire).
    if (onReadOnly && r.outcome !== "envoyee") {
      // Cumul : toutes les versions jusqu'à celle-ci incluse (les lignes sont chronologiques).
      const upTo = rows.slice(0, rows.findIndex((x) => x.id === r.id) + 1);
      onReadOnly(upTo.flatMap((x) => x.batchAttachments), r.version, r.outcome);
    }
    else onViewBatch(r.batchAttachments);
    setOpenedIds((prev) => ({ ...prev, [r.id]: true }));
  };
  const runAction = (r: HistoryRow) => {
    if (providerToRevise(r)) {
      onRevise!();
      return;
    }
    if (providerResumeDraft(r)) {
      onResumeDraft!();
      return;
    }
    if (clientDraft(r)) return;
    openBatch(r);
  };
  const actionLabel = (r: HistoryRow) =>
    providerToRevise(r) ? (
      <>Réviser <PenLine className="w-3.5 h-3.5" aria-hidden /></>
    ) : providerResumeDraft(r) ? (
      <>Continuer <Upload className="w-3.5 h-3.5" aria-hidden /></>
    ) : clientDraft(r) ? (
      <>En préparation <Hourglass className="w-3.5 h-3.5" aria-hidden /></>
    ) : awaitingClient(r) || clientAwaitingProvider(r) ? (
      <>En attente <Hourglass className="w-3.5 h-3.5" aria-hidden /></>
    ) : clientToReview(r) ? (
      <>À apprécier <BadgeCheck className="w-3.5 h-3.5" aria-hidden /></>
    ) : view === "client" && openedIds[r.id] ? (
      <>Ouvert <Check className="w-3.5 h-3.5" /></>
    ) : (
      <>Voir <ExternalLink className="w-3 h-3" /></>
    );
  const actionClass = (r: HistoryRow) =>
    clientDraft(r)
      ? "inline-flex items-center gap-1 rounded-full bg-[#F6F5FA] border border-[#E7E2F0] px-2.5 py-0.5 text-[#6B6478] text-[13px] font-semibold"
      : providerResumeDraft(r)
      ? "inline-flex items-center gap-1 rounded-full bg-[#4C1D95] px-2.5 py-0.5 text-white text-[13px] font-semibold hover:bg-[#3B1578]"
      : providerToRevise(r)
      ? "inline-flex items-center gap-1 rounded-full bg-[#B42318] px-2.5 py-0.5 text-white text-[13px] font-semibold hover:bg-[#991B1B]"
      : clientToReview(r)
      ? "inline-flex items-center gap-1 rounded-full bg-[#C2410C] px-2.5 py-0.5 text-white text-[13px] font-semibold hover:bg-[#9A3412]"
      : awaitingClient(r) || clientAwaitingProvider(r)
        ? "inline-flex items-center gap-1 rounded-full bg-[#FFF6E3] border border-[#FDE68A] px-2.5 py-0.5 text-[#92400E] text-[13px] font-semibold hover:bg-[#FDEFC8]"
        : "inline-flex items-center gap-1 text-[#1D4ED8] text-[13px] font-semibold hover:underline";
  const actionTitle = (r: HistoryRow) =>
    providerResumeDraft(r)
      ? "Brouillon : preuves déposées mais pas encore soumises — continuer pour compléter et envoyer au client"
      : view === "prestataire" && isDraft(r)
      ? "Preuves déposées mais pas encore soumises : utilisez « Soumettre preuve » pour que le client puisse les apprécier"
      : clientDraft(r)
      ? "Le prestataire prépare ses preuves : il ne les a pas encore soumises, rien à apprécier pour l'instant"
      : providerToRevise(r)
      ? "Révision demandée par le client — corriger et resoumettre vos preuves"
      : awaitingClient(r)
      ? "En attente de la réponse du client — cliquer pour revoir les preuves envoyées"
      : clientToReview(r)
        ? "Preuves envoyées par le prestataire — à apprécier"
        : clientAwaitingProvider(r)
          ? "Lot rejeté — en attente de la version corrigée du prestataire"
          : onReadOnly && r.outcome !== "envoyee"
            ? "Lecture seule — toutes les preuves validées jusqu'à cette version"
            : "Voir les preuves de cette version";

  const totalMontantCumulative = Math.round((totalPercent / 100) * montant);
  const remainingPercent = Math.max(0, 100 - totalPercent);
  const remainingMontant = Math.max(0, montant - totalMontantCumulative);
  const money = (v: number) => `${v.toLocaleString("fr-FR")} ${currency}`;

  return (
    <div>
      {/* Table versionnée — tablette/plein écran (≥ sm). Sur mobile (< sm), une variante en
          CARTES empilées est rendue à la place (voir plus bas) : chaque version devient une
          carte lisible sans défilement horizontal. La table garde une min-w et défile dans sa
          propre zone si besoin — jamais le bandeau ci-dessous, toujours pleine largeur. */}
      <div className="hidden sm:block">
      <div className="overflow-x-auto [-webkit-overflow-scrolling:touch]">
        <table className={`rt w-full ${projectLabel || detailsHref ? "min-w-[760px]" : "min-w-[600px]"} text-[13px]`}>
        <thead>
          <tr className="bg-[#F6F5FA] text-[12px] tracking-wide text-[#6B6478] uppercase">
            {projectLabel && <th className="text-left font-semibold py-1.5 px-1.5 whitespace-nowrap">Projet</th>}
            <th className="text-left font-semibold py-1.5 px-1.5 whitespace-nowrap">Version</th>
            <th className="hidden md:table-cell text-center font-semibold py-1.5 px-1.5 whitespace-nowrap">Type</th>
            <th className="hidden md:table-cell text-right font-semibold py-1.5 px-1.5 whitespace-nowrap">Preuves</th>
            <th className="text-right font-semibold py-1.5 px-1.5 whitespace-nowrap" title="% de progression validé par le client pour cette version — le cumul figure dans la barre de l'en-tête">% partielle</th>
            {detailsHref && <th className="text-center font-semibold py-1.5 px-1.5 whitespace-nowrap">Détails</th>}
            <th className="text-center font-semibold py-1.5 px-1.5 whitespace-nowrap">Statut</th>
            <th className="text-center font-semibold py-1.5 px-1.5 whitespace-nowrap">Action</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const isLast = i === rows.length - 1;
            const when = new Date(r.createdAt).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
            // Type + Statut dérivés de la règle de synchronisation prestataire/client — voir
            // getRowTypeStatus.
            const { typeLabel, statutLabel, badgeClass } = getRowTypeStatus(r, isLast, view, currentStatus, reviewOpenedAt);
            return (
              <tr key={r.id} className="border-t border-[#EFEAF8]">
                {projectLabel && (
                  <td className="py-1.5 px-1.5 max-w-[200px]" title={projectLabel}>
                    <ProjectName label={projectLabel} href={projectHref} className="truncate font-medium text-[#191224]" />
                  </td>
                )}
                <td className="py-1.5 px-1.5 whitespace-nowrap" title={`Par ${r.by}`}>
                  <div className="font-mono font-semibold text-[#191224]">{r.version}</div>
                  <div className="text-[12px] text-[#9A93A8] mt-0.5">{when}</div>
                </td>
                <td className="hidden md:table-cell py-1.5 px-1.5 text-center">
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[12px] font-medium whitespace-nowrap ${badgeClass}`}>
                    {typeLabel}
                  </span>
                </td>
                <td className="hidden md:table-cell py-1.5 px-1.5 text-right whitespace-nowrap">
                  {/* « N preuves » ouvre l'aperçu du lot (modale « Preuves soumises », 2026-11-24). */}
                  {r.kind === "preuve" && r.batchAttachments.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => openBatch(r)}
                      className="inline-flex items-center gap-1 rounded-full bg-[#F0EAFF] px-2.5 py-1 text-[13px] font-semibold text-[#4C1D95] hover:bg-[#E4D9FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4C1D95]/40 transition-colors"
                      title="Ouvrir les preuves soumises de cette version"
                    >
                      <Images className="w-3.5 h-3.5" aria-hidden /> {r.proofsLabel}
                    </button>
                  ) : (
                    <span className="text-[#6B6478]">{r.proofsLabel}</span>
                  )}
                </td>
                <td className="py-1.5 px-1.5 text-right font-bold text-[#191224] whitespace-nowrap">{r.percentPartial}%</td>
                {detailsHref && (
                  <td className="py-1.5 px-1.5 text-center whitespace-nowrap">
                    <DetailsLink href={detailsHref} />
                  </td>
                )}
                <td className="py-1.5 px-1.5 text-center">
                  {/* Sur une ligne "preuve", le badge passe automatiquement de "Envoyée" à
                      "Validé" ou "Rejeté" selon l'issue de ce lot précis (r.outcome) — pas
                      d'action manuelle requise. Une ligne "validation" reste "Confirmé". */}
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[12px] font-medium whitespace-nowrap ${badgeClass}`}>
                    {statutLabel}
                  </span>
                </td>
                <td className="py-1.5 px-1.5 text-center whitespace-nowrap">
                  {/* "Soumettre preuve" n'apparaît QUE sur la ligne de la DERNIÈRE version
                      (isLast) ET si l'appelant l'autorise (canSubmitProofs). Les autres lignes
                      (versions précédentes, déjà closes) gardent uniquement "Voir"/"—". */}
                  <div className="flex flex-col items-center gap-1">
                    {r.kind === "preuve" ? (
                      <button
                        onClick={() => runAction(r)}
                        disabled={clientDraft(r)}
                        className={actionClass(r)}
                        title={actionTitle(r)}
                      >
                        {actionLabel(r)}
                      </button>
                    ) : (
                      !(isLast && canSubmitProofs) && <span className="text-[#9A93A8] text-[13px]">—</span>
                    )}
                    {isLast && canSubmitProofs && <SubmitButton />}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
        </table>
      </div>
      </div>

      {/* Variante MOBILE (< sm) : chaque version en carte empilée — version + date, badge
          Statut, % partielle, motif (rejet) et action Voir. Le TYPE et les PREUVES sont
          masqués en mobile (demande utilisateur 2026-09-05). */}
      <div className="sm:hidden divide-y divide-[#EFEAF8]">
        {rows.map((r, i) => {
          const isLast = i === rows.length - 1;
          const when = new Date(r.createdAt).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
          const { statutLabel, badgeClass } = getRowTypeStatus(r, isLast, view, currentStatus, reviewOpenedAt);
          const badge = (label: string) => (
            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[12px] font-medium whitespace-nowrap ${badgeClass}`}>{label}</span>
          );
          return (
            <div key={r.id} className="px-3.5 py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  {projectLabel && (
                    <ProjectName label={projectLabel} href={projectHref} className="truncate text-[12px] font-medium text-[#6B6478]" />
                  )}
                  <div className="font-mono font-semibold text-[#191224] text-[14px]">{r.version}</div>
                  <div className="text-[12px] text-[#9A93A8] mt-0.5">{when}</div>
                </div>
                <div className="flex flex-col items-end gap-1.5 shrink-0">
                  {/* TYPE masqué en mobile — seul le Statut reste dans la carte. */}
                  {badge(statutLabel)}
                  {r.kind === "preuve" && (
                    <button
                      onClick={() => runAction(r)}
                      disabled={clientDraft(r)}
                      className={actionClass(r)}
                      title={actionTitle(r)}
                    >
                      {actionLabel(r)}
                    </button>
                  )}
                </div>
              </div>
              {/* PREUVES masquées en mobile — seul le % de progression validée reste affiché. */}
              <div className="mt-2.5 rounded-lg bg-[#F6F5FA] border border-[#EFEAF8] px-2.5 py-1.5 flex items-center justify-between text-[13px]">
                <span className="text-[11px] uppercase tracking-wider text-[#6B6478] font-semibold">% partielle</span>
                <span className="text-[#191224] font-bold">{r.percentPartial}%</span>
              </div>
              {detailsHref && (
                <div className="mt-2 flex justify-end">
                  <DetailsLink href={detailsHref} />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Bandeau récapitulatif — Total jalon / Validé / Reste, avec barre de progression. */}
      <div className="bg-[#191224] text-white px-4 py-3 flex flex-wrap items-center gap-3">
        <span className="text-[13px]">
          Total jalon <strong>{money(montant)}</strong> — Validé <strong>{totalPercent}%</strong> {money(totalMontantCumulative)} libéré — Reste{" "}
          <strong>{remainingPercent}%</strong> {money(remainingMontant)}
        </span>
        <div className="flex-1 min-w-[120px] h-2 rounded-full bg-white/15 overflow-hidden">
          <div className="h-full rounded-full bg-gradient-to-r from-[#F7C948] to-[#6D28D9]" style={{ width: `${totalPercent}%` }} />
        </div>
      </div>
    </div>
  );
}

// En-tête "montant + conversion EUR + barre bicolore ferme/hachurée + légende" — identique
// entre les deux vues (prestataire ET client), factorisé pour éviter deux copies de la même
// barre et de sa légende.
export function AmountProgressBar({
  montant,
  currency,
  totalPercent,
  firmPercent,
  partialPercent,
}: {
  montant: number;
  currency: string;
  totalPercent: number;
  firmPercent: number;
  partialPercent: number;
}) {
  return (
    <>
      <div className="mt-3 flex items-center gap-3 flex-wrap">
        <span className="text-[15px] font-bold text-[#191224] whitespace-nowrap">{montant.toLocaleString("fr-FR")} {currency}</span>
        {currency === "XOF" && (
          <span className="px-2 py-0.5 rounded-full bg-[#EFEAF8] text-[#6B6478] text-[12px] font-medium whitespace-nowrap">
            ≈ {xofToEur(montant).toLocaleString("fr-FR")} €
          </span>
        )}
        <div className="relative flex-1 min-w-[100px] h-2.5 rounded-full bg-[#EFEAF8] overflow-hidden">
          <div className="absolute inset-y-0 left-0 bg-[#4C1D95]" style={{ width: `${firmPercent}%` }} />
          <div
            className="absolute inset-y-0"
            style={{
              left: `${firmPercent}%`,
              width: `${partialPercent}%`,
              backgroundImage: "repeating-linear-gradient(45deg, rgba(76,29,149,0.6) 0 4px, rgba(76,29,149,0.28) 4px 8px)",
            }}
          />
        </div>
        <span className="text-[14px] font-bold text-[#191224] whitespace-nowrap">{totalPercent}%</span>
      </div>

      {totalPercent > 0 && (
        <div className="mt-1.5 flex items-center gap-4 flex-wrap text-[12px] text-[#6B6478]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#4C1D95] inline-block shrink-0" />
            0–{firmPercent}% validé ferme
          </span>
          {partialPercent > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-2 h-2 rounded-full inline-block shrink-0"
                style={{ backgroundImage: "repeating-linear-gradient(45deg, rgba(76,29,149,0.6) 0 2px, rgba(76,29,149,0.28) 2px 4px)" }}
              />
              {firmPercent}–{totalPercent}% validé partiel hachuré
            </span>
          )}
        </div>
      )}
    </>
  );
}
