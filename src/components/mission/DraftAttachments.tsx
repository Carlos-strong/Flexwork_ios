"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { intlLocale } from "@/i18n/config";

// Dépôt du cahier des charges AVANT que la mission existe (2026-09-23).
//
// Le champ qui se trouvait là auparavant était de l'UI morte : un `<input type="file">` dans
// un formulaire dont le handler construisait un payload JSON et ne lisait jamais les fichiers,
// sous une légende qui promettait « scan antivirus + stockage chiffré ». Il a été retiré, puis
// remplacé ici par un dépôt réel adossé à POST /api/missions/attachments/draft.
//
// Les fichiers sont rattachés à un `draftId` produit par le navigateur, puis convertis en
// pièces jointes de la mission à sa création. Ce `draftId` n'authentifie rien : le serveur
// filtre sur l'utilisateur de la session.

const MAX_FILES = 10;
const MAX_SIZE_BYTES = 10 * 1024 * 1024;
const ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";

// Motifs de refus du serveur, traduits à l'écran (catalogue attachments.errors.*).
const UPLOAD_ERRORS = ["unsupported_file_type", "file_too_large", "too_many_files", "unauthenticated"] as const;
type UploadError = (typeof UPLOAD_ERRORS)[number];
const isUploadError = (v: unknown): v is UploadError => (UPLOAD_ERRORS as readonly unknown[]).includes(v);

export type DraftAttachment = {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  url: string;
};


export function DraftAttachments({
  draftId,
  labelClass,
  onCountChange,
}: {
  draftId: string;
  labelClass: string;
  // Le récapitulatif annonce « n fichier(s) joint(s) » : le compte vit ici, il est remonté
  // plutôt que recompté par une requête de plus depuis le tunnel.
  onCountChange?: (count: number) => void;
}) {
  const t = useTranslations("attachments");
  const locale = useLocale();
  const readableSize = (bytes: number) =>
    bytes >= 1024 * 1024
      ? t("sizeMb", { size: (bytes / 1024 / 1024).toLocaleString(intlLocale(locale), { maximumFractionDigits: 1, minimumFractionDigits: 1 }) })
      : t("sizeKb", { size: Math.max(1, Math.round(bytes / 1024)) });
  const [items, setItems] = useState<DraftAttachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    onCountChange?.(items.length);
  }, [items, onCountChange]);

  useEffect(() => {
    if (!draftId) return;
    let cancelled = false;
    fetch(`/api/missions/attachments/draft?draftId=${encodeURIComponent(draftId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d?.items) setItems(d.items);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [draftId]);

  const upload = useCallback(
    async (files: File[]) => {
      setBusy(true);
      setMsg(null);
      let added = 0;
      let lastError: string | null = null;

      // Séquentiel, pas en parallèle : le plafond par brouillon se compte côté serveur, et
      // dix envois simultanés le franchiraient tous avant que le premier ne soit enregistré.
      for (const file of files) {
        const body = new FormData();
        body.append("draftId", draftId);
        body.append("file", file);
        const res = await fetch("/api/missions/attachments/draft", { method: "POST", body });
        if (res.ok) {
          const created = (await res.json()) as DraftAttachment;
          setItems((prev) => [...prev, created]);
          added += 1;
        } else {
          const code: unknown = (await res.json().catch(() => ({})))?.error;
          lastError = isUploadError(code) ? t(`errors.${code}`, { max: MAX_FILES }) : t("fileFailed", { name: file.name });
        }
      }

      setBusy(false);
      if (lastError) setMsg({ text: lastError, ok: false });
      else if (added > 0) setMsg({ text: t("added", { count: added }), ok: true });
    },
    [draftId, t],
  );

  async function handleSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ""; // permet de resélectionner le même fichier après une erreur
    if (files.length === 0) return;

    // Contrôlés côté client AUSSI, pour ne pas faire monter 10 Mo avant de les refuser.
    const tooBig = files.find((f) => f.size > MAX_SIZE_BYTES);
    if (tooBig) {
      setMsg({ text: t("tooBig", { name: tooBig.name }), ok: false });
      return;
    }
    if (items.length + files.length > MAX_FILES) {
      setMsg({ text: t("tooMany", { max: MAX_FILES, count: items.length }), ok: false });
      return;
    }
    await upload(files);
  }

  async function remove(id: string) {
    setBusy(true);
    const res = await fetch("/api/missions/attachments/draft", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    setBusy(false);
    if (res.ok) {
      setItems((prev) => prev.filter((i) => i.id !== id));
      setMsg(null);
    } else {
      setMsg({ text: t("removeFailed"), ok: false });
    }
  }

  const full = items.length >= MAX_FILES;

  return (
    <div>
      <span className={labelClass}>{t("title")}</span>

      <input ref={inputRef} type="file" accept={ACCEPT} multiple onChange={handleSelect} className="hidden" />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy || full}
        className="w-full p-4 border border-dashed border-zinc-300 rounded-xl text-[14px] text-zinc-500 hover:border-[#4C1D95] hover:text-[#4C1D95] disabled:opacity-50 disabled:cursor-not-allowed transition"
      >
        {busy ? t("uploading") : full ? t("full", { max: MAX_FILES }) : t("add")}
      </button>
      <p className="text-[12px] text-zinc-400 mt-1">
        {t("hint", { max: MAX_FILES })}
      </p>

      {msg && (
        <p className={`mt-2 text-[13px] font-medium ${msg.ok ? "text-[#047857]" : "text-red-600"}`}>{msg.text}</p>
      )}

      {items.length > 0 && (
        <ul className="mt-3 space-y-2">
          {items.map((f) => (
            <li key={f.id} className="flex items-center gap-3 px-3 py-2 rounded-xl border border-zinc-200 bg-white">
              <span className="text-[16px] shrink-0">{f.mimeType === "application/pdf" ? "📄" : "🖼️"}</span>
              <a
                href={f.url}
                target="_blank"
                rel="noreferrer"
                className="flex-1 min-w-0 text-[14px] text-zinc-800 hover:underline truncate"
              >
                {f.fileName}
              </a>
              <span className="text-[12px] text-zinc-400 shrink-0 tabular-nums">{readableSize(f.size)}</span>
              <button
                type="button"
                onClick={() => remove(f.id)}
                disabled={busy}
                aria-label={t("removeLabel", { name: f.fileName })}
                className="text-[13px] font-medium text-red-600 hover:underline disabled:opacity-50 shrink-0"
              >
                {t("remove")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
