"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { useCanActIn } from "@/components/admin/admin-role-context";
import { AdminPageHeader, IconAction, StatCard, btnSecondary } from "@/components/admin/admin-ui";
import { PROVIDER_ROLE_LABELS } from "@/lib/provider-options";

// Modération (US-306) — « action sur signalement uniquement », jamais de vérification
// systématique (modele-skillafrica-v3-Flexwork.md §5).
//
// L'écran n'était qu'une zone de saisie d'identifiant : il fallait connaître de mémoire le
// cuid de la déclaration signalée, et rien ne montrait ce qui existait ni ce qui avait déjà
// été retiré — un pouvoir sans registre, donc inutilisable. Il devient le tableau de bord du
// rôle : ce qui est publié, ce qui a été retiré, et de quoi retirer le reste.
//
// Le superviseur y vient en consultation : les boutons de retrait disparaissent (la route de
// retrait exige `requireAdminRole("moderation")`), les retraits opérés restent lisibles.
//
// Style harmonisé sur le même modèle Tailwind que missions/[id]/devis/page.tsx
// (palette #1A1916/#E2E0D9/#2D5BE3).

type DeclarationRow = {
  id: string;
  declarationType: string;
  label: string | null;
  insurerName: string | null;
  policyNumber: string | null;
  coverageCeiling: number | null;
  validUntil: string | null;
  declaredAt: string;
  removedAt: string | null;
  removedReason: string | null;
  documentCount: number;
  currentHash: string;
  user: { id: string; email: string; role: string };
};

type Payload = { counts: { active: number; removed: number }; items: DeclarationRow[] };

const TYPE_LABEL: Record<string, string> = { insurance: "Assurance", qualification: "Qualification" };

const ROLE_LABEL: Record<string, string> = {
  client: "Client",
  // Libellés de filière : source unique (src/lib/provider-options.ts). Cette copie avait déjà
  // divergé (« Expert BTP » ici, « Expert BTP / Autres » ailleurs).
  ...PROVIDER_ROLE_LABELS,
  responsable_chantier: "Responsable chantier",
};


