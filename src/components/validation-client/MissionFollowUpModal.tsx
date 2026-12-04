"use client";

/**
 * « Voir » — suivi de la mission en LECTURE SEULE (2026-11-25), vue client.
 *
 * Ouvert par le bouton « Voir » de l'en-tête quand il n'y a plus rien de neuf à décider. Ne
 * porte AUCUNE action (ni appréciation, ni curseur, ni enregistrement) et réunit :
 *   1. le dernier taux d'avancement constaté (et le taux déclaré par le prestataire) ;
 *   2. toutes les preuves soumises par le prestataire, avec leur statut ;
 *   3. les détails constatés sur le site (constat de chaque point d'étape, preuves de constat) ;
 *   4. la localisation du site (lieu de la mission, positions GPS relevées).
 */

import { useEffect, useRef } from "react";
import { ExternalLink, Lock, MapPin, X } from "lucide-react";
import { ReadOnlyProofCategories, type HistoryAttachment } from "@/components/mission-history-table";
import type { Checkpoint } from "@/components/progress-checkpoints";
import { parseLatLng } from "@/lib/proof-format";

const MODE_LABEL: Record<string, string> = {
  presentiel: "Sur site",
  distance: "À distance",
  hybride: "Hybride",
};

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString("fr-FR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function mapsHref(lat: number, lng: number): string {
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;
}

