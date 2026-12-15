"use client";

import { useState } from "react";
import Link from "next/link";
import { useCanActIn } from "@/components/admin/admin-role-context";
import { AdminCard, AdminNotice, AdminPageHeader, btnPrimary, btnSecondary, inputBase } from "@/components/admin/admin-ui";
import { ACCOUNT_KINDS, accountKindLabel, adminRoleOfKind, type AccountKind } from "@/lib/admin-account-creation";
import { COUNTRIES } from "@/lib/countries";

/**
 * Créer un compte — sous-rubrique du superviseur (2026-12-15). Règles et limites :
 * src/lib/admin-account-creation.ts (jamais un superviseur, comptes pré-validés).
 */

const USER_KINDS = ACCOUNT_KINDS.filter((k) => !adminRoleOfKind(k));
const ADMIN_KINDS = ACCOUNT_KINDS.filter((k) => adminRoleOfKind(k));

const ERRORS: Record<string, string> = {
  email_taken: "Cette adresse e-mail est déjà utilisée par un compte.",
  tel_taken: "Ce numéro de téléphone est déjà utilisé par un compte.",
  account_already_exists: "Un compte avec cet e-mail ou ce téléphone vient d'être créé.",
  invalid_payload: "Vérifiez les champs : e-mail valide, téléphone de 8 à 20 chiffres, motif de 10 caractères au moins.",
  email_mismatch: "Les deux adresses e-mail ne correspondent pas.",
  forbidden_wrong_admin_role: "Seul le superviseur peut créer des comptes.",
};

const EMPTY = { email: "", emailConfirmation: "", tel: "", firstname: "", lastname: "", country: "BJ", city: "", justification: "" };

const label = "mb-1 block text-[13px] font-semibold text-[#191224]";

export default function NouveauComptePage() {
  const canCreate = useCanActIn("utilisateurs", "utilisateurs-creer");
  const [kind, setKind] = useState<AccountKind>("client");
  const [form, setForm] = useState(EMPTY);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const set = (field: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [field]: e.target.value }));

  const isAdmin = !!adminRoleOfKind(kind);
  const emailMismatch = isAdmin && form.emailConfirmation.trim().toLowerCase() !== form.email.trim().toLowerCase();

  const ready =
    !emailMismatch && form.email.trim() && form.tel.trim() && form.firstname.trim() && form.lastname.trim() && form.justification.trim().length >= 10;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || sending) return;
    setSending(true);
    setFeedback(null);
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, ...form }),
    }).catch(() => null);
    setSending(false);

    if (!res?.ok) {
      const err = res ? await res.json().catch(() => ({})) : {};
      setFeedback({ ok: false, text: ERRORS[err.error] ?? "La création a échoué. Réessayez." });
      return;
    }
    setFeedback({
      ok: true,
      text: `Compte ${accountKindLabel(kind)} créé pour ${form.email.trim().toLowerCase()}. Un e-mail l'invite à se connecter.`,
    });
    setForm(EMPTY);
  }

  if (!canCreate) {
    return <AdminNotice tone="amber">La création de comptes est réservée au superviseur.</AdminNotice>;
  }

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon="➕"
        title="Créer un compte"
        subtitle="Tous les types d’utilisateur, et les administrateurs KYC, Modération, Médiation et Éditeur du site. Un superviseur ne se crée pas depuis l’interface."
        actions={
          <Link href="/admin/utilisateurs" className={btnSecondary}>
            ← Comptes
          </Link>
        }
      />

      {feedback && <AdminNotice tone={feedback.ok ? "green" : "red"}>{feedback.text}</AdminNotice>}

      <form onSubmit={submit} className="space-y-5">
        <AdminCard title="Type de compte">
          <div className="space-y-4">
            {[
              { title: "Utilisateurs", kinds: USER_KINDS },
              { title: "Administrateurs", kinds: ADMIN_KINDS },
            ].map((group) => (
              <div key={group.title}>
                <div className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-[#6B6478]">{group.title}</div>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={group.title}>
                  {group.kinds.map((k) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={kind === k}
                      onClick={() => setKind(k)}
                      className={`h-9 rounded-full border px-4 text-[14px] font-medium transition ${
                        kind === k ? "border-[#4C1D95] bg-[#F0EAFF] text-[#4C1D95]" : "border-[#E7E2F0] bg-white text-[#6B6478] hover:bg-[#F6F5FA]"
                      }`}
                    >
                      {accountKindLabel(k)}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </AdminCard>

        <AdminCard title="Identité et contact">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={label} htmlFor="firstname">Prénom</label>
              <input id="firstname" value={form.firstname} onChange={set("firstname")} className={inputBase} required />
            </div>
            <div>
              <label className={label} htmlFor="lastname">Nom</label>
              <input id="lastname" value={form.lastname} onChange={set("lastname")} className={inputBase} required />
            </div>
            <div>
              <label className={label} htmlFor="email">E-mail (sert à la connexion)</label>
              <input id="email" type="email" value={form.email} onChange={set("email")} className={inputBase} required />
            </div>
            {isAdmin && (
              <div className="sm:col-span-2">
                <label className={label} htmlFor="emailConfirmation">Confirmer l’e-mail (compte administrateur)</label>
                <input
                  id="emailConfirmation"
                  type="email"
                  value={form.emailConfirmation}
                  onChange={set("emailConfirmation")}
                  onPaste={(e) => e.preventDefault()}
                  autoComplete="off"
                  className={inputBase}
                  required
                />
                <p className={`mt-1 text-[13px] ${emailMismatch && form.emailConfirmation ? "text-[#B42318]" : "text-[#6B6478]"}`}>
                  {emailMismatch && form.emailConfirmation
                    ? "Les deux adresses ne correspondent pas."
                    : "Saisissez-la à nouveau : les codes de connexion de ce pouvoir partiront à cette adresse."}
                </p>
              </div>
            )}
            <div>
              <label className={label} htmlFor="tel">Téléphone</label>
              <input id="tel" type="tel" value={form.tel} onChange={set("tel")} placeholder="+229 01 00 00 00 00" className={inputBase} required />
            </div>
            <div>
              <label className={label} htmlFor="country">Pays</label>
              <select id="country" value={form.country} onChange={set("country")} className={inputBase}>
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.flag} {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={label} htmlFor="city">Ville (facultatif)</label>
              <input id="city" value={form.city} onChange={set("city")} className={inputBase} />
            </div>
          </div>
        </AdminCard>

        <AdminCard title="Motif">
          <textarea
            value={form.justification}
            onChange={set("justification")}
            rows={3}
            placeholder="Pourquoi ce compte est créé (10 caractères au moins) — il figure au journal d’audit."
            className="w-full rounded-lg border border-[#E7E2F0] p-3 text-[14px] outline-none focus:border-[#4C1D95]"
          />
          <p className="mt-2 text-[13px] text-[#6B6478]">
            Le compte est créé avec l’identité marquée « vérifiée ». La personne accepte elle-même les CGU : elles ne sont pas
            acceptées en son nom.
          </p>
        </AdminCard>

        <div className="flex justify-end">
          <button type="submit" disabled={!ready || sending} className={btnPrimary}>
            {sending ? "Création…" : `Créer le compte ${accountKindLabel(kind)}`}
          </button>
        </div>
      </form>
    </div>
  );
}