export default function AdminModerationPage() {
  const canAct = useCanActIn("signalements");

  const [payload, setPayload] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [removing, setRemoving] = useState<DeclarationRow | null>(null);
  const [justification, setJustification] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/admin/declarations");
    if (res.ok) setPayload(await res.json());
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function confirmRemove() {
    if (!removing || !justification.trim()) return;
    const res = await fetch(`/api/admin/declarations/${removing.id}/remove`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ justification: justification.trim() }),
    });
    if (res.ok) {
      setFeedback({ ok: true, text: "Déclaration retirée, journalisée dans admin_audit_log (append-only, hash chaîné SHA-256)." });
      setRemoving(null);
      setJustification("");
      load();
      return;
    }
    setFeedback({ ok: false, text: "Échec du retrait — la déclaration a peut-être déjà été retirée." });
  }

  const items = payload?.items ?? [];
  const active = items.filter((d) => !d.removedAt);
  const removed = items.filter((d) => d.removedAt);

  return (
    <div className="text-[#191224]">
      <div className="space-y-5">
        <AdminPageHeader
          icon="🚩"
          title="Déclarations"
          subtitle="Action sur signalement uniquement. Chaque retrait exige une justification et reste traçable : la déclaration quitte les listes publiques, jamais la chaîne de hachage."
          actions={
            <button onClick={() => load()} className={btnSecondary}>
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
              {loading ? "Actualisation…" : "Actualiser"}
            </button>
          }
        />

        {!canAct && (
          <div className="rounded-xl border border-[#E7E2F0] bg-white p-3.5 text-[14px] text-[#6B6478]">
            <strong className="text-[#191224]">Consultation seule.</strong> Le retrait d&apos;une déclaration appartient au rôle{" "}
            <code className="px-1 py-0.5 rounded bg-[#EFEAF8] text-[13px]">moderation</code> : un contrôleur qui peut réécrire ce qu&apos;il
            contrôle n&apos;en est plus un (§13).
          </div>
        )}

        {feedback && (
          <div
            role={feedback.ok ? "status" : "alert"}
            className={`rounded-xl border p-3 text-[14px] ${feedback.ok ? "border-[#BBF7D0] bg-[#E7F7EF] text-[#047857]" : "border-[#FECACA] bg-[#FEECEB] text-[#B42318]"}`}
          >
            {feedback.text}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <StatCard label="Déclarations actives" value={payload?.counts.active ?? 0} sub="Visibles publiquement" color="#4C1D95" />
          <StatCard label="Déclarations retirées" value={payload?.counts.removed ?? 0} sub="Conservées dans la chaîne" color="#B45309" />
          <StatCard label="Assurances" value={active.filter((d) => d.declarationType === "insurance").length} color="#1D4ED8" />
          <StatCard label="Qualifications" value={active.filter((d) => d.declarationType === "qualification").length} color="#7C3AED" />
        </div>

        <div className="bg-white border border-[#E7E2F0] rounded-xl overflow-hidden">
          <div className="px-4 lg:px-5 py-3 border-b border-[#EFEAF8] flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">Déclarations reçues</h2>
            <span className="text-[12px] px-2 py-1 rounded-full bg-[#EFEAF8] text-[#6B6478] font-bold">{items.length} dernières</span>
          </div>

          {loading && items.length === 0 ? (
            <div className="px-5 py-10 text-center text-[13px] text-[#9A93A8]">Chargement…</div>
          ) : items.length === 0 ? (
            <div className="px-5 py-10 text-center text-[13px] text-[#9A93A8]">Aucune déclaration enregistrée.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="rt w-full text-left">
                <thead className="bg-[#F6F5FA] text-[11px] font-bold uppercase tracking-wider text-[#9A93A8]">
                  <tr>
                    <th className="px-4 lg:px-5 py-2.5">Déclarant</th>
                    <th className="px-4 py-2.5">Type</th>
                    <th className="px-4 py-2.5">Libellé</th>
                    <th className="px-4 py-2.5">Assureur / police</th>
                    <th className="px-4 py-2.5">Valide jusqu&apos;au</th>
                    <th className="px-4 py-2.5">Déclarée le</th>
                    <th className="px-4 py-2.5">État</th>
                    {canAct && <th className="px-4 py-2.5">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEAF8] text-[14px]">
                  {items.map((d) => (
                    <tr key={d.id} className={d.removedAt ? "bg-[#FFFBF5]" : undefined}>
                      <td className="px-4 lg:px-5 py-3">
                        <div className="font-medium">{d.user.email}</div>
                        <div className="text-[12px] text-[#9A93A8]">{ROLE_LABEL[d.user.role] ?? d.user.role}</div>
                      </td>
                      <td className="px-4 py-3 text-[#6B6478]">{TYPE_LABEL[d.declarationType] ?? d.declarationType}</td>
                      <td className="px-4 py-3 text-[#6B6478]">{d.label ?? "—"}</td>
                      <td className="px-4 py-3 text-[#6B6478]">
                        {d.insurerName ?? "—"}
                        {d.policyNumber && <div className="text-[12px] font-mono text-[#9A93A8]">{d.policyNumber}</div>}
                      </td>
                      <td className="px-4 py-3 text-[#6B6478]">
                        {d.validUntil ? new Date(d.validUntil).toLocaleDateString("fr-FR") : "—"}
                      </td>
                      <td className="px-4 py-3 text-[#6B6478]">{new Date(d.declaredAt).toLocaleDateString("fr-FR")}</td>
                      <td className="px-4 py-3">
                        {d.removedAt ? (
                          <span
                            className="inline-flex px-2 py-0.5 rounded-full text-[12px] font-semibold bg-[#FFF6E3] text-[#92400E]"
                            title={d.removedReason ?? undefined}
                          >
                            Retirée
                          </span>
                        ) : (
                          <span className="inline-flex px-2 py-0.5 rounded-full text-[12px] font-semibold bg-[#F0EAFF] text-[#4C1D95]">
                            En ligne
                          </span>
                        )}
                        {d.documentCount > 0 && (
                          <div className="text-[12px] text-[#9A93A8] mt-0.5">
                            {d.documentCount} pièce{d.documentCount > 1 ? "s" : ""}
                          </div>
                        )}
                      </td>
                      {canAct && (
                        <td className="px-4 py-3">
                          {d.removedAt ? (
                            <span className="text-[12px] text-[#9A93A8]">Déjà retirée</span>
                          ) : (
                            <IconAction
                              label="Retirer la déclaration"
                              tone="danger"
                              onClick={() => {
                                setRemoving(d);
                                setJustification("");
                                setFeedback(null);
                              }}
                            >
                              <Trash2 size={16} />
                            </IconAction>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div id="retraits" className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5 scroll-mt-28">
            <h2 className="text-[14px] font-semibold mb-2 flex items-center gap-2">
              <ShieldCheck size={15} className="text-[#B45309]" /> Retraits opérés
            </h2>
            <ul className="space-y-2 text-[14px] text-[#6B6478]">
              {removed.length === 0 && (
                <li className="text-[#9A93A8]">Aucun retrait opéré : aucune déclaration n&apos;a quitté les listes publiques.</li>
              )}
              {removed.map((d) => (
                <li key={d.id} className="border-b border-[#EFEAF8] last:border-0 pb-2 last:pb-0">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-medium text-[#191224]">{d.user.email}</span>
                    <span>
                      {TYPE_LABEL[d.declarationType] ?? d.declarationType}
                      {d.label ? ` — ${d.label}` : ""}
                    </span>
                    <span className="text-[12px] text-[#9A93A8]">
                      le {new Date(d.removedAt!).toLocaleDateString("fr-FR")} · chaîne {d.currentHash.slice(0, 10)}…
                    </span>
                  </div>
                  {d.removedReason && <div className="text-[13px] text-[#92400E] mt-0.5">Motif : {d.removedReason}</div>}
                </li>
              ))}
            </ul>
          </div>
      </div>

      {removing && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/40 px-4" onClick={() => setRemoving(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="mod-remove-title"
            className="bg-white rounded-2xl shadow-xl w-full max-w-md p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="mod-remove-title" className="text-[15px] font-bold">Retirer cette déclaration ?</h3>
            <p className="text-[14px] text-[#6B6478]">
              <strong>{removing.user.email}</strong> — {TYPE_LABEL[removing.declarationType] ?? removing.declarationType}
              {removing.label ? ` : ${removing.label}` : ""}. Elle disparaîtra des listes publiques et restera dans la chaîne de hachage.
            </p>
            <div>
              <label htmlFor="mod-justification" className="block text-[13px] font-semibold text-[#6B6478] mb-1">
                Justification (obligatoire, consignée dans le journal d&apos;audit)
              </label>
              <textarea
                id="mod-justification"
                rows={3}
                value={justification}
                onChange={(e) => setJustification(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E2F0] text-[14px] resize-y focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]"
              />
            </div>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setRemoving(null)} className="h-9 px-4 rounded-lg border border-[#E7E2F0] text-[14px] font-medium hover:bg-[#F6F5FA]">
                Annuler
              </button>
              <button
                onClick={confirmRemove}
                disabled={!justification.trim()}
                className="h-9 px-4 rounded-lg bg-[#B42318] text-white text-[14px] font-semibold hover:bg-[#B42318] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Retirer la déclaration
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
