"use client";

// Visionneuse plein écran des preuves de livraison (2026-11-24) : images (zoom), vidéos,
// PDF (lus dans la page), autres documents (téléchargement), géolocalisation et preuves texte.
// Navigation ← / → (clavier, flèches, glissement sur mobile), vignettes, Échap pour fermer.
// Rendue dans un portail : elle passe au-dessus de la modale qui l'ouvre sans dépendre de sa
// mise en page.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  MapPin,
  Minus,
  Play,
  Plus,
  StickyNote,
  X,
} from "lucide-react";
import type { HistoryAttachment } from "@/components/mission-history-table";
import { formatFileSize, parseLatLng } from "@/lib/proof-format";

export type ProofKind = "image" | "video" | "pdf" | "document" | "geolocation" | "text";

const EXT = (name: string | null | undefined) => (name ?? "").split("?")[0].split(".").pop()?.toLowerCase() ?? "";

/** Nature d'une preuve, d'après sa catégorie, son type MIME puis son extension. */
export function proofKind(a: HistoryAttachment): ProofKind {
  const mime = a.mimeType ?? "";
  const ext = EXT(a.fileName);
  if (a.category === "geolocation") return "geolocation";
  if (!a.url) return "text";
  if (a.category === "photo" || mime.startsWith("image/") || ["jpg", "jpeg", "png", "webp", "gif", "heic"].includes(ext)) return "image";
  if (a.category === "video" || mime.startsWith("video/") || ["mp4", "webm", "mov", "m4v"].includes(ext)) return "video";
  if (mime === "application/pdf" || ext === "pdf") return "pdf";
  return "document";
}

export const PROOF_KIND_LABEL: Record<ProofKind, string> = {
  image: "Photo",
  video: "Vidéo",
  pdf: "Document PDF",
  document: "Document",
  geolocation: "Géolocalisation",
  text: "Preuve texte",
};

export function ProofStatusBadge({ appreciation, dark = false }: { appreciation?: string | null; dark?: boolean }) {
  const base = "inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-semibold whitespace-nowrap border";
  if (appreciation === "validee") return <span className={`${base} bg-[#E7F7EF] text-[#047857] border-[#BBF7D0]`}>✓ Validée</span>;
  if (appreciation === "rejetee") return <span className={`${base} bg-[#FEECEB] text-[#991B1B] border-[#FECACA]`}>✗ Rejetée</span>;
  return (
    <span className={`${base} ${dark ? "bg-white/10 text-white/80 border-white/15" : "bg-[#EFEAF8] text-[#4A4258] border-[#E7E2F0]"}`}>
      En attente
    </span>
  );
}