export default function MissionFollowUpModal({
  scopeLabel,
  observedProgress,
  declaredProgress,
  budget,
  currency,
  proofs,
  checkpoints,
  constatProofs,
  location,
  verificationNote,
  onClose,
}: {
  scopeLabel: string;
  /** Dernier taux constaté (cumul acquis). */
  observedProgress: number;
  declaredProgress: number;
  /** Budget alloué au périmètre (prix du contrat, ou montant du jalon) — 2026-11-25. */
  budget: number;
  currency: string;
  /** Toutes les preuves soumises par le prestataire sur ce périmètre. */
  proofs: HistoryAttachment[];
  /** Points d'étape de ce périmètre (taux + constat du client). */
  checkpoints: Checkpoint[];
  /** Preuves de constat du client (photos, vidéos, documents, positions). */
  constatProofs: HistoryAttachment[];
  location: { mode?: string | null; pays?: string | null; ville?: string | null; quartier?: string | null };
  /** Mode OPR : observations du responsable de chantier à la transmission. */
  verificationNote?: string | null;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const sortedCheckpoints = [...checkpoints].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const last = sortedCheckpoints[0] ?? null;
  const constatNotes = sortedCheckpoints.filter((c) => c.note);
  const constatMedia = constatProofs.filter((p) => p.category !== "constat_geolocation");
  // Positions relevées : celles du client (constat) et celles du prestataire (preuves GPS).
  const positions = [
    ...constatProofs.filter((p) => p.category === "constat_geolocation").map((p) => ({ p, by: "Votre constat" })),
    ...proofs.filter((p) => p.category === "geolocation").map((p) => ({ p, by: "Preuve du prestataire" })),
  ]
    .map(({ p, by }) => ({ coords: parseLatLng(p.note), by, at: p.createdAt, id: p.id }))
    .filter((x): x is { coords: { lat: number; lng: number }; by: string; at: string; id: string } => !!x.coords)
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  const place = [location.quartier, location.ville, location.pays].filter(Boolean).join(", ");
  // Montant correspondant à l'avancement constaté, rapporté au budget alloué.
  const money = (v: number) => `${Math.round(v).toLocaleString("fr-FR")} ${currency}`;
  const progressAmount = Math.round((Math.min(100, Math.max(0, observedProgress)) / 100) * budget);
  const remainingAmount = Math.max(0, budget - progressAmount);

  // Vue d'ensemble SANS défilement sur ordinateur (2026-11-25) : modale large en deux colonnes,
  // haute selon son contenu (90 % de l'écran au plus) — à gauche avancement, montants, constat et localisation
  // (compacts), à droite la galerie des preuves. Seul un contenu exceptionnellement long défile,
  // dans SA colonne ; sur mobile, la vue reste empilée et défile normalement.
  const recentNotes = constatNotes.slice(0, 2);
  const shownPositions = positions.slice(0, 3);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-3" role="dialog" aria-modal="true" aria-labelledby="follow-up-title">
      <div className="absolute inset-0 bg-[#191224]/45 backdrop-blur-sm" onClick={onClose} />
      <div className="relative flex w-full max-w-[1200px] max-h-[94dvh] lg:max-h-[90vh] flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-white shadow-[0_24px_70px_rgba(25,18,36,0.28)]">
        {/* En-tête compact */}
        <div className="flex items-center gap-3 border-b border-[#EFEAF8] px-5 py-3">
          <div className="min-w-0 flex-1 flex flex-wrap items-center gap-2">
            <h2 id="follow-up-title" className="text-[16px] font-bold text-[#191224]">Suivi de la mission</h2>
            <span className="max-w-[40ch] truncate rounded-full bg-[#F0EAFF] px-2 py-0.5 text-[11px] font-semibold text-[#4C1D95]" title={scopeLabel}>{scopeLabel}</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#F6F5FA] px-2 py-0.5 text-[11px] font-medium text-[#6B6478]">
              <Lock className="h-3 w-3" aria-hidden /> Lecture seule
            </span>
          </div>
          <button ref={closeRef} onClick={onClose} className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#F6F5FA] text-[#6B6478] hover:bg-[#EFEAF8]" aria-label="Fermer">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden p-4 grid gap-4 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.25fr)]">
          {/* ── Colonne gauche ── */}
          <div className="min-h-0 flex flex-col gap-3 lg:overflow-y-auto lg:pr-1">
            {/* Avancement + montants */}
            <section aria-labelledby="fu-progress" className="rounded-2xl border border-[#EFEAF8] bg-[#FBFAFE] p-3.5">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <h3 id="fu-progress" className="text-[10.5px] uppercase tracking-wider font-semibold text-[#6B6478]">Dernier taux constaté</h3>
                  <div className="text-[28px] font-bold leading-none text-[#4C1D95] tabular-nums">{observedProgress}%</div>
                </div>
                <div className="text-right text-[11.5px] text-[#6B6478] leading-snug">
                  <div>Déclaré : <strong className="text-[#191224]">{declaredProgress}%</strong></div>
                  <div>{last ? `Point d'étape ${last.progress}% · ${fmtDate(last.createdAt)}` : "Aucun point d'étape"}</div>
                </div>
              </div>
              <div className="mt-2 h-2 rounded-full bg-[#E7E2F0] overflow-hidden" role="progressbar" aria-valuenow={observedProgress} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full rounded-full bg-gradient-to-r from-[#F7C948] to-[#6D28D9]" style={{ width: `${observedProgress}%` }} />
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-1.5">
                <div className="rounded-lg bg-white border border-[#EFEAF8] px-2 py-1.5">
                  <dt className="text-[9.5px] uppercase tracking-wider font-semibold text-[#6B6478]">Budget alloué</dt>
                  <dd className="text-[13px] font-bold text-[#191224] tabular-nums">{money(budget)}</dd>
                </div>
                <div className="rounded-lg bg-[#F0EAFF] border border-[#DDD6FE] px-2 py-1.5">
                  <dt className="text-[9.5px] uppercase tracking-wider font-semibold text-[#4C1D95]">Avancement · {observedProgress}%</dt>
                  <dd className="text-[13px] font-bold text-[#4C1D95] tabular-nums">{money(progressAmount)}</dd>
                </div>
                <div className="rounded-lg bg-white border border-[#EFEAF8] px-2 py-1.5">
                  <dt className="text-[9.5px] uppercase tracking-wider font-semibold text-[#6B6478]">Reste · {Math.max(0, 100 - observedProgress)}%</dt>
                  <dd className="text-[13px] font-bold text-[#191224] tabular-nums">{money(remainingAmount)}</dd>
                </div>
              </dl>
            </section>

            {/* Détails constatés sur le site */}
            <section aria-labelledby="fu-site" className="rounded-2xl border border-[#EFEAF8] p-3.5">
              <h3 id="fu-site" className="text-[12.5px] font-bold text-[#191224]">Détails constatés sur le site</h3>
              <div className="mt-2 space-y-2">
                {verificationNote && (
                  <p className="rounded-lg border border-[#BFDBFE] bg-[#EAF1FF] px-2.5 py-1.5 text-[12px] text-[#1E3A8A] line-clamp-3" title={verificationNote}>
                    <span className="font-semibold">Responsable de chantier : </span>{verificationNote}
                  </p>
                )}
                {recentNotes.map((c) => (
                  <div key={c.id} className="rounded-lg bg-[#F6F5FA] px-2.5 py-1.5">
                    <div className="flex items-center justify-between gap-2 text-[10.5px] text-[#6B6478]">
                      <span className="truncate">{fmtDate(c.createdAt)} · {c.validatedByName}</span>
                      <span className="shrink-0 font-semibold text-[#4C1D95]">{c.progress}%</span>
                    </div>
                    <p className="text-[12px] text-[#191224] leading-snug line-clamp-2" title={c.note ?? undefined}>{c.note}</p>
                  </div>
                ))}
                {constatNotes.length > recentNotes.length && (
                  <p className="text-[11px] text-[#6B6478]">+ {constatNotes.length - recentNotes.length} constat{constatNotes.length - recentNotes.length > 1 ? "s" : ""} plus ancien{constatNotes.length - recentNotes.length > 1 ? "s" : ""}</p>
                )}
                {!verificationNote && constatNotes.length === 0 && <p className="text-[11.5px] text-[#9A93A8]">Aucun constat écrit enregistré.</p>}
                {constatMedia.length > 0 && (
                  <div>
                    <div className="mb-1 text-[11px] font-semibold text-[#4A4258]">Vos preuves de constat · {constatMedia.length}</div>
                    <ReadOnlyProofCategories attachments={constatMedia} showStatus={false} compact />
                  </div>
                )}
              </div>
            </section>

            {/* Localisation */}
            <section aria-labelledby="fu-location" className="rounded-2xl border border-[#EFEAF8] p-3.5">
              <h3 id="fu-location" className="text-[12.5px] font-bold text-[#191224]">Localisation du site</h3>
              <div className="mt-1.5 flex items-start gap-2 text-[12px] text-[#191224]">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#4C1D95]" aria-hidden />
                <span>
                  <span className="font-semibold">{place || "Lieu non renseigné"}</span>
                  {location.mode && <span className="text-[#6B6478]"> · {MODE_LABEL[location.mode] ?? location.mode}</span>}
                </span>
              </div>
              {shownPositions.length > 0 ? (
                <ul className="mt-1.5 divide-y divide-[#F1EEF7]">
                  {shownPositions.map((pos) => (
                    <li key={pos.id} className="flex items-center justify-between gap-2 py-1 text-[11.5px]">
                      <span className="min-w-0 truncate">
                        <span className="font-mono text-[#191224]">{pos.coords.lat.toFixed(5)}, {pos.coords.lng.toFixed(5)}</span>
                        <span className="text-[#6B6478]"> · {pos.by}</span>
                      </span>
                      <a
                        href={mapsHref(pos.coords.lat, pos.coords.lng)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#1D4ED8] hover:underline"
                      >
                        Carte <ExternalLink className="h-3 w-3" aria-hidden />
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-[11.5px] text-[#9A93A8]">Aucune position GPS relevée sur le site.</p>
              )}
              {positions.length > shownPositions.length && (
                <p className="mt-1 text-[11px] text-[#6B6478]">+ {positions.length - shownPositions.length} autre{positions.length - shownPositions.length > 1 ? "s" : ""} position{positions.length - shownPositions.length > 1 ? "s" : ""}</p>
              )}
            </section>
          </div>

          {/* ── Colonne droite : preuves du prestataire ── */}
          <section aria-labelledby="fu-proofs" className="min-h-0 flex flex-col rounded-2xl border border-[#EFEAF8] p-3.5">
            <h3 id="fu-proofs" className="text-[12.5px] font-bold text-[#191224]">
              Preuves soumises par le prestataire <span className="font-medium text-[#6B6478]">· {proofs.length}</span>
            </h3>
            <div className="mt-2 min-h-0 flex-1 lg:overflow-y-auto lg:pr-1">
              {proofs.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[#E7E2F0] py-6 text-center text-[12px] text-[#9A93A8]">Aucune preuve soumise pour l&apos;instant.</p>
              ) : (
                <ReadOnlyProofCategories attachments={proofs} compact />
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
