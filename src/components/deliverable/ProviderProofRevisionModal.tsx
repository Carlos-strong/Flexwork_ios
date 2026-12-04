"use client";

/**
 * Modale « Réviser la soumission » (2026-11-25) — vue PRESTATAIRE.
 *
 * Une révision n'est PAS une nouvelle soumission : elle répond aux observations du client sur
 * la DERNIÈRE soumission. La modale liste les preuves que le client a rejetées, chacune avec sa
 * raison et son motif, et attend pour chacune une correction (fichier, note ou position selon
 * la catégorie de la preuve d'origine). Les preuves validées de la soumission restent acquises :
 * elles sont rappelées, jamais renvoyées. L'envoi n'est possible qu'une fois CHAQUE preuve
 * rejetée corrigée.
 *
 * Composant présentiel — la page reste propriétaire des appels réseau (POST .../deliverable avec
 * `replacesId`, puis POST .../submit).
 */

import { useEffect, useRef, useState } from "react";
import { Check, MapPin, PenLine, Trash2, Upload, X } from "lucide-react";
import { ProofThumb } from "@/components/proofs/ProofViewer";
import type { HistoryAttachment } from "@/components/mission-history-table";
import { parseLatLng } from "@/lib/proof-format";

const CATEGORY_LABEL: Record<string, string> = {
  photo: "Photo",
  video: "Vidéo",
  document: "Document",
  geolocation: "Géolocalisation",
  other: "Note",
};
const REPLACE_LABEL: Record<string, string> = {
  photo: "Déposer la photo corrigée",
  video: "Déposer la vidéo corrigée",
  document: "Déposer le document corrigé",
};
const CATEGORY_ACCEPT: Record<string, string> = {
  photo: "image/*",
  video: "video/*",
  document: ".pdf,.doc,.docx,.zip,image/*",
};

function proofName(p: { fileName: string | null; note: string | null; category: string }): string {
  if (p.fileName) return p.fileName;
  const coords = parseLatLng(p.note);
  if (coords) return `${coords.lat.toFixed(4)}N ${coords.lng.toFixed(4)}E`;
  return p.note ?? CATEGORY_LABEL[p.category] ?? "Preuve";
}

export type RevisionTarget = HistoryAttachment;

