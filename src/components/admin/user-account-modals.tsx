"use client";

import { useState } from "react";
import type { AdminRole, UserRole } from "@prisma/client";
import { btnDanger, btnPrimary, btnSecondary, inputBase } from "@/components/admin/admin-ui";
import { ACCOUNT_KINDS, accountKindLabel, adminRoleOfKind, type AccountKind } from "@/lib/admin-account-creation";
import { accountKindOf, needsEmailConfirmation } from "@/lib/admin-account-management";
import { COUNTRIES } from "@/lib/countries";

/**
 * Fenêtres « Modifier » et « Supprimer » d'un compte — gestes du superviseur (2026-12-15).
 * Règles et limites : src/lib/admin-account-management.ts ; les routes les revérifient toutes.
 */

export type ManagedUser = {
  id: string;
  email: string;
  tel: string;
  firstname: string | null;
  lastname: string | null;
  role: string;
  isAdmin: boolean;
  adminRole: string | null;
  country: string | null;
  city: string | null;
};

const ERRORS: Record<string, string> = {
  email_taken: "Cette adresse e-mail est déjà utilisée par un autre compte.",
  tel_taken: "Ce numéro de téléphone est déjà utilisé par un autre compte.",
  account_already_exists: "Un autre compte utilise déjà cet e-mail ou ce téléphone.",
  email_mismatch: "L’adresse de confirmation ne correspond pas.",
  invalid_payload: "Vérifiez les champs : e-mail valide, téléphone de 8 à 20 chiffres, motif de 10 caractères au moins.",
  cannot_target_self: "Vous ne pouvez pas agir sur votre propre compte.",
  cannot_target_superviseur: "Un compte superviseur ne se gère pas depuis l’interface.",
  not_found: "Ce compte n’existe plus.",
};
const errorText = (code: string | undefined, fallback: string) => (code && ERRORS[code]) || fallback;