const formatWhen = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function ProofViewer({
  attachments,
  index,
  onIndexChange,
  onClose,
  actions,
}: {
  attachments: HistoryAttachment[];
  index: number;
  onIndexChange: (i: number) => void;
  onClose: () => void;
  /** Actions sur la preuve affichée (2026-11-24) — appréciation côté client (Valider / Rejeter).
   *  Omis (vue prestataire, lecture seule) → aucune barre d'actions. */
  actions?: (a: HistoryAttachment) => ReactNode;
}) {
  const [zoom, setZoom] = useState(1);
  const closeRef = useRef<HTMLButtonElement>(null);
  const touchX = useRef<number | null>(null);
  const thumbsRef = useRef<HTMLDivElement>(null);

  const count = attachments.length;
  const a = attachments[index];
  const kind = proofKind(a);
  const go = useCallback(
    (delta: number) => {
      if (count < 2) return;
      onIndexChange((index + delta + count) % count);
    },
    [count, index, onIndexChange],
  );

  // Changement de preuve : zoom remis à 1, vignette active ramenée dans le champ.
  useEffect(() => {
    setZoom(1);
    thumbsRef.current?.querySelector<HTMLElement>(`[data-i="${index}"]`)?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [index]);

  // Clavier en phase de CAPTURE + stopPropagation : Échap ferme la visionneuse sans fermer
  // aussi la modale qui l'a ouverte (son écouteur, sur window en phase de bouillonnement,
  // ne reçoit plus l'événement).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if ((e.key === "+" || e.key === "=") && kind === "image") setZoom((z) => Math.min(4, z + 0.5));
      else if (e.key === "-" && kind === "image") setZoom((z) => Math.max(1, z - 0.5));
      else return;
      e.stopPropagation();
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [go, onClose, kind]);

  // Défilement de la page bloqué, focus sur « Fermer », puis focus rendu à l'élément d'origine.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
      previous?.focus?.();
    };
  }, []);

  if (typeof document === "undefined" || !a) return null;
  const size = formatFileSize(a.size);
  const coords = kind === "geolocation" ? parseLatLng(a.note) : null;
  const title = a.fileName ?? PROOF_KIND_LABEL[kind];

  const iconBtn =
    "grid h-9 w-9 place-items-center rounded-full text-white/85 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 transition";

  let stage: ReactNode;
  if (kind === "image") {
    // 100 % = image ENTIÈRE ajustée au cadre : l'<img> occupe tout le cadre (hauteur définie) et
    // `object-contain` la réduit sans rognage. Un `max-height: 100%` dans une grille centrée ne
    // se résolvait pas (piste de hauteur auto) : l'image débordait et était coupée.
    // Zoom > 1 : largeur = zoom × cadre, défilement libre dans les deux sens ; pas de centrage
    // en grille/flex, qui rendait inaccessibles les bords gauche et haut de l'image agrandie.
    stage =
      zoom > 1 ? (
        <div className="h-full w-full overflow-auto overscroll-contain">
          {/* Fichier privé signé servi par une route API : pas un asset optimisable par next/image. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={a.url as string}
            alt={title}
            onClick={() => setZoom(1)}
            draggable={false}
            className="mx-auto block h-auto max-w-none select-none rounded-lg cursor-zoom-out"
            style={{ width: `${zoom * 100}%` }}
          />
        </div>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={a.url as string}
          alt={title}
          onClick={() => setZoom(2)}
          draggable={false}
          className="block h-full w-full select-none object-contain cursor-zoom-in"
        />
      );
  } else if (kind === "video") {
    stage = (
      <video key={a.id} controls autoPlay playsInline preload="metadata" className="max-h-full max-w-full rounded-lg bg-black">
        <source src={a.url as string} type={a.mimeType ?? undefined} />
        Votre navigateur ne peut pas lire cette vidéo.{" "}
        <a href={a.url as string} className="underline">Télécharger</a>
      </video>
    );
  } else if (kind === "pdf") {
    stage = (
      <iframe key={a.id} src={`${a.url}#view=FitH`} title={title} className="h-full w-full rounded-lg bg-white" />
    );
  } else if (kind === "document") {
    stage = (
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#F0EAFF] text-[#4C1D95]">
          <FileText className="h-7 w-7" aria-hidden />
        </span>
        <p className="mt-3 break-all text-[14px] font-semibold text-[#191224]">{title}</p>
        <p className="mt-1 text-[12px] text-[#6B6478]">
          {[EXT(a.fileName).toUpperCase() || null, size].filter(Boolean).join(" · ") || "Document"}
          {" — "}aperçu non disponible pour ce format.
        </p>
        <a
          href={a.url as string}
          download={a.fileName ?? true}
          className="mt-4 inline-flex h-10 items-center justify-center gap-2 rounded-full bg-[#4C1D95] px-5 text-[13px] font-bold text-white hover:bg-[#3B1578]"
          style={{ textDecoration: "none" }}
        >
          <Download className="h-4 w-4" aria-hidden /> Télécharger
        </a>
      </div>
    );
  } else if (kind === "geolocation") {
    stage = (
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#E7F7EF] text-[#047857]">
          <MapPin className="h-7 w-7" aria-hidden />
        </span>
        <p className="mt-3 text-[13px] font-semibold text-[#191224]">Position relevée</p>
        {coords ? (
          <>
            <p className="mt-1 font-mono text-[15px] text-[#191224]">
              {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
            </p>
            <a
              href={`https://www.google.com/maps?q=${coords.lat},${coords.lng}`}
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-flex h-10 items-center justify-center gap-2 rounded-full bg-[#047857] px-5 text-[13px] font-bold text-white hover:bg-[#065F46]"
              style={{ textDecoration: "none" }}
            >
              Ouvrir dans Google Maps <ExternalLink className="h-4 w-4" aria-hidden />
            </a>
          </>
        ) : (
          <p className="mt-1 text-[12.5px] text-[#6B6478]">{a.note || "Coordonnées illisibles."}</p>
        )}
      </div>
    );
  } else {
    stage = (
      <div className="max-h-full w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6">
        <p className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-widest text-[#9A93A8]">
          <StickyNote className="h-4 w-4" aria-hidden /> Note du prestataire
        </p>
        <p className="mt-3 whitespace-pre-wrap text-[14.5px] leading-relaxed text-[#191224]">{a.note || "(preuve sans contenu lisible)"}</p>
      </div>
    );
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex flex-col bg-[#0F0B16]/95 backdrop-blur-sm text-white"
      role="dialog"
      aria-modal="true"
      aria-label={`Preuve ${index + 1} sur ${count} : ${title}`}
    >
      {/* En-tête : position, nature, nom, statut, actions */}
      <div className="flex items-center gap-3 px-3 py-2.5 sm:px-5 border-b border-white/10">
        <span className="shrink-0 rounded-full bg-white/10 px-2.5 py-1 text-[12px] font-semibold tabular-nums">
          {index + 1} / {count}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold">{title}</p>
          <p className="truncate text-[11.5px] text-white/60">
            {PROOF_KIND_LABEL[kind]}
            {size ? ` · ${size}` : ""} · {formatWhen(a.createdAt)}
          </p>
        </div>
        <span className="hidden sm:inline-flex">
          <ProofStatusBadge appreciation={a.appreciation} dark />
        </span>
        {kind === "image" && (
          <div className="hidden sm:flex items-center gap-0.5 rounded-full bg-white/5 px-1">
            <button type="button" className={iconBtn} onClick={() => setZoom((z) => Math.max(1, z - 0.5))} disabled={zoom <= 1} aria-label="Dézoomer">
              <Minus className="h-4 w-4" />
            </button>
            <span className="w-10 text-center text-[11.5px] tabular-nums text-white/70">{Math.round(zoom * 100)}%</span>
            <button type="button" className={iconBtn} onClick={() => setZoom((z) => Math.min(4, z + 0.5))} disabled={zoom >= 4} aria-label="Zoomer">
              <Plus className="h-4 w-4" />
            </button>
          </div>
        )}
        {a.url && (
          <>
            <a href={a.url} target="_blank" rel="noreferrer" className={`${iconBtn} hidden sm:grid`} aria-label="Ouvrir dans un nouvel onglet" title="Ouvrir dans un nouvel onglet">
              <ExternalLink className="h-4 w-4" />
            </a>
            <a href={a.url} download={a.fileName ?? true} className={iconBtn} aria-label="Télécharger" title="Télécharger">
              <Download className="h-4 w-4" />
            </a>
          </>
        )}
        <button ref={closeRef} type="button" onClick={onClose} className={iconBtn} aria-label="Fermer la visionneuse" title="Fermer (Échap)">
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Scène */}
      <div
        className="relative flex-1 min-h-0 px-3 py-4 sm:px-16"
        onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          if (touchX.current == null || zoom > 1) return;
          const dx = e.changedTouches[0].clientX - touchX.current;
          touchX.current = null;
          if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
        }}
      >
        <div className="flex h-full w-full items-center justify-center">{stage}</div>
        {count > 1 && (
          <>
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label="Preuve précédente"
              className="absolute left-2 top-1/2 -translate-y-1/2 hidden sm:grid h-11 w-11 place-items-center rounded-full bg-white/10 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              aria-label="Preuve suivante"
              className="absolute right-2 top-1/2 -translate-y-1/2 hidden sm:grid h-11 w-11 place-items-center rounded-full bg-white/10 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          </>
        )}
      </div>

      {/* Avis du client sur cette preuve */}
      {a.appreciation === "rejetee" && (
        <div className="mx-3 sm:mx-auto sm:max-w-2xl mb-2 rounded-xl border border-[#F87171]/40 bg-[#7F1D1D]/40 px-3.5 py-2.5 text-[12.5px] text-[#FECACA]">
          <span className="font-semibold text-white">{a.rejectionReason ?? "Preuve non conforme"}</span>
          {a.rejectionMotif && <span className="block mt-0.5 leading-relaxed">{a.rejectionMotif}</span>}
          {a.requestNewProof && <span className="block mt-0.5 italic">Une nouvelle preuve a été demandée.</span>}
        </div>
      )}

      {actions && (() => {
        const node = actions(a);
        return node ? <div className="mx-3 sm:mx-auto sm:max-w-2xl mb-2 flex flex-wrap items-center justify-center gap-2">{node}</div> : null;
      })()}

      {/* Vignettes */}
      {count > 1 && (
        <div ref={thumbsRef} className="flex gap-2 overflow-x-auto px-3 pb-3 pt-1 sm:justify-center [scrollbar-width:thin]">
          {attachments.map((t, i) => (
            <button
              key={t.id}
              type="button"
              data-i={i}
              onClick={() => onIndexChange(i)}
              aria-label={`Preuve ${i + 1} : ${t.fileName ?? PROOF_KIND_LABEL[proofKind(t)]}`}
              aria-current={i === index}
              className={`relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border-2 transition ${
                i === index ? "border-white" : "border-transparent opacity-60 hover:opacity-100"
              }`}
            >
              <ProofThumb a={t} small />
            </button>
          ))}
        </div>
      )}
    </div>,
    document.body,
  );
}

