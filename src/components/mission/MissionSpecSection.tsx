"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Download, FileText, Lock } from "lucide-react";
import type { SpecFilesView } from "@/lib/mission-spec";
import { withCallbackUrl } from "@/lib/safe-callback";

// Cahier des charges d'une mission (2026-12-16) : le texte pour tous, les fichiers selon
// src/lib/mission-spec.ts — liste téléchargeable pour un compte vérifié, sinon le seul nombre
// de documents et la marche à suivre. `files` fourni par une page serveur ; sinon lu depuis
// GET /api/missions/[id]/spec-files.

function sizeLabel(size: number | null): string | null {
  if (!size) return null;
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} Ko`;
  return `${(size / (1024 * 1024)).toFixed(1).replace(".", ",")} Mo`;
}

export function MissionSpecSection({
  missionId,
  text,
  files: initialFiles,
}: {
  missionId: string;
  text: string | null | undefined;
  files?: SpecFilesView | null;
}) {
  const [files, setFiles] = useState<SpecFilesView | null>(initialFiles ?? null);

  useEffect(() => {
    if (initialFiles !== undefined) return;
    let cancelled = false;
    fetch(`/api/missions/${encodeURIComponent(missionId)}/spec-files`)
      .then(async (r) => (r.ok ? ((await r.json()) as SpecFilesView) : null))
      .then((v) => !cancelled && setFiles(v))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [missionId, initialFiles]);

  const hasText = !!text?.trim();
  const count = files?.count ?? 0;
  if (!hasText && count === 0) return null;
  const docs = `${count} document${count > 1 ? "s" : ""}`;
  const here = `/missions/${missionId}`;

  return (
    <section>
      <h2 className="font-display font-bold text-[16px] text-[#191224] mb-2">Cahier des charges</h2>
      {hasText && <p className="whitespace-pre-line text-[15px] leading-[1.65] text-[#191224]">{text}</p>}

      {files && count > 0 && (
        <div className={hasText ? "mt-4" : ""}>
          {files.access === "granted" ? (
            <ul className="space-y-2">
              {files.files.map((f) => (
                <li key={f.id}>
                  <a
                    href={f.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 rounded-xl border border-[#E7E2F0] bg-white px-3 py-2.5 hover:border-[#CFC4E6]"
                    style={{ textDecoration: "none" }}
                  >
                    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#F0EAFF] text-[#4C1D95]">
                      <FileText className="h-4 w-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-semibold text-[#191224]">{f.fileName}</span>
                      {sizeLabel(f.size) && <span className="block text-[12px] text-[#6B6478]">{sizeLabel(f.size)}</span>}
                    </span>
                    <Download className="h-4 w-4 shrink-0 text-[#6B6478]" aria-hidden />
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex items-start gap-3 rounded-xl border border-[#E7E2F0] bg-[#FAF9FD] px-4 py-3">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-[#4C1D95] border border-[#E7E2F0]">
                <Lock className="h-4 w-4" aria-hidden />
              </span>
              <div className="text-[14px] leading-5">
                <p className="font-semibold text-[#191224]">{docs} joint{count > 1 ? "s" : ""} au cahier des charges</p>
                <p className="text-[#6B6478]">Réservé aux comptes dont l&apos;identité est vérifiée.</p>
                {files.access === "signin" ? (
                  <Link href={withCallbackUrl("/signin", here)} className="mt-1 inline-block font-semibold text-[#4C1D95] hover:underline">
                    Se connecter pour y accéder
                  </Link>
                ) : (
                  <Link href="/kyc" className="mt-1 inline-block font-semibold text-[#4C1D95] hover:underline">
                    Vérifier mon identité
                  </Link>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
