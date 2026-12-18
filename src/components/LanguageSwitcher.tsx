"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Globe } from "lucide-react";
import { LOCALES, type Locale } from "@/i18n/config";

// Sélecteur FR/EN (2026-12-18). Le choix est enregistré par POST /api/locale (cookie + compte),
// puis la page est re-rendue côté serveur dans la nouvelle langue, sans quitter l'adresse.
export function LanguageSwitcher({ className = "", tone = "light" }: { className?: string; tone?: "light" | "dark" }) {
  const locale = useLocale() as Locale;
  const t = useTranslations("language");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [saving, setSaving] = useState(false);

  async function choose(next: Locale) {
    if (next === locale || saving) return;
    setSaving(true);
    try {
      await fetch("/api/locale", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale: next }),
      });
    } finally {
      setSaving(false);
    }
    startTransition(() => router.refresh());
  }

  const base = tone === "dark" ? "text-white/60 hover:text-white" : "text-zinc-500 hover:text-[#191224]";
  const active = tone === "dark" ? "bg-white/15 text-white" : "bg-[#F0EAFF] text-[#4C1D95]";

  return (
    <div
      role="group"
      aria-label={t("label")}
      className={`inline-flex items-center gap-0.5 text-[12px] font-semibold ${pending || saving ? "opacity-60" : ""} ${className}`}
    >
      <Globe className={`w-3.5 h-3.5 mr-1 ${tone === "dark" ? "text-white/50" : "text-zinc-400"}`} aria-hidden />
      {LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          onClick={() => void choose(l)}
          aria-pressed={l === locale}
          lang={l}
          title={t(l)}
          className={`min-w-8 h-7 px-1.5 rounded-md uppercase transition ${l === locale ? active : base}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