/** Miniature d'une preuve : image réelle, première image d'une vidéo, ou pictogramme. */
export function ProofThumb({ a, small = false }: { a: HistoryAttachment; small?: boolean }) {
  const kind = proofKind(a);
  const icon = small ? "h-5 w-5" : "h-8 w-8";
  if (kind === "image") {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={a.url as string} alt="" loading="lazy" className="h-full w-full object-cover" />;
  }
  if (kind === "video") {
    return (
      <span className="relative block h-full w-full bg-[#191224]">
        <video src={`${a.url}#t=0.1`} preload="metadata" muted playsInline className="h-full w-full object-cover opacity-80" aria-hidden />
        <span className="absolute inset-0 grid place-items-center">
          <span className={`grid place-items-center rounded-full bg-black/55 text-white ${small ? "h-6 w-6" : "h-11 w-11"}`}>
            <Play className={small ? "h-3 w-3" : "h-5 w-5"} fill="currentColor" aria-hidden />
          </span>
        </span>
      </span>
    );
  }
  const tone =
    kind === "pdf"
      ? "bg-[#FEECEB] text-[#B42318]"
      : kind === "geolocation"
        ? "bg-[#E7F7EF] text-[#047857]"
        : kind === "text"
          ? "bg-[#FFF6E3] text-[#B45309]"
          : "bg-[#F0EAFF] text-[#4C1D95]";
  const Icon = kind === "geolocation" ? MapPin : kind === "text" ? StickyNote : FileText;
  return (
    <span className={`grid h-full w-full place-items-center ${tone}`}>
      <span className="flex flex-col items-center gap-1">
        <Icon className={icon} aria-hidden />
        {!small && kind === "pdf" && <span className="text-[10px] font-bold tracking-wider">PDF</span>}
      </span>
    </span>
  );
}
