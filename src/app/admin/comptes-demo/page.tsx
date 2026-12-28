"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { LogIn, RefreshCw, Trash2 } from "lucide-react";
import { useCanActIn } from "@/components/admin/admin-role-context";
import {
  AdminCard,
  AdminEmpty,
  AdminNotice,
  AdminPageHeader,
  IconAction,
  KpiStrip,
  btnDanger,
  btnSecondary,
  fetchJson,
  inputBase,
  tableCell,
  tableHead,
} from "@/components/admin/admin-ui";
import { PROVIDER_ROLE_LABELS } from "@/lib/provider-options";
import { countryFlag } from "@/lib/country-flag";
import { COUNTRIES } from "@/lib/countries";
import { personFullName } from "@/lib/person-name";

type DemoRow = {
  id: string;
  email: string;
  firstname: string | null;
  lastname: string | null;
  role: string;
  status: "active" | "suspended" | "banned";
  country: string | null;
  city: string | null;
  demoBatch: string | null;
  profiles: { title: string | null; mainDomain: string }[];
  clientProfile: { clientType: string | null; company: string | null } | null;
  _count: { missionsClient: number; proposalsSoumises: number };
};

type Payload = { items: DemoRow[]; autoRetire: boolean };

const ROLE_LABEL: Record<string, string> = { client: "Client", ...PROVIDER_ROLE_LABELS };
const ROLE_ORDER = ["client", "expert_digital", "expert_btp_autres", "artisan", "manoeuvre"];

/**
 * Comptes de démonstration (superviseur, 2026-12-28) — règles : src/lib/demo-accounts.ts.
 *
 * « Agir en tant que » ouvre une session sur le compte démo pour publier, candidater, répondre ou
 * accepter. Le retrait supprime un compte sans lien avec un compte réel, et suspend les autres.
 */