const label = "mb-1 block text-[13px] font-semibold text-[#191224]";
const textarea = "w-full rounded-lg border border-[#E7E2F0] p-3 text-[14px] outline-none focus:border-[#4C1D95]";

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[16px] border border-[#E7E2F0] bg-white p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-[16px] font-semibold">{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function EditAccountModal({ user, onClose, onDone }: { user: ManagedUser; onClose: () => void; onDone: (text: string) => void }) {
  const initialKind =
    accountKindOf({ role: user.role as UserRole, isAdmin: user.isAdmin, adminRole: user.adminRole as AdminRole | null }) ?? "client";
  const [kind, setKind] = useState<AccountKind>(initialKind);
  const [form, setForm] = useState({
    firstname: user.firstname ?? "",
    lastname: user.lastname ?? "",
    email: user.email,
    emailConfirmation: "",
    tel: user.tel,
    country: user.country ?? "BJ",
    city: user.city ?? "",
    justification: "",
  });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (field: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [field]: e.target.value }));

  const email = form.email.trim().toLowerCase();
  const confirmNeeded = needsEmailConfirmation({ email: user.email, isAdmin: user.isAdmin }, { email, kind });
  const mismatch = confirmNeeded && form.emailConfirmation.trim().toLowerCase() !== email;
  const ready =
    !mismatch && email && form.tel.trim() && form.firstname.trim() && form.lastname.trim() && form.justification.trim().length >= 10;

  async function submit() {
    if (!ready || sending) return;
    setSending(true);
    setError(null);
    const res = await fetch(`/api/admin/users/${user.id}/account`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, ...form }),
    }).catch(() => null);
    setSending(false);
    if (!res?.ok) {
      const err = res ? await res.json().catch(() => ({})) : {};
      setError(errorText(err.error, "La modification a échoué."));
      return;
    }
    onDone(`${email} est modifié (${accountKindLabel(kind)}).`);
  }

  return (
    <Modal title={`Modifier ${user.email}`} onClose={onClose}>
      <div className="mt-4 space-y-4">
        <div>
          <label className={label} htmlFor="edit-kind">Type de compte</label>
          <select id="edit-kind" value={kind} onChange={(e) => setKind(e.target.value as AccountKind)} className={inputBase}>
            <optgroup label="Utilisateurs">
              {ACCOUNT_KINDS.filter((k) => !adminRoleOfKind(k)).map((k) => (
                <option key={k} value={k}>{accountKindLabel(k)}</option>
              ))}
            </optgroup>
            <optgroup label="Administrateurs">
              {ACCOUNT_KINDS.filter((k) => adminRoleOfKind(k)).map((k) => (
                <option key={k} value={k}>{accountKindLabel(k)}</option>
              ))}
            </optgroup>
          </select>
          {kind !== initialKind && (
            <p className="mt-1 text-[13px] text-[#B45309]">
              Le type change dès l’enregistrement : menus et droits suivent à la prochaine page ouverte par la personne.
            </p>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="edit-firstname">Prénom</label>
            <input id="edit-firstname" value={form.firstname} onChange={set("firstname")} className={inputBase} />
          </div>
          <div>
            <label className={label} htmlFor="edit-lastname">Nom</label>
            <input id="edit-lastname" value={form.lastname} onChange={set("lastname")} className={inputBase} />
          </div>
          <div className="sm:col-span-2">
            <label className={label} htmlFor="edit-email">E-mail (sert à la connexion)</label>
            <input id="edit-email" type="email" value={form.email} onChange={set("email")} className={inputBase} />
          </div>
          {confirmNeeded && (
            <div className="sm:col-span-2">
              <label className={label} htmlFor="edit-email-confirm">Confirmer le nouvel e-mail (compte administrateur)</label>
              <input
                id="edit-email-confirm"
                type="email"
                value={form.emailConfirmation}
                onChange={set("emailConfirmation")}
                onPaste={(e) => e.preventDefault()}
                autoComplete="off"
                className={inputBase}
              />
              {mismatch && form.emailConfirmation && <p className="mt-1 text-[13px] text-[#B42318]">Les deux adresses ne correspondent pas.</p>}
            </div>
          )}
          <div>
            <label className={label} htmlFor="edit-tel">Téléphone</label>
            <input id="edit-tel" type="tel" value={form.tel} onChange={set("tel")} className={inputBase} />
          </div>
          <div>
            <label className={label} htmlFor="edit-country">Pays</label>
            <select id="edit-country" value={form.country} onChange={set("country")} className={inputBase}>
              {!COUNTRIES.some((c) => c.code === form.country) && <option value={form.country}>{form.country}</option>}
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>{c.flag} {c.name}</option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className={label} htmlFor="edit-city">Ville</label>
            <input id="edit-city" value={form.city} onChange={set("city")} className={inputBase} />
          </div>
        </div>

        <textarea
          value={form.justification}
          onChange={set("justification")}
          rows={3}
          placeholder="Motif (10 caractères au moins) — il figure au journal d’audit."
          className={textarea}
        />
        {error && <p className="text-[14px] font-medium text-[#B42318]">{error}</p>}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className={btnSecondary}>Annuler</button>
          <button onClick={submit} disabled={!ready || sending} className={btnPrimary}>
            {sending ? "Enregistrement…" : "Enregistrer"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function DeleteAccountModal({
  user,
  onClose,
  onDone,
  onSuspendInstead,
}: {
  user: ManagedUser;
  onClose: () => void;
  onDone: (text: string) => void;
  onSuspendInstead: () => void;
}) {
  const [emailConfirmation, setEmailConfirmation] = useState("");
  const [justification, setJustification] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<string[] | null>(null);

  const ready = emailConfirmation.trim().toLowerCase() === user.email && justification.trim().length >= 10;

  async function submit() {
    if (!ready || sending) return;
    setSending(true);
    setError(null);
    const res = await fetch(`/api/admin/users/${user.id}/account`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ emailConfirmation, justification }),
    }).catch(() => null);
    setSending(false);
    if (!res?.ok) {
      const err = res ? await res.json().catch(() => ({})) : {};
      if (err.error === "has_history") {
        setHistory(err.history ?? []);
        return;
      }
      setError(errorText(err.error, "La suppression a échoué."));
      return;
    }
    onDone(`${user.email} est supprimé définitivement.`);
  }

  if (history) {
    return (
      <Modal title={`${user.email} ne peut pas être supprimé`} onClose={onClose}>
        <p className="mt-2 text-[14px] leading-relaxed text-[#6B6478]">
          Ce compte a un historique sur la plateforme. Le supprimer effacerait aussi les contrats, paiements et échanges de l’autre
          partie. Suspendez-le plutôt : il ne pourra plus se connecter, et la trace reste.
        </p>
        <ul className="mt-3 list-disc pl-5 text-[14px] text-[#191224]">
          {history.map((h) => (
            <li key={h}>{h}</li>
          ))}
        </ul>
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={onClose} className={btnSecondary}>Fermer</button>
          <button onClick={onSuspendInstead} className={btnDanger}>Suspendre ce compte</button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={`Supprimer ${user.email}`} onClose={onClose}>
      <p className="mt-2 text-[14px] leading-relaxed text-[#6B6478]">
        Suppression <strong>définitive</strong> : elle n’est possible que pour un compte sans historique (ni mission, ni contrat, ni
        action d’administration). Sinon, il vous sera proposé de le suspendre.
      </p>
      <label className={`${label} mt-4`} htmlFor="delete-email">
        Retapez l’adresse du compte pour confirmer
      </label>
      <input
        id="delete-email"
        value={emailConfirmation}
        onChange={(e) => setEmailConfirmation(e.target.value)}
        onPaste={(e) => e.preventDefault()}
        placeholder={user.email}
        autoComplete="off"
        className={inputBase}
      />
      <textarea
        value={justification}
        onChange={(e) => setJustification(e.target.value)}
        rows={3}
        placeholder="Motif (10 caractères au moins) — il figure au journal d’audit."
        className={`${textarea} mt-3`}
      />
      {error && <p className="mt-2 text-[14px] font-medium text-[#B42318]">{error}</p>}
      <div className="mt-3 flex justify-end gap-2">
        <button onClick={onClose} className={btnSecondary}>Annuler</button>
        <button onClick={submit} disabled={!ready || sending} className={btnDanger}>
          {sending ? "Suppression…" : "Supprimer définitivement"}
        </button>
      </div>
    </Modal>
  );
}