export default function ProviderProofRevisionModal({
  versionLabel,
  scopeLabel,
  targets,
  keptCount,
  corrections,
  busyTargetId,
  removingId,
  error,
  comment,
  onCommentChange,
  onReplaceFile,
  onReplaceNote,
  onCaptureGeo,
  onRemoveCorrection,
  onSubmit,
  submitting,
  onClose,
}: {
  /** Version révisée (« 01-V1 », ou « 01-V1-R1 » pour une révision de révision). */
  versionLabel: string;
  scopeLabel: string;
  /** Preuves rejetées par le client, à corriger. */
  targets: RevisionTarget[];
  /** Preuves validées de la même soumission — conservées telles quelles. */
  keptCount: number;
  /** Correction déjà déposée pour chaque preuve rejetée (clé = id de la preuve rejetée). */
  corrections: Record<string, HistoryAttachment | undefined>;
  busyTargetId: string | null;
  removingId: string | null;
  error: string | null;
  comment: string;
  onCommentChange: (value: string) => void;
  onReplaceFile: (target: RevisionTarget, file: File) => void;
  onReplaceNote: (target: RevisionTarget, note: string) => void;
  onCaptureGeo: (target: RevisionTarget) => void;
  onRemoveCorrection: (correctionId: string) => void;
  onSubmit: () => void;
  submitting: boolean;
  onClose: () => void;
}) {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = ""; };
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const corrected = targets.filter((t) => corrections[t.id]).length;
  const remaining = targets.length - corrected;
  const canSubmit = targets.length > 0 && remaining === 0 && !submitting && busyTargetId === null;

  return (
    <div className="fixed inset-0 z-50 flex items-start md:items-center justify-center bg-black/40 p-0 md:p-4" role="dialog" aria-modal="true" aria-labelledby="revision-title">
      <div className="w-full md:w-[760px] bg-white md:rounded-2xl shadow-2xl max-h-dvh md:max-h-[90vh] flex flex-col overflow-hidden">
        {/* En-tête */}
        <div className="shrink-0 px-5 md:px-6 py-4 border-b border-gray-200 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 id="revision-title" className="text-[16px] font-bold text-gray-900 leading-tight">
                Réviser la soumission {versionLabel}
              </h2>
              <span className="text-[12px] px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 border">{scopeLabel}</span>
            </div>
            <p className="mt-1.5 text-[12.5px] text-gray-600 leading-snug">
              Corrigez chaque preuve rejetée en tenant compte des observations du client.
              {keptCount > 0 && (
                <> Les {keptCount} preuve{keptCount > 1 ? "s" : ""} validée{keptCount > 1 ? "s" : ""} de cette soumission {keptCount > 1 ? "restent acquises" : "reste acquise"}.</>
              )}
            </p>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-gray-50 hover:bg-gray-100 flex items-center justify-center text-gray-500 shrink-0" aria-label="Fermer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Corps */}
        <div className="overflow-y-auto flex-1 px-5 md:px-6 py-5 space-y-4">
          {error && <div className="rounded-xl border border-[#fecaca] bg-[#FEECEB] p-3 text-[13px] text-[#B42318]">{error}</div>}

          {targets.map((t, i) => {
            const correction = corrections[t.id];
            const busy = busyTargetId === t.id;
            const textOnly = t.category === "geolocation" || t.category === "other";
            return (
              <div key={t.id} className={`rounded-xl border ${correction ? "border-[#BBF7D0]" : "border-[#FECACA]"} overflow-hidden`}>
                <div className="grid md:grid-cols-2">
                  {/* Preuve rejetée + observation du client */}
                  <div className="p-3.5 bg-[#FFF8F7] border-b md:border-b-0 md:border-r border-[#FDE2DF]">
                    <div className="text-[10.5px] uppercase tracking-wider font-semibold text-[#B42318]">
                      Preuve {i + 1} rejetée · {CATEGORY_LABEL[t.category] ?? t.category}
                    </div>
                    <div className="mt-2 flex gap-3">
                      <div className="w-20 h-16 shrink-0 rounded-lg overflow-hidden bg-gray-100 grid place-items-center">
                        <ProofThumb a={t} small />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[12px] font-medium text-gray-900 truncate" title={proofName(t)}>{proofName(t)}</div>
                        <div className="mt-1 text-[12px] font-semibold text-[#991B1B]">{t.rejectionReason ?? "Preuve non conforme"}</div>
                        {t.rejectionMotif && <p className="mt-0.5 text-[12px] text-gray-700 leading-snug">« {t.rejectionMotif} »</p>}
                        {t.requestNewProof && <p className="mt-1 text-[11px] italic text-[#92400E]">Le client demande une nouvelle preuve.</p>}
                      </div>
                    </div>
                  </div>

                  {/* Correction */}
                  <div className="p-3.5">
                    <div className="text-[10.5px] uppercase tracking-wider font-semibold text-[#4C1D95]">Votre correction</div>
                    {correction ? (
                      <div className="mt-2 flex items-center gap-3">
                        <div className="w-20 h-16 shrink-0 rounded-lg overflow-hidden bg-gray-100 grid place-items-center">
                          <ProofThumb a={correction} small />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[12px] font-medium text-gray-900 truncate" title={proofName(correction)}>{proofName(correction)}</div>
                          <div className="mt-1 inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#047857]">
                            <Check className="w-3.5 h-3.5" aria-hidden /> Correction prête
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={removingId === correction.id || submitting}
                          onClick={() => onRemoveCorrection(correction.id)}
                          className="w-8 h-8 shrink-0 rounded-full bg-gray-50 hover:bg-[#FEECEB] text-gray-500 hover:text-[#B42318] grid place-items-center disabled:opacity-50"
                          aria-label="Retirer cette correction"
                          title="Retirer cette correction"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ) : t.category === "geolocation" ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onCaptureGeo(t)}
                        className="mt-2 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-[#4C1D95] text-white text-[12.5px] font-semibold hover:bg-[#3B1578] disabled:opacity-60"
                      >
                        <MapPin className="w-4 h-4" aria-hidden /> {busy ? "Capture…" : "Recapturer ma position"}
                      </button>
                    ) : textOnly ? (
                      <div className="mt-2 space-y-2">
                        <textarea
                          rows={2}
                          value={notes[t.id] ?? ""}
                          onChange={(e) => setNotes((prev) => ({ ...prev, [t.id]: e.target.value }))}
                          placeholder="Note corrigée…"
                          className="w-full border border-gray-200 rounded-xl p-2.5 text-[12.5px] resize-none focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]"
                        />
                        <button
                          type="button"
                          disabled={busy || !(notes[t.id] ?? "").trim()}
                          onClick={() => onReplaceNote(t, (notes[t.id] ?? "").trim())}
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#4C1D95] text-white text-[12px] font-semibold hover:bg-[#3B1578] disabled:opacity-50"
                        >
                          <PenLine className="w-3.5 h-3.5" aria-hidden /> {busy ? "Envoi…" : "Enregistrer la correction"}
                        </button>
                      </div>
                    ) : (
                      <>
                        <input
                          ref={(el) => { inputs.current[t.id] = el; }}
                          type="file"
                          accept={CATEGORY_ACCEPT[t.category]}
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) onReplaceFile(t, file);
                            e.target.value = "";
                          }}
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => inputs.current[t.id]?.click()}
                          className="mt-2 w-full h-16 rounded-xl border-2 border-dashed border-[#DDD6FE] bg-[#FAF8FF] text-[#6D28D9] text-[12.5px] font-semibold hover:bg-[#F3EEFF] inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                        >
                          <Upload className="w-4 h-4" aria-hidden /> {busy ? "Envoi…" : REPLACE_LABEL[t.category] ?? "Déposer le fichier corrigé"}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          <div>
            <label htmlFor="revision-comment" className="text-[13px] font-medium text-gray-700">
              Réponse aux observations du client
            </label>
            <textarea
              id="revision-comment"
              rows={3}
              maxLength={1000}
              value={comment}
              onChange={(e) => onCommentChange(e.target.value)}
              placeholder="Ex. Photo reprise de jour, cadrage sur le tableau électrique comme demandé…"
              className="mt-2 w-full border border-gray-200 rounded-xl p-3 text-[13px] resize-none focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95] placeholder:text-gray-400"
            />
          </div>
        </div>

        {/* Pied */}
        <div className="shrink-0 px-5 md:px-6 py-4 border-t border-gray-200 bg-[#F6F5FA] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="text-[12px] text-gray-600">
            {corrected}/{targets.length} preuve{targets.length > 1 ? "s" : ""} corrigée{corrected > 1 ? "s" : ""}
            {remaining > 0 && <div className="mt-0.5 text-[#92400E]">Corrigez {remaining > 1 ? `les ${remaining} preuves restantes` : "la preuve restante"} pour envoyer la révision.</div>}
          </div>
          <div className="flex items-center gap-2">
            <button onClick={onClose} className="h-9 px-4 rounded-xl border border-gray-200 bg-white text-[13px] text-gray-700 hover:bg-gray-50">
              Plus tard
            </button>
            <button
              disabled={!canSubmit}
              onClick={onSubmit}
              className={`h-9 px-5 rounded-xl text-[13px] font-semibold transition ${canSubmit ? "bg-[#4C1D95] text-white hover:bg-[#3B1578]" : "bg-gray-200 text-gray-400 cursor-not-allowed"}`}
            >
              {submitting ? "Envoi…" : "Envoyer la révision au client"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