export default function ComptesDemoPage() {
  const canAct = useCanActIn("comptes-demo");
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(false);
  const [role, setRole] = useState("tous");
  const [country, setCountry] = useState("tous");
  const [q, setQ] = useState("");
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [bulk, setBulk] = useState<{ role: string; count: number }>({ role: "artisan", count: 5 });
  const [confirming, setConfirming] = useState<null | { label: string; body: object }>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchJson<Payload>("/api/admin/comptes-demo");
    if (res.ok) setData(res.data);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.items ?? []).filter(
      (u) =>
        (role === "tous" || u.role === role) &&
        (country === "tous" || u.country === country) &&
        (!needle ||
          `${u.firstname} ${u.lastname} ${u.email} ${u.city} ${u.profiles[0]?.title ?? ""} ${u.profiles[0]?.mainDomain ?? ""}`
            .toLowerCase()
            .includes(needle)),
    );
  }, [data, role, country, q]);

  const countBy = (r: string) => data?.items.filter((u) => u.role === r && u.status === "active").length ?? 0;
  const providers = countBy("expert_digital") + countBy("expert_btp_autres");

  async function actAs(u: DemoRow) {
    const res = await fetch(`/api/admin/comptes-demo/${u.id}/act-as`, { method: "POST" });
    if (!res.ok) {
      setFeedback({ ok: false, text: "Impossible de piloter ce compte (il doit être un compte démo actif)." });
      return;
    }
    window.location.href = "/dashboard";
  }

  async function retire(body: object) {
    const res = await fetch("/api/admin/comptes-demo/retire", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setConfirming(null);
    if (!res.ok) {
      setFeedback({ ok: false, text: "Le retrait a échoué." });
      return;
    }
    const r = (await res.json()) as { deleted: number; suspended: number };
    setFeedback({
      ok: true,
      text: `${r.deleted} compte(s) supprimé(s)${r.suspended ? `, ${r.suspended} suspendu(s) car liés à des comptes réels (annonces closes)` : ""}.`,
    });
    load();
  }

  async function toggleAutoRetire(next: boolean) {
    const res = await fetch("/api/admin/comptes-demo", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ autoRetire: next }),
    });
    if (res.ok) load();
  }

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon="🎭"
        title="Comptes démo"
        subtitle="Comptes fictifs qui animent la plateforme pendant les tests. Aucun paiement ne circule entre un compte démo et un compte réel."
        readOnly={!canAct}
        actions={
          <button onClick={load} className={btnSecondary}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            {loading ? "Actualisation…" : "Actualiser"}
          </button>
        }
      />

      <KpiStrip
        items={[
          { icon: "🧑‍💼", label: "Clients", value: countBy("client"), hint: "actifs" },
          { icon: "💻", label: "Indépendants", value: providers, hint: "digital, BTP et services" },
          { icon: "🔧", label: "Artisans", value: countBy("artisan"), hint: "présentiel" },
          { icon: "🧱", label: "Manœuvres", value: countBy("manoeuvre"), hint: "présentiel" },
        ]}
      />

      {feedback && <AdminNotice tone={feedback.ok ? "green" : "red"}>{feedback.text}</AdminNotice>}

      {canAct && (
        <AdminCard title="Retrait" subtitle="Un compte sans lien avec un compte réel est supprimé ; les autres sont suspendus et leurs annonces closes.">
          <div className="space-y-4">
            <label className="flex items-start gap-3 text-[14px] text-[#191224]">
              <input
                type="checkbox"
                className="mt-1"
                checked={data?.autoRetire ?? true}
                onChange={(e) => toggleAutoRetire(e.target.checked)}
              />
              <span>
                <strong>Retrait automatique</strong> : chaque vrai prestataire qui ouvre son espace retire un compte démo de sa filière, et chaque
                vrai client qui publie sa première mission retire un client démo (de préférence du même pays).
              </span>
            </label>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-[13px] text-[#6B6478]">
                Retirer
                <input
                  type="number"
                  min={1}
                  max={25}
                  value={bulk.count}
                  onChange={(e) => setBulk({ ...bulk, count: Math.max(1, Number(e.target.value) || 1) })}
                  className={`${inputBase} mt-1 w-20`}
                />
              </label>
              <label className="text-[13px] text-[#6B6478]">
                comptes de la filière
                <select value={bulk.role} onChange={(e) => setBulk({ ...bulk, role: e.target.value })} className={`${inputBase} mt-1 w-56`}>
                  {ROLE_ORDER.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABEL[r] ?? r}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className={btnDanger}
                onClick={() =>
                  setConfirming({ label: `Retirer ${bulk.count} compte(s) « ${ROLE_LABEL[bulk.role]} »`, body: { role: bulk.role, count: bulk.count } })
                }
              >
                <Trash2 size={14} /> Retirer
              </button>
              <button className={btnDanger} onClick={() => setConfirming({ label: "Retirer TOUS les comptes démo", body: { all: true } })}>
                Tout retirer
              </button>
            </div>
            {confirming && (
              <AdminNotice tone="amber">
                <div className="flex flex-wrap items-center gap-2">
                  <span>{confirming.label} ? Cette action est définitive pour les comptes supprimés.</span>
                  <button className={btnDanger} onClick={() => retire(confirming.body)}>
                    Confirmer
                  </button>
                  <button className={btnSecondary} onClick={() => setConfirming(null)}>
                    Annuler
                  </button>
                </div>
              </AdminNotice>
            )}
          </div>
        </AdminCard>
      )}

      <AdminCard
        padded={false}
        title={`${rows.length} compte(s)`}
        action={
          <div className="flex flex-wrap gap-2">
            <input placeholder="Nom, métier, ville…" value={q} onChange={(e) => setQ(e.target.value)} className={`${inputBase} w-48`} />
            <select value={role} onChange={(e) => setRole(e.target.value)} className={`${inputBase} w-44`}>
              <option value="tous">Toutes les filières</option>
              {ROLE_ORDER.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r] ?? r}
                </option>
              ))}
            </select>
            <select value={country} onChange={(e) => setCountry(e.target.value)} className={`${inputBase} w-40`}>
              <option value="tous">Tous les pays</option>
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.flag} {c.name}
                </option>
              ))}
            </select>
          </div>
        }
      >
        {!data ? (
          <div className="p-5">
            <AdminEmpty>Chargement…</AdminEmpty>
          </div>
        ) : rows.length === 0 ? (
          <div className="p-5">
            <AdminEmpty>
              Aucun compte démo. Pour les créer : <code>npm run demo:seed</code>
            </AdminEmpty>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-[#F6F5FA]">
                <tr>
                  <th className={tableHead}>Compte</th>
                  <th className={tableHead}>Filière</th>
                  <th className={tableHead}>Profil</th>
                  <th className={tableHead}>Lieu</th>
                  <th className={tableHead}>Activité</th>
                  <th className={tableHead}>Statut</th>
                  {canAct && <th className={tableHead}>Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E2F0]">
                {rows.map((u) => (
                  <tr key={u.id}>
                    <td className={tableCell}>
                      <div className="font-semibold">{personFullName(u) || "—"}</div>
                      <div className="text-[12px] text-[#6B6478]">{u.email}</div>
                    </td>
                    <td className={tableCell}>{ROLE_LABEL[u.role] ?? u.role}</td>
                    <td className={tableCell}>
                      {u.role === "client"
                        ? u.clientProfile?.company ?? u.clientProfile?.clientType ?? "—"
                        : u.profiles[0]?.title ?? u.profiles[0]?.mainDomain ?? "—"}
                    </td>
                    <td className={tableCell}>
                      {countryFlag(u.country)} {u.city ?? ""}
                    </td>
                    <td className={tableCell}>
                      {u.role === "client" ? `${u._count.missionsClient} mission(s)` : `${u._count.proposalsSoumises} candidature(s)`}
                    </td>
                    <td className={tableCell}>{u.status === "active" ? "Actif" : u.status === "suspended" ? "Suspendu" : "Banni"}</td>
                    {canAct && (
                      <td className={tableCell}>
                        <div className="flex gap-1">
                          <IconAction
                            label="Agir en tant que ce compte"
                            onClick={() => actAs(u)}
                            disabled={u.status !== "active"}
                            disabledReason="Compte suspendu : il ne peut plus être piloté."
                          >
                            <LogIn size={15} />
                          </IconAction>
                          <IconAction
                            label="Retirer ce compte"
                            tone="danger"
                            onClick={() => setConfirming({ label: `Retirer ${u.email}`, body: { ids: [u.id] } })}
                          >
                            <Trash2 size={15} />
                          </IconAction>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AdminCard>

      {!canAct && <AdminNotice tone="blue">Seul le superviseur pilote et retire les comptes démo.</AdminNotice>}
      <p className="text-[12px] text-[#9A93A8]">
        Astuce : en pilotant un compte, un bandeau violet reste affiché en haut de chaque page ; « Revenir à l&apos;administration » ferme le pilotage.
      </p>
    </div>
  );
}
